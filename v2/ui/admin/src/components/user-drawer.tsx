import { useEffect, useState } from "react"
import { toast } from "sonner"
import {
  Ban,
  CheckCircle2,
  Clock,
  ExternalLink,
  Gauge,
  Pause,
  Pencil,
  Play,
  Plus,
  XCircle,
} from "lucide-react"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Separator } from "@/components/ui/separator"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet"
import { useDialogs } from "@/components/confirm-dialog"
import { CopyButton } from "@/components/saas-primitives"
import { formatCountdown } from "@/lib/gateway-client"
import { cn } from "@/lib/utils"
import type { NetworkState } from "@/NetworkPanel"

type ClientRow = NetworkState["clients"][number]

const QUICK_MINUTES = [
  { label: "+15m", value: 15 },
  { label: "+30m", value: 30 },
  { label: "+1h", value: 60 },
  { label: "+3h", value: 180 },
  { label: "-15m", value: -15 },
] as const

export interface UserQuickDrawerProps {
  client: ClientRow | null
  held: boolean
  leased: boolean
  onClose: () => void
  onSessionOp: (
    client: ClientRow,
    op: "rename" | "pause" | "resume" | "end",
    alias?: string
  ) => Promise<void>
  onManage?: (body: object, success: string) => Promise<void>
  onSaveLimits?: (body: object) => Promise<void>
  onOpenDevices?: (clientId: number) => void
}

