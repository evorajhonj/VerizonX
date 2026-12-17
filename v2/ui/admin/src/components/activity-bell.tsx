import { AlertTriangle, Bell, CheckCircle2, Radio, ScrollText } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import type { SectionId } from "@/components/nav-config"

export interface ActivityBellProps {
  held?: boolean
  lowCodes?: number
  pendingRestart?: boolean
  activeLeaseMs?: number | null
  audit: {
    id: number
    at: number
    actor: string
    detail: string
    client: number | null
  }[]
  onNavigate: (tab: SectionId) => void
}

function relativeTime(at: number) {
  const sec = Math.max(0, Math.floor((Date.now() - at) / 1000))
  if (sec < 60) return `${sec}s ago`
  if (sec < 3600) return `${Math.floor(sec / 60)}m ago`
  if (sec < 86400) return `${Math.floor(sec / 3600)}h ago`
  return `${Math.floor(sec / 86400)}d ago`
}

export function ActivityBell({
  held,
  lowCodes,
  pendingRestart,
  activeLeaseMs,
  audit,
  onNavigate,
}: ActivityBellProps) {
  const alerts: {
    id: string
    title: string
    detail: string
    tab: SectionId
    tone: "warn" | "live"
  }[] = []

  if (held) {
    alerts.push({
      id: "held",
      title: "Time protected (WAN outage)",
      detail: "Billing and new purchases are suspended.",
      tab: "Network",
      tone: "warn",
    })
  }
  if (lowCodes != null && lowCodes <= 3) {
    alerts.push({
      id: "codes",
      title: `Only ${lowCodes} sign-in codes remaining`,
      detail: "Replace one-time owner codes in System.",
      tab: "System",
      tone: "warn",
    })
  }
  if (pendingRestart) {
    alerts.push({
      id: "restart",
      title: "Port changes pending restart",
      detail: "Apply updated adapter roles on next VM boot.",
      tab: "System",
      tone: "warn",
    })
  }
  if (activeLeaseMs && activeLeaseMs > 0) {
    alerts.push({
      id: "lease",
      title: "Coin slot actively reserved",
      detail: `${Math.ceil(activeLeaseMs / 1000)}s remaining on main reader.`,
      tab: "Reader",
      tone: "live",
    })
  }

  const recent = audit.slice(0, 5)
  const alertCount = alerts.length

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          className="relative rounded-full"
          aria-label="Gateway alerts and activity"
          title="Alerts & Activity"
        >
          <Bell className="size-4" />
          {alertCount > 0 && (
            <span className="absolute top-1 right-1 flex size-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75" />
              <span className="relative inline-flex rounded-full size-2 bg-amber-500" />
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80 p-0">
        <DropdownMenuLabel className="flex items-center justify-between px-3.5 py-2.5">
          <span className="text-xs font-semibold text-foreground">
            Notifications &amp; Activity
          </span>
          <Badge variant="secondary" className="text-[10px] font-normal">
            {alertCount ? `${alertCount} active` : "All clear"}
          </Badge>
        </DropdownMenuLabel>
        <DropdownMenuSeparator className="m-0" />

        <div className="max-h-80 overflow-y-auto p-1.5 space-y-1">
          {alerts.map((a) => (
            <DropdownMenuItem
              key={a.id}
              onClick={() => onNavigate(a.tab)}
              className="flex items-start gap-2.5 p-2.5 cursor-pointer"
            >
              {a.tone === "live" ? (
                <Radio className="size-4 text-emerald-500 mt-0.5 shrink-0" />
              ) : (
                <AlertTriangle className="size-4 text-amber-500 mt-0.5 shrink-0" />
              )}
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="text-xs font-medium leading-tight text-foreground">
                  {a.title}
                </p>
                <p className="text-[11px] text-muted-foreground leading-snug">
                  {a.detail}
                </p>
              </div>
            </DropdownMenuItem>
          ))}

          {alerts.length > 0 && recent.length > 0 && (
            <DropdownMenuSeparator />
          )}

          {recent.length ? (
            recent.map((item) => (
              <DropdownMenuItem
                key={item.id}
                onClick={() => onNavigate("Audit")}
                className="flex items-start gap-2.5 p-2 cursor-pointer"
              >
                <CheckCircle2 className="size-3.5 text-muted-foreground mt-0.5 shrink-0" />
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium truncate">
                      {item.actor}
                      {item.client ? ` · #${item.client}` : ""}
                    </span>
                    <span className="text-[10px] text-muted-foreground shrink-0 tabular-nums">
                      {relativeTime(item.at)}
                    </span>
                  </div>
                  <p className="text-[11px] text-muted-foreground line-clamp-2">
                    {item.detail}
                  </p>
                </div>
              </DropdownMenuItem>
            ))
          ) : !alerts.length ? (
            <div className="py-6 text-center text-xs text-muted-foreground">
              No recent alerts or audit events.
            </div>
          ) : null}
        </div>

        <DropdownMenuSeparator className="m-0" />
        <div className="p-1.5">
          <DropdownMenuItem
            onClick={() => onNavigate("Audit")}
            className="justify-center text-xs font-medium cursor-pointer"
          >
            <ScrollText className="size-3.5" />
            View all audit logs
          </DropdownMenuItem>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
