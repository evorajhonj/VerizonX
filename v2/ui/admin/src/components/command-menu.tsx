import { useEffect, useMemo, useRef, useState } from "react"
import {
  ArrowUpRight,
  Download,
  Keyboard,
  Moon,
  PanelLeft,
  Search,
  Server,
  Smartphone,
  Sun,
  Wrench,
  type LucideIcon,
} from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog"
import { ALL_NAV_ITEMS, type SectionId } from "@/components/nav-config"
import { NAV_CHORDS } from "@/lib/shortcuts"
import { cn } from "@/lib/utils"

interface ClientPreview {
  client: number
  alias: string
  ip: string | null
  last_ip?: string
  mac?: string
  remaining: number
  paused: boolean
  ban?: string
}

interface StationPreview {
  id: number
  name: string
  enabled: boolean
  busy: boolean
  offline?: boolean
}

interface CommandMenuProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  activeTab: string
  onSelectTab: (tab: SectionId) => void
  onInspectDevice?: (id: number) => void
  clients?: ClientPreview[]
  stations?: StationPreview[]
  onOpenSetup: () => void
  onToggleTheme: () => void
  onToggleShell?: () => void
  onOpenShortcuts?: () => void
  theme: "light" | "dark"
  shellVariant?: string
  onDownloadDiagnostics?: () => void
}

interface CommandEntry {
  id: string
  group: "Pages" | "Clients" | "Stations" | "Actions"
  label: string
  hint: string
  shortcut?: string[]
  active?: boolean
  icon: LucideIcon
  run: () => void
}

const SECTION_CHORD = Object.fromEntries(
  Object.entries(NAV_CHORDS).map(([k, v]) => [v, ["G", k.toUpperCase()]])
) as Partial<Record<SectionId, string[]>>

