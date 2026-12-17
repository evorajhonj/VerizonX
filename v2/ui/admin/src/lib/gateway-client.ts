import { useCallback, useEffect, useRef, useState } from "react"
import type { QueryClient } from "@tanstack/react-query"

export class GatewayError extends Error {
  status: number
  conflict: boolean
  rateLimited: boolean
  unauthorized: boolean
  timeout: boolean

  constructor(
    message: string,
    opts: {
      status?: number
      timeout?: boolean
    } = {}
  ) {
    super(message)
    this.name = "GatewayError"
    this.status = opts.status ?? 0
    this.timeout = Boolean(opts.timeout)
    this.conflict = this.status === 409
    this.rateLimited = this.status === 429
    this.unauthorized = this.status === 401
  }
}

export interface TelemetryPoint {
  at: number
  memPct: number
  active: number
  paused: number
  rxMbps: number
  txMbps: number
  pulses: number
}

export interface StreamHealth {
  connected: boolean
  reconnecting: boolean
  events: number
  reconnects: number
  lastEventAt: number | null
  lastLatencyMs: number | null
  history: TelemetryPoint[]
  forceSync: () => void
}

export interface RequestOptions {
  timeoutMs?: number
  onUnauthorized?: () => void
}

const DEFAULT_TIMEOUT_MS = 15000

export async function gatewayRequest<T>(
  resource: string,
  body?: unknown,
  opts: RequestOptions = {}
): Promise<T> {
  const controller = new AbortController()
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const timer = window.setTimeout(() => controller.abort(), timeoutMs)

  try {
    const response = await fetch(
      "/api/v2/" + resource,
      body === undefined
        ? { cache: "no-store", signal: controller.signal }
        : {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-VX2": "local",
            },
            body: JSON.stringify(body),
            signal: controller.signal,
          }
    )

    if (
      response.status === 401 &&
      resource !== "login" &&
      resource !== "recover"
    ) {
      opts.onUnauthorized?.()
    }

    if (!response.ok) {
      const payload = await response.json().catch(() => null)
      const fallback =
        response.status === 409
          ? "State changed elsewhere. Reloaded latest data — retry action."
          : response.status === 429
            ? "Too many requests. Wait a moment before retrying."
            : response.status >= 500
              ? `Gateway error (${response.status}). Check appliance status.`
              : "Request failed. Refresh and verify current status."
      throw new GatewayError(payload?.error ?? fallback, {
        status: response.status,
      })
    }

    return (await response.json()) as T
  } catch (err) {
    if (err instanceof GatewayError) throw err
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new GatewayError(
        `Request timed out after ${Math.round(timeoutMs / 1000)}s.`,
        { timeout: true }
      )
    }
    throw new GatewayError(
      err instanceof Error ? err.message : "Network error reaching gateway."
    )
  } finally {
    window.clearTimeout(timer)
  }
}

export interface MinimalSnapshotLike {
  system?: { total?: number | null; available?: number | null }
  interfaces?: { name: string; rx: number; tx: number }[]
  active?: number
  paused?: number
  pulses?: number
}

const MAX_HISTORY = 40

/**
 * Resilient SSE stream with automatic backoff reconnect, stale-link watchdog,
 * real-time RX/TX Mbps differentiation, and rolling telemetry ring buffer.
 */
