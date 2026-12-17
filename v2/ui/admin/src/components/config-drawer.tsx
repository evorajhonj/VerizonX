import { useState } from "react"
import { Check, Monitor, Moon, RotateCcw, Settings, Sun } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Separator } from "@/components/ui/separator"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet"
import { useSidebar } from "@/components/ui/sidebar"
import {
  useTheme,
  type AccentPreset,
  type RadiusPreset,
  type SidebarVariant,
  type ThemeMode,
} from "@/lib/theme"
import { cn } from "@/lib/utils"

const THEME_MODES: { value: ThemeMode; label: string; icon: typeof Sun }[] = [
  { value: "system", label: "System", icon: Monitor },
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
]

const SIDEBAR_VARIANTS: { value: SidebarVariant; label: string }[] = [
  { value: "inset", label: "Inset" },
  { value: "pill-rail", label: "Shell 10" },
  { value: "floating", label: "Floating" },
  { value: "sidebar", label: "Sidebar" },
]

const ACCENT_PRESETS: { value: AccentPreset; label: string; swatch: string }[] = [
  { value: "default", label: "Neutral", swatch: "#262626" },
  { value: "teal", label: "Teal", swatch: "#009588" },
  { value: "violet", label: "Violet", swatch: "#6141df" },
  { value: "blue", label: "Blue", swatch: "#2563eb" },
  { value: "emerald", label: "Emerald", swatch: "#059669" },
  { value: "orange", label: "Orange", swatch: "#ea580c" },
  { value: "rose", label: "Rose", swatch: "#e11d48" },
]

const RADIUS_PRESETS: { value: RadiusPreset; label: string }[] = [
  { value: "0", label: "0" },
  { value: "0.3", label: "0.3" },
  { value: "0.5", label: "0.5" },
  { value: "0.625", label: "0.6" },
  { value: "0.85", label: "0.85" },
]