export function CommandMenu({
  open,
  onOpenChange,
  activeTab,
  onSelectTab,
  onInspectDevice,
  clients = [],
  stations = [],
  onOpenSetup,
  onToggleTheme,
  onToggleShell,
  onOpenShortcuts,
  theme,
  shellVariant,
  onDownloadDiagnostics,
}: CommandMenuProps) {
  const [query, setQuery] = useState("")
  const [cursor, setCursor] = useState(0)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        onOpenChange(!open)
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [open, onOpenChange])

  useEffect(() => {
    if (!open) {
      setQuery("")
      setCursor(0)
    }
  }, [open])

  const entries = useMemo<CommandEntry[]>(() => {
    const q = query.trim().toLowerCase()

    const navEntries: CommandEntry[] = ALL_NAV_ITEMS.map((item) => ({
      id: "nav-" + item.id,
      group: "Pages",
      label: item.label,
      hint: item.description,
      shortcut: SECTION_CHORD[item.id],
      active: activeTab === item.id,
      icon: item.icon,
      run: () => {
        onSelectTab(item.id)
        onOpenChange(false)
      },
    }))

    const clientEntries: CommandEntry[] = onInspectDevice
      ? clients.slice(0, q ? 20 : 5).map((c) => {
          const state = c.ban
            ? "Blocked"
            : !c.remaining
              ? "Idle"
              : c.paused
                ? "Paused"
                : `${Math.ceil(c.remaining / 60000)}m`
          return {
            id: "client-" + c.client,
            group: "Clients",
            label: `#${c.client} ${c.alias || "Unnamed"}`,
            hint: `${state} · ${c.ip || c.last_ip || "Browser"}${c.mac ? ` · ${c.mac}` : ""}`,
            icon: Smartphone,
            run: () => {
              onInspectDevice(c.client)
              onOpenChange(false)
            },
          }
        })
      : []

    const stationEntries: CommandEntry[] = stations.map((s) => ({
      id: "station-" + s.id,
      group: "Stations",
      label: `#${s.id} ${s.name}`,
      hint: !s.enabled
        ? "Disabled"
        : s.offline
          ? "Offline"
          : s.busy
            ? "Reserved"
            : "Ready",
      icon: Server,
      run: () => {
        onSelectTab("Stations")
        onOpenChange(false)
      },
    }))

    const actionEntries: CommandEntry[] = [
      {
        id: "act-portal",
        group: "Actions",
        label: "Open Customer Portal",
        hint: "New tab",
        icon: ArrowUpRight,
        run: () => {
          window.open("/", "_blank", "noopener")
          onOpenChange(false)
        },
      },
      {
        id: "act-setup",
        group: "Actions",
        label: "Port & Hardware Setup",
        hint: "WAN/LAN adapters",
        icon: Wrench,
        run: () => {
          onOpenSetup()
          onOpenChange(false)
        },
      },
      {
        id: "act-theme",
        group: "Actions",
        label: theme === "dark" ? "Light Theme" : "Dark Theme",
        hint: "Toggle mode",
        shortcut: ["⇧", "T"],
        icon: theme === "dark" ? Sun : Moon,
        run: () => {
          onToggleTheme()
          onOpenChange(false)
        },
      },
      ...(onToggleShell
        ? [
            {
              id: "act-shell",
              group: "Actions" as const,
              label:
                shellVariant === "pill-rail"
                  ? "Switch to Inset Sidebar"
                  : "Switch to Shell 10 Pill Rail",
              hint: "Toggle shell layout",
              icon: PanelLeft,
              run: () => {
                onToggleShell()
                onOpenChange(false)
              },
            },
          ]
        : []),
      ...(onDownloadDiagnostics
        ? [
            {
              id: "act-diag",
              group: "Actions" as const,
              label: "Export Diagnostics JSON",
              hint: "Gateway health snapshot",
              shortcut: ["⇧", "E"],
              icon: Download,
              run: () => {
                onDownloadDiagnostics()
                onOpenChange(false)
              },
            },
          ]
        : []),
      ...(onOpenShortcuts
        ? [
            {
              id: "act-keys",
              group: "Actions" as const,
              label: "Keyboard Shortcuts",
              hint: "View all chords",
              shortcut: ["?"],
              icon: Keyboard,
              run: () => {
                onOpenChange(false)
                onOpenShortcuts()
              },
            },
          ]
        : []),
    ]

    const all = [
      ...navEntries,
      ...clientEntries,
      ...stationEntries,
      ...actionEntries,
    ]
    if (!q) return all
    return all.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.hint.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q)
    )
  }, [
    query,
    activeTab,
    onSelectTab,
    onInspectDevice,
    clients,
    stations,
    onOpenChange,
    onOpenSetup,
    onToggleTheme,
    onToggleShell,
    onOpenShortcuts,
    theme,
    shellVariant,
    onDownloadDiagnostics,
  ])

  useEffect(() => {
    setCursor(0)
  }, [query])

  useEffect(() => {
    const el = listRef.current?.querySelector(`[data-cmd-index="${cursor}"]`)
    el?.scrollIntoView({ block: "nearest" })
  }, [cursor])

  const grouped = useMemo(() => {
    const order: CommandEntry["group"][] = [
      "Pages",
      "Clients",
      "Stations",
      "Actions",
    ]
    let offset = 0
    return order
      .map((title) => {
        const list = entries.filter((e) => e.group === title)
        const groupObj = { title, list, offset }
        offset += list.length
        return groupObj
      })
      .filter((g) => g.list.length > 0)
  }, [entries])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="gap-0 overflow-hidden p-0 sm:max-w-lg"
      >
        <DialogTitle className="sr-only">Command menu</DialogTitle>
        <DialogDescription className="sr-only">
          Search pages, clients, stations, or actions
        </DialogDescription>
        <div className="flex items-center border-b border-border px-3">
          <Search className="text-muted-foreground mr-2 size-4 shrink-0" />
          <input
            autoFocus
            data-slot="input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault()
                setCursor((c) =>
                  entries.length ? (c + 1) % entries.length : 0
                )
              } else if (e.key === "ArrowUp") {
                e.preventDefault()
                setCursor((c) =>
                  entries.length ? (c - 1 + entries.length) % entries.length : 0
                )
              } else if (e.key === "Enter" && entries[cursor]) {
                e.preventDefault()
                entries[cursor].run()
              }
            }}
            placeholder="Jump to page, #client, IP, station, or action…"
            className="placeholder:text-muted-foreground h-11 w-full bg-transparent text-sm outline-none"
          />
          <kbd className="bg-muted text-muted-foreground hidden rounded border border-border px-1.5 py-0.5 font-mono text-[10px] sm:inline-block">
            ESC
          </kbd>
        </div>

        <div ref={listRef} className="max-h-80 overflow-y-auto p-1.5">
          {!entries.length && (
            <p className="text-muted-foreground py-8 text-center text-xs">
              No matches found.
            </p>
          )}
          {grouped.map((group) => (
            <div key={group.title} className="mb-1.5 last:mb-0">
              <div className="text-muted-foreground px-2 py-1 text-[10px] font-semibold uppercase tracking-wider">
                {group.title}
              </div>
              {group.list.map((entry, idx) => {
                const globalIdx = group.offset + idx
                const Icon = entry.icon
                const highlighted = cursor === globalIdx
                return (
                  <button
                    key={entry.id}
                    data-cmd-index={globalIdx}
                    type="button"
                    onMouseEnter={() => setCursor(globalIdx)}
                    onClick={entry.run}
                    className={cn(
                      "flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-sm transition-colors",
                      highlighted
                        ? "bg-accent text-accent-foreground"
                        : "text-foreground hover:bg-accent/60"
                    )}
                  >
                    <Icon className="text-muted-foreground size-4 shrink-0" />
                    <div className="min-w-0 flex-1 flex items-center gap-2">
                      <span className="font-medium truncate">
                        {entry.label}
                      </span>
                      <span className="text-muted-foreground truncate text-xs">
                        {entry.hint}
                      </span>
                    </div>
                    {entry.active ? (
                      <span className="rounded-full bg-teal-500/10 px-2 py-0.5 text-[10px] font-medium text-teal-600 dark:text-[#009689] shrink-0">
                        Active
                      </span>
                    ) : entry.shortcut ? (
                      <span className="flex items-center gap-0.5 shrink-0">
                        {entry.shortcut.map((k) => (
                          <kbd
                            key={k}
                            className="rounded border border-border bg-muted px-1 py-0.5 font-mono text-[10px] text-muted-foreground"
                          >
                            {k}
                          </kbd>
                        ))}
                      </span>
                    ) : null}
                  </button>
                )
              })}
            </div>
          ))}
        </div>

        <div className="flex items-center justify-between border-t border-border bg-muted/35 px-3 py-2 text-[11px] text-muted-foreground">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <kbd className="rounded border border-border bg-background px-1 font-mono text-[10px]">
                ↑↓
              </kbd>
              Move
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="rounded border border-border bg-background px-1 font-mono text-[10px]">
                ↵
              </kbd>
              Run
            </span>
          </div>
          <span className="inline-flex items-center gap-1">
            <kbd className="rounded border border-border bg-background px-1 font-mono text-[10px]">
              ?
            </kbd>
            Shortcuts
          </span>
        </div>
      </DialogContent>
    </Dialog>
  )
}