export function useGatewayStream<TSnapshot extends MinimalSnapshotLike>({
  queryClient,
  queryKey,
  enabled = true,
}: {
  queryClient: QueryClient
  queryKey: readonly unknown[]
  enabled?: boolean
}): StreamHealth {
  const [connected, setConnected] = useState(false)
  const [reconnecting, setReconnecting] = useState(false)
  const [events, setEvents] = useState(0)
  const [reconnects, setReconnects] = useState(0)
  const [lastEventAt, setLastEventAt] = useState<number | null>(null)
  const [lastLatencyMs, setLastLatencyMs] = useState<number | null>(null)
  const [history, setHistory] = useState<TelemetryPoint[]>([])
  const [nonce, setNonce] = useState(0)

  const prevNetRef = useRef<{ at: number; rx: number; tx: number } | null>(null)
  const lastEventRef = useRef<number>(Date.now())

  const forceSync = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey })
    setNonce((n) => n + 1)
  }, [queryClient, queryKey])

  useEffect(() => {
    if (!enabled || typeof window === "undefined" || !window.EventSource) return

    let closed = false
    let stream: EventSource | null = null
    let retryTimer: number | null = null
    let backoffMs = 1500

    function ingest(data: TSnapshot) {
      const now = Date.now()
      const deltaMs = now - lastEventRef.current
      lastEventRef.current = now

      const total = data.system?.total ?? null
      const avail = data.system?.available ?? null
      const memPct =
        total && avail != null
          ? Math.max(0, Math.min(100, Math.round(((total - avail) / total) * 100)))
          : 0

      const totalRx = (data.interfaces ?? []).reduce((s, p) => s + p.rx, 0)
      const totalTx = (data.interfaces ?? []).reduce((s, p) => s + p.tx, 0)
      let rxMbps = 0
      let txMbps = 0
      const prev = prevNetRef.current
      if (prev && now > prev.at && now - prev.at < 45000) {
        const dtSec = (now - prev.at) / 1000
        if (totalRx >= prev.rx) {
          rxMbps = Number((((totalRx - prev.rx) * 8) / dtSec / 1_000_000).toFixed(2))
        }
        if (totalTx >= prev.tx) {
          txMbps = Number((((totalTx - prev.tx) * 8) / dtSec / 1_000_000).toFixed(2))
        }
      }
      prevNetRef.current = { at: now, rx: totalRx, tx: totalTx }

      setEvents((c) => c + 1)
      setLastEventAt(now)
      if (deltaMs > 0 && deltaMs < 30000) setLastLatencyMs(deltaMs)
      setHistory((prevHist) => {
        const nextPt: TelemetryPoint = {
          at: now,
          memPct,
          active: data.active ?? 0,
          paused: data.paused ?? 0,
          rxMbps,
          txMbps,
          pulses: data.pulses ?? 0,
        }
        return [...prevHist.slice(-(MAX_HISTORY - 1)), nextPt]
      })
    }

    function open() {
      if (closed) return
      stream = new EventSource("/api/v2/events")
      stream.onopen = () => {
        if (closed) return
        backoffMs = 1500
        setConnected(true)
        setReconnecting(false)
      }
      stream.onmessage = (e) => {
        if (closed) return
        try {
          const parsed = JSON.parse(e.data) as TSnapshot
          setConnected(true)
          setReconnecting(false)
          ingest(parsed)
          void queryClient
            .cancelQueries({ queryKey })
            .then(() => queryClient.setQueryData(queryKey, parsed))
        } catch {
          /* Ignore malformed event frames */
        }
      }
      stream.onerror = () => {
        if (closed) return
        setConnected(false)
        setReconnecting(true)
        stream?.close()
        stream = null
        void queryClient.invalidateQueries({ queryKey })
        retryTimer = window.setTimeout(() => {
          setReconnects((r) => r + 1)
          backoffMs = Math.min(15000, Math.round(backoffMs * 1.6))
          open()
        }, backoffMs)
      }
    }

    open()

    // Watchdog: if no SSE message arrives for >25s while marked connected, refresh query
    const watchdog = window.setInterval(() => {
      if (closed) return
      if (Date.now() - lastEventRef.current > 25000) {
        void queryClient.invalidateQueries({ queryKey })
      }
    }, 10000)

    return () => {
      closed = true
      if (retryTimer != null) window.clearTimeout(retryTimer)
      window.clearInterval(watchdog)
      stream?.close()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, nonce])

  return {
    connected,
    reconnecting,
    events,
    reconnects,
    lastEventAt,
    lastLatencyMs,
    history,
    forceSync,
  }
}

export function formatUptimeCompact(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec))
  const d = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600)
  const m = Math.floor((s % 3600) / 60)
  if (d > 0) return `${d}d ${h}h`
  if (h > 0) return `${h}h ${m}m`
  return `${m}m`
}

export function formatCountdown(remainingMs: number): string {
  const totalSec = Math.max(0, Math.floor(remainingMs / 1000))
  const h = Math.floor(totalSec / 3600)
  const m = Math.floor((totalSec % 3600) / 60)
  const s = totalSec % 60
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
  }
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
}