export function UserQuickDrawer({
  client,
  held,
  leased,
  onClose,
  onSessionOp,
  onManage,
  onSaveLimits,
  onOpenDevices,
}: UserQuickDrawerProps) {
  const dialogs = useDialogs()
  const [busy, setBusy] = useState(false)
  const [reason, setReason] = useState("Quick adjustment")
  const [down, setDown] = useState("")
  const [up, setUp] = useState("")
  const [exempt, setExempt] = useState(false)
  const [liveMs, setLiveMs] = useState(0)

  // Sync local bandwidth inputs & countdown baseline whenever client changes
  useEffect(() => {
    if (!client) return
    setDown(String(client.down ?? 0))
    setUp(String(client.up ?? 0))
    setExempt(Boolean(client.exempt))
    setLiveMs(client.remaining)
  }, [client?.client, client?.revision, client?.version, client?.remaining])

  // Live 1-second countdown ticker while actively consuming time
  useEffect(() => {
    if (!client || client.ban || client.paused || held || client.remaining <= 0) {
      return
    }
    const id = window.setInterval(() => {
      setLiveMs((prev) => Math.max(0, prev - 1000))
    }, 1000)
    return () => window.clearInterval(id)
  }, [client?.client, client?.ban, client?.paused, client?.remaining, held])

  if (!client) {
    return (
      <Sheet open={false} onOpenChange={(o) => !o && onClose()}>
        <SheetContent side="right" className="p-0" />
      </Sheet>
    )
  }

  const statusText = client.ban
    ? "Blocked"
    : !client.remaining
      ? "Idle"
      : client.paused
        ? "Paused"
        : held
          ? "Held"
          : "Active"

  const initials = (client.alias?.trim() || `#${client.client}`)
    .slice(0, 2)
    .toUpperCase()

  async function runBusy(fn: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    try {
      await fn()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Action failed")
    } finally {
      setBusy(false)
    }
  }

  async function adjustMinutes(deltaMin: number) {
    if (!client || !onManage) return
    const cleanReason = reason.trim() || "Quick adjustment"
    await runBusy(async () => {
      await onManage(
        {
          action: "manage",
          client: client.client,
          revision: client.revision,
          reason: cleanReason,
          change: { operation: "adjust", minutes: deltaMin },
        },
        `${deltaMin > 0 ? "+" : ""}${deltaMin}m applied to #${client.client}`
      )
    })
  }

  async function toggleBan() {
    if (!client || !onManage) return
    const op = client.ban ? "unban" : "ban"
    const ok = await dialogs.confirm({
      title: op === "ban" ? `Block #${client.client}?` : `Unblock #${client.client}?`,
      description:
        op === "ban"
          ? "Blocks this device and pauses any remaining session time."
          : "Restores access. Saved time remains paused until resumed.",
      confirmLabel: op === "ban" ? "Block" : "Unblock",
      destructive: op === "ban",
    })
    if (!ok) return
    await runBusy(async () => {
      await onManage(
        {
          action: "manage",
          client: client.client,
          revision: client.revision,
          reason: reason.trim() || (op === "ban" ? "Admin block" : "Admin unblock"),
          change: { operation: op },
        },
        op === "ban" ? `Blocked #${client.client}` : `Unblocked #${client.client}`
      )
    })
  }

  async function submitLimits(e: React.FormEvent) {
    e.preventDefault()
    if (!client || !onSaveLimits) return
    const dVal = Number(down)
    const uVal = Number(up)
    if (dVal < 128 || uVal < 128) {
      toast.error("Speed must be at least 128 kbps")
      return
    }
    await runBusy(async () => {
      await onSaveLimits({
        client: client.client,
        version: client.version,
        exempt,
        down: dVal,
        up: uVal,
      })
      toast.success(`Bandwidth updated for #${client.client}`)
    })
  }

  return (
    <Sheet open={Boolean(client)} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="p-0 flex flex-col sm:max-w-md">
        {/* Header */}
        <div className="border-b border-border px-5 py-4 flex items-center gap-3">
          <Avatar className="size-10 border border-border shrink-0">
            <AvatarFallback className="text-xs font-semibold">
              {initials}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <SheetTitle className="text-sm font-semibold truncate">
                #{client.client} {client.alias || "Unnamed"}
              </SheetTitle>
              <span
                className={cn(
                  "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium shrink-0",
                  client.ban
                    ? "bg-destructive/10 text-destructive"
                    : statusText === "Active"
                      ? "bg-teal-500/10 text-teal-600 dark:text-[#009689]"
                      : statusText === "Paused" || statusText === "Held"
                        ? "bg-orange-500/10 text-orange-600 dark:text-orange-400"
                        : "bg-muted text-muted-foreground"
                )}
              >
                {statusText}
              </span>
            </div>
            <SheetDescription className="text-xs font-mono truncate mt-0.5">
              {leased ? "Leased · " : ""}
              {client.ip || client.last_ip || "Browser"}
              {client.mac ? ` · ${client.mac}` : ""}
            </SheetDescription>
          </div>
          {(client.mac || client.ip) && (
            <CopyButton
              value={client.mac || client.ip || ""}
              label="Copied device address"
            />
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Live Metrics Strip */}
          <div className="grid grid-cols-3 divide-x divide-border rounded-xl border border-border bg-muted/20 text-center">
            <div className="p-3">
              <p className="text-[11px] text-muted-foreground">Time Left</p>
              <p className="text-base font-bold font-mono tabular-nums mt-0.5">
                {liveMs > 0 ? formatCountdown(liveMs) : "00:00"}
              </p>
            </div>
            <div className="p-3">
              <p className="text-[11px] text-muted-foreground">Credit</p>
              <p className="text-base font-bold tabular-nums mt-0.5">
                ₱{((client.stored ?? 0) / 100).toFixed(2)}
              </p>
            </div>
            <div className="p-3">
              <p className="text-[11px] text-muted-foreground">Points</p>
              <p className="text-base font-bold tabular-nums mt-0.5">
                {client.points ?? 0}
              </p>
            </div>
          </div>

          {/* Primary Session Controls */}
          <div className="space-y-2.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Session
            </p>
            <div className="grid grid-cols-2 gap-2">
              {!client.ban && client.remaining > 0 && (
                <Button
                  size="sm"
                  variant={client.paused ? "default" : "outline"}
                  disabled={busy || (held && client.paused)}
                  onClick={() =>
                    void runBusy(() =>
                      onSessionOp(client, client.paused ? "resume" : "pause")
                    )
                  }
                >
                  {client.paused ? <Play /> : <Pause />}
                  {client.paused ? "Resume" : "Pause"}
                </Button>
              )}
              {!client.ban && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={async () => {
                    const name = await dialogs.prompt({
                      title: `Rename #${client.client}`,
                      label: "Alias",
                      defaultValue: client.alias,
                      maxLength: 32,
                      confirmLabel: "Save",
                    })
                    if (name !== null) {
                      void runBusy(() => onSessionOp(client, "rename", name))
                    }
                  }}
                >
                  <Pencil />
                  Rename
                </Button>
              )}
              {!client.ban && client.remaining > 0 && (
                <Button
                  size="sm"
                  variant="outline"
                  className="text-destructive hover:text-destructive"
                  disabled={busy}
                  onClick={async () => {
                    const ok = await dialogs.confirm({
                      title: `End session #${client.client}?`,
                      description: "Removes remaining time immediately.",
                      confirmLabel: "End",
                      destructive: true,
                    })
                    if (ok) void runBusy(() => onSessionOp(client, "end"))
                  }}
                >
                  <XCircle />
                  End session
                </Button>
              )}
              {onManage && (
                <Button
                  size="sm"
                  variant={client.ban ? "default" : "outline"}
                  className={
                    client.ban ? "" : "text-destructive hover:text-destructive"
                  }
                  disabled={busy}
                  onClick={() => void toggleBan()}
                >
                  {client.ban ? <CheckCircle2 /> : <Ban />}
                  {client.ban ? "Unblock" : "Block"}
                </Button>
              )}
            </div>
          </div>

          {/* Quick Time Adjustments */}
          {onManage && !client.ban && (
            <>
              <Separator />
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                    <Clock className="size-3" />
                    Quick Time
                  </p>
                  <span className="text-[11px] text-muted-foreground">
                    No sale logged
                  </span>
                </div>
                <div className="grid grid-cols-5 gap-1.5">
                  {QUICK_MINUTES.map((item) => (
                    <Button
                      key={item.label}
                      type="button"
                      size="xs"
                      variant={item.value < 0 ? "outline" : "secondary"}
                      disabled={busy || (item.value < 0 && client.remaining <= 0)}
                      onClick={() => void adjustMinutes(item.value)}
                      className="h-8 font-mono tabular-nums"
                    >
                      {item.value > 0 && <Plus className="size-2.5 -mr-0.5" />}
                      {item.label.replace("+", "")}
                    </Button>
                  ))}
                </div>
                <Input
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  maxLength={120}
                  placeholder="Audit reason…"
                  className="h-8 text-xs"
                  aria-label="Audit reason"
                />
              </div>
            </>
          )}

          {/* Direct Bandwidth Limits */}
          {onSaveLimits && (
            <>
              <Separator />
              <form onSubmit={submitLimits} className="space-y-3">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <Gauge className="size-3" />
                  Bandwidth (kbps)
                </p>
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Down</Label>
                    <Input
                      type="number"
                      min={128}
                      max={100000}
                      required
                      value={down}
                      onChange={(e) => setDown(e.target.value)}
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Up</Label>
                    <Input
                      type="number"
                      min={128}
                      max={100000}
                      required
                      value={up}
                      onChange={(e) => setUp(e.target.value)}
                      className="h-8 text-xs"
                    />
                  </div>
                </div>
                <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
                  <Checkbox
                    checked={exempt}
                    onCheckedChange={(v) => setExempt(v === true)}
                  />
                  Exclude from shared pool
                </label>
                <Button size="xs" variant="outline" disabled={busy}>
                  Apply speed
                </Button>
              </form>
            </>
          )}
        </div>

        {/* Footer */}
        {onOpenDevices && (
          <div className="border-t border-border p-4">
            <Button
              size="sm"
              className="w-full"
              onClick={() => {
                const id = client.client
                onClose()
                onOpenDevices(id)
              }}
            >
              <ExternalLink />
              Open Full Device Inspector
            </Button>
          </div>
        )}
      </SheetContent>
    </Sheet>
  )
}
