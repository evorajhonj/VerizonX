import { Keyboard } from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { SHORTCUT_LEGEND } from "@/lib/shortcuts"

export function ShortcutsDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const actions = SHORTCUT_LEGEND.filter((s) => s.group === "Actions")
  const nav = SHORTCUT_LEGEND.filter((s) => s.group === "Navigation")

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg p-0 overflow-hidden gap-0">
        <DialogHeader className="border-b border-border px-5 py-3.5 text-left">
          <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
            <Keyboard className="size-4 text-muted-foreground" />
            Keyboard Shortcuts
          </DialogTitle>
          <DialogDescription className="sr-only">
            Navigation chords and quick actions
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-5 sm:grid-cols-2 p-5 text-xs">
          <div className="space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Actions
            </p>
            <div className="space-y-1.5">
              {actions.map((item) => (
                <div
                  key={item.label}
                  className="flex items-center justify-between gap-2 py-1"
                >
                  <span className="text-foreground">{item.label}</span>
                  <span className="flex items-center gap-1">
                    {item.keys.map((k) => (
                      <kbd
                        key={k}
                        className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground"
                      >
                        {k}
                      </kbd>
                    ))}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Go To
            </p>
            <div className="grid grid-cols-1 gap-1">
              {nav.map((item) => (
                <div
                  key={item.label}
                  className="flex items-center justify-between gap-2 py-0.5"
                >
                  <span className="text-foreground">{item.label}</span>
                  <span className="flex items-center gap-1">
                    {item.keys.map((k) => (
                      <kbd
                        key={k}
                        className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground"
                      >
                        {k}
                      </kbd>
                    ))}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
