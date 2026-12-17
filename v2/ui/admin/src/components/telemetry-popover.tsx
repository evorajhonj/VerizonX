import { Activity, ArrowDownLeft, ArrowUpRight, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { formatUptimeCompact, type StreamHealth } from "@/lib/gateway-client"
import { cn } from "@/lib/utils"

export function TelemetryPopover({
  stream,
  isError,
  uptime,
  version,
}: {
  stream: StreamHealth
  isError: boolean
  uptime?: number
  version?: string
}) {
  const latest = stream.history.at(-1)
  const label = isError
    ? "Offline"
    : stream.connected
      ? "Live"
      : stream.reconnecting
        ? "Reconnecting"
        : "Polling"

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-opacity hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            isError
              ? "border-destructive/30 bg-destructive/10 text-destructive"
              : stream.connected
                ? "border-teal-500/25 bg-teal-500/10 text-teal-600 dark:text-[#009689]"
                : "border-amber-500/25 bg-amber-500/10 text-amber-600 dark:text-amber-400"
          )}
          title="Telemetry stream status"
        >
          <span
            className={cn(
              "size-1.5 rounded-full",
              isError
                ? "bg-destructive"
                : stream.connected
                  ? "bg-teal-500 animate-pulse"
                  : "bg-amber-500"
            )}
          />
          {label}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64 p-0">
        <DropdownMenuLabel className="flex items-center justify-between px-3.5 py-2.5">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
            <Activity className="size-3.5 text-muted-foreground" />
            Telemetry Stream
          </span>
          <span className="font-mono text-[10px] text-muted-foreground">
            {version ? `v${version}` : "—"}
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator className="m-0" />
        <div className="p-3.5 space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-2.5 tabular-nums">
            <div className="rounded-lg border border-border bg-muted/25 p-2">
              <p className="text-[10px] text-muted-foreground">Frames</p>
              <p className="font-semibold mt-0.5">{stream.events}</p>
            </div>
            <div className="rounded-lg border border-border bg-muted/25 p-2">
              <p className="text-[10px] text-muted-foreground">Cadence</p>
              <p className="font-semibold mt-0.5">
                {stream.lastLatencyMs != null
                  ? `${(stream.lastLatencyMs / 1000).toFixed(1)}s`
                  : "—"}
              </p>
            </div>
            <div className="rounded-lg border border-border bg-muted/25 p-2">
              <p className="text-[10px] text-muted-foreground">Uptime</p>
              <p className="font-semibold mt-0.5">
                {uptime != null ? formatUptimeCompact(uptime) : "—"}
              </p>
            </div>
            <div className="rounded-lg border border-border bg-muted/25 p-2">
              <p className="text-[10px] text-muted-foreground">Reconnects</p>
              <p className="font-semibold mt-0.5">{stream.reconnects}</p>
            </div>
          </div>

          {latest && (
            <div className="flex items-center justify-between rounded-lg border border-border px-2.5 py-1.5 text-[11px] tabular-nums">
              <span className="text-muted-foreground">Live Rate</span>
              <span className="inline-flex items-center gap-2 font-medium">
                <span className="inline-flex items-center gap-0.5">
                  <ArrowDownLeft className="size-3 text-teal-500" />
                  {latest.rxMbps.toFixed(2)} Mbps
                </span>
                <span className="inline-flex items-center gap-0.5">
                  <ArrowUpRight className="size-3 text-muted-foreground" />
                  {latest.txMbps.toFixed(2)} Mbps
                </span>
              </span>
            </div>
          )}

          <Button
            size="xs"
            variant="outline"
            className="w-full"
            onClick={stream.forceSync}
          >
            <RefreshCw />
            Force Sync
          </Button>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
