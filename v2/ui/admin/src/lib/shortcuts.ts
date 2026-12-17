import { useEffect, useRef } from "react"
import type { SectionId } from "@/components/nav-config"

export interface ShortcutBinding {
  keys: string[]
  label: string
  group: "Navigation" | "Actions"
}

export const NAV_CHORDS: Record<string, SectionId> = {
  o: "Overview",
  u: "Customers",
  s: "Sales",
  r: "Rates",
  v: "Vouchers",
  b: "Stations",
  c: "Reader",
  n: "Network",
  d: "Devices",
  f: "Fleet",
  p: "Settings",
  h: "System",
  l: "Audit",
}

export const SHORTCUT_LEGEND: ShortcutBinding[] = [
  { keys: ["⌘", "K"], label: "Command palette", group: "Actions" },
  { keys: ["⌘", "B"], label: "Toggle sidebar", group: "Actions" },
  { keys: ["?"], label: "Shortcuts help", group: "Actions" },
  { keys: ["⇧", "T"], label: "Toggle theme", group: "Actions" },
  { keys: ["⇧", "E"], label: "Export diagnostics", group: "Actions" },
  { keys: ["G", "O"], label: "Overview", group: "Navigation" },
  { keys: ["G", "U"], label: "Users", group: "Navigation" },
  { keys: ["G", "S"], label: "Sales", group: "Navigation" },
  { keys: ["G", "R"], label: "Rates", group: "Navigation" },
  { keys: ["G", "V"], label: "Vouchers", group: "Navigation" },
  { keys: ["G", "B"], label: "Stations", group: "Navigation" },
  { keys: ["G", "C"], label: "Reader", group: "Navigation" },
  { keys: ["G", "N"], label: "Network", group: "Navigation" },
  { keys: ["G", "D"], label: "Devices", group: "Navigation" },
  { keys: ["G", "P"], label: "Settings", group: "Navigation" },
  { keys: ["G", "H"], label: "System", group: "Navigation" },
  { keys: ["G", "L"], label: "Logs", group: "Navigation" },
]

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true
  if (target.isContentEditable) return true
  return Boolean(
    target.closest('[role="dialog"], [role="combobox"], [role="menu"]')
  )
}

export function useKeyboardChords({
  enabled = true,
  onNavigate,
  onToggleTheme,
  onExportDiagnostics,
  onOpenHelp,
}: {
  enabled?: boolean
  onNavigate: (tab: SectionId) => void
  onToggleTheme: () => void
  onExportDiagnostics?: () => void
  onOpenHelp: () => void
}) {
  const armedRef = useRef<number | null>(null)
  const timerRef = useRef<number | null>(null)
  const handlersRef = useRef({
    onNavigate,
    onToggleTheme,
    onExportDiagnostics,
    onOpenHelp,
  })
  handlersRef.current = {
    onNavigate,
    onToggleTheme,
    onExportDiagnostics,
    onOpenHelp,
  }

  useEffect(() => {
    if (!enabled) return

    function clearChord() {
      armedRef.current = null
      if (timerRef.current != null) {
        window.clearTimeout(timerRef.current)
        timerRef.current = null
      }
    }

    function onKeyDown(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (isEditableTarget(e.target)) return

      const key = e.key
      const handlers = handlersRef.current

      if (armedRef.current !== null && Date.now() - armedRef.current < 1200) {
        const dest = NAV_CHORDS[key.toLowerCase()]
        clearChord()
        if (dest) {
          e.preventDefault()
          handlers.onNavigate(dest)
        }
        return
      }

      if (key === "g" && !e.shiftKey) {
        armedRef.current = Date.now()
        timerRef.current = window.setTimeout(clearChord, 1200)
        return
      }

      if (key === "?") {
        e.preventDefault()
        handlers.onOpenHelp()
        return
      }

      if (e.shiftKey && key.toUpperCase() === "T") {
        e.preventDefault()
        handlers.onToggleTheme()
        return
      }

      if (
        e.shiftKey &&
        key.toUpperCase() === "E" &&
        handlers.onExportDiagnostics
      ) {
        e.preventDefault()
        handlers.onExportDiagnostics()
      }
    }

    window.addEventListener("keydown", onKeyDown)
    return () => {
      clearChord()
      window.removeEventListener("keydown", onKeyDown)
    }
  }, [enabled])
}