export function ConfigDrawer() {
  const [open, setOpen] = useState(false)
  const { open: sidebarOpen, setOpen: setSidebarOpen } = useSidebar()
  const {
    theme,
    setTheme,
    sidebarVariant,
    setSidebarVariant,
    accent,
    setAccent,
    radius,
    setRadius,
    resetLayout,
  } = useTheme()

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          className="rounded-full"
          aria-label="Open theme settings"
          title="Theme Settings"
        >
          <Settings className="size-4" />
        </Button>
      </SheetTrigger>

      <SheetContent side="right" className="p-0 flex flex-col">
        <div className="px-5 py-4 border-b">
          <SheetTitle className="text-base font-semibold">
            Theme Settings
          </SheetTitle>
          <SheetDescription className="text-xs mt-0.5">
            Adjust appearance, sidebar layout, accent, and corner radius.
          </SheetDescription>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
          {/* Theme mode */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">Theme</span>
              {theme !== "dark" && (
                <button
                  type="button"
                  onClick={() => setTheme("dark")}
                  className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
                >
                  <RotateCcw className="size-3" />
                  Reset
                </button>
              )}
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              {THEME_MODES.map(({ value, label, icon: Icon }) => {
                const active = theme === value
                return (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setTheme(value)}
                    className={cn(
                      "group flex flex-col items-center gap-2 rounded-lg border p-2.5 text-xs font-medium transition-all",
                      active
                        ? "border-primary bg-accent/60 text-foreground ring-1 ring-primary"
                        : "border-border hover:bg-accent/40 text-muted-foreground"
                    )}
                  >
                    <div
                      className={cn(
                        "flex h-10 w-full items-center justify-center rounded-md border",
                        value === "dark"
                          ? "bg-slate-950 border-slate-800 text-slate-100"
                          : value === "light"
                            ? "bg-white border-slate-200 text-slate-900"
                            : "bg-gradient-to-r from-white via-white to-slate-950 border-border text-slate-500"
                      )}
                    >
                      <Icon className="size-4" />
                    </div>
                    <span>{label}</span>
                  </button>
                )
              })}
            </div>
          </div>

          <Separator />

          {/* Sidebar variant */}
          <div className="space-y-2.5">
            <span className="text-sm font-medium block">Shell &amp; Sidebar</span>
            <div className="grid grid-cols-2 gap-2.5">
              {SIDEBAR_VARIANTS.map(({ value, label }) => {
                const active = sidebarVariant === value
                return (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setSidebarVariant(value)}
                    className={cn(
                      "flex flex-col items-center gap-2 rounded-lg border p-2.5 text-xs font-medium transition-all",
                      active
                        ? "border-primary bg-accent/60 text-foreground ring-1 ring-primary"
                        : "border-border hover:bg-accent/40 text-muted-foreground"
                    )}
                  >
                    <div
                      className={cn(
                        "flex h-11 w-full rounded-md border bg-muted/60 overflow-hidden",
                        value === "inset" && "p-1 gap-1",
                        value === "floating" && "p-1 gap-1 bg-background",
                        value === "pill-rail" && "p-1.5 gap-1.5 bg-background"
                      )}
                    >
                      {value === "pill-rail" ? (
                        <>
                          <div className="w-2.5 rounded-full bg-foreground/25 flex flex-col items-center py-0.5 gap-0.5">
                            <span className="size-1.5 rounded-full bg-primary" />
                            <span className="size-1 rounded-full bg-foreground/40" />
                          </div>
                          <div className="flex-1 flex flex-col gap-1">
                            <div className="h-2 rounded-full bg-muted border border-border/60" />
                            <div className="flex-1 rounded-sm bg-muted/40 border border-border/60" />
                          </div>
                        </>
                      ) : (
                        <>
                          <div
                            className={cn(
                              "w-1/3 bg-foreground/20",
                              value === "floating" &&
                                "rounded-sm border border-border",
                              value === "sidebar" && "border-r border-border"
                            )}
                          />
                          <div
                            className={cn(
                              "flex-1 bg-background",
                              value === "inset" && "rounded-sm border border-border"
                            )}
                          />
                        </>
                      )}
                    </div>
                    <span>{label}</span>
                  </button>
                )
              })}
            </div>
          </div>

          {/* Layout Density */}
          <div className="space-y-2.5">
            <span className="text-sm font-medium block">Layout</span>
            <div className="grid grid-cols-2 gap-2.5">
              {[
                { label: "Default", expanded: true },
                { label: "Compact (Icon)", expanded: false },
              ].map((opt) => {
                const active = sidebarOpen === opt.expanded
                return (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() => setSidebarOpen(opt.expanded)}
                    className={cn(
                      "flex flex-col items-center gap-2 rounded-lg border p-2.5 text-xs font-medium transition-all",
                      active
                        ? "border-primary bg-accent/60 text-foreground ring-1 ring-primary"
                        : "border-border hover:bg-accent/40 text-muted-foreground"
                    )}
                  >
                    <div className="flex h-9 w-full rounded-md border bg-muted/40 overflow-hidden p-1 gap-1">
                      <div
                        className={cn(
                          "rounded-xs bg-foreground/25",
                          opt.expanded ? "w-1/3" : "w-2.5"
                        )}
                      />
                      <div className="flex-1 rounded-xs bg-background border border-border/60" />
                    </div>
                    <span>{opt.label}</span>
                  </button>
                )
              })}
            </div>
          </div>

          <Separator />

          {/* Accent preset */}
          <div className="space-y-2.5">
            <span className="text-sm font-medium block">Accent color</span>
            <div className="grid grid-cols-3 gap-2">
              {ACCENT_PRESETS.map((preset) => {
                const active = accent === preset.value
                return (
                  <button
                    key={preset.value}
                    type="button"
                    onClick={() => setAccent(preset.value)}
                    className={cn(
                      "flex items-center gap-2 rounded-lg border px-2.5 py-2 text-xs font-medium transition-all",
                      active
                        ? "border-primary bg-accent/60 text-foreground ring-1 ring-primary"
                        : "border-border hover:bg-accent/40 text-muted-foreground"
                    )}
                  >
                    <span
                      className="flex size-3.5 items-center justify-center rounded-full shrink-0"
                      style={{ background: preset.swatch }}
                    >
                      {active && <Check className="size-2.5 text-white" />}
                    </span>
                    <span className="truncate">{preset.label}</span>
                  </button>
                )
              })}
            </div>
          </div>

          {/* Radius */}
          <div className="space-y-2.5">
            <span className="text-sm font-medium block">Radius (rem)</span>
            <div className="grid grid-cols-5 gap-1.5">
              {RADIUS_PRESETS.map((r) => {
                const active = radius === r.value
                return (
                  <button
                    key={r.value}
                    type="button"
                    onClick={() => setRadius(r.value)}
                    className={cn(
                      "h-8 rounded-md border text-xs font-medium tabular-nums transition-all",
                      active
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border hover:bg-accent text-muted-foreground"
                    )}
                  >
                    {r.label}
                  </button>
                )
              })}
            </div>
          </div>
        </div>

        <div className="border-t p-4">
          <Button
            variant="destructive"
            size="sm"
            className="w-full"
            onClick={() => {
              resetLayout()
              setSidebarOpen(true)
            }}
          >
            <RotateCcw />
            Reset to defaults
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  )
}
