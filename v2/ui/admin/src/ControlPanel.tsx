import { useEffect, useState, type FormEvent, type ReactNode } from "react"
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts"
import { toast } from "sonner"
import {
  AlertTriangle,
  ArrowUp,
  CheckCircle2,
  Database,
  Download,
  HardDrive,
  LayoutTemplate,
  Palette,
  Plus,
  RotateCcw,
  Save,
  Search,
  SlidersHorizontal,
  Smartphone,
  Trash2,
  Upload,
} from "lucide-react"
import { cn } from "@/lib/utils"
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { useDialogs } from "@/components/confirm-dialog"
import {
  CopyButton,
  EmptyState,
  SectionCard,
  StatCard,
  ToggleRow,
} from "@/components/saas-primitives"
import { BackupVault } from "./BackupVault"
import { Records, type Report } from "./Insights"
import type { NetworkState } from "./NetworkPanel"

type Slide = {
  tag: "strong" | "em" | "span"
  text: string
  color: string
  align: "left" | "center" | "right"
}
type PanelLayout = { first: "session" | "info"; radius: number; gap: number }
type Studio = {
  slides: Slide[]
  sounds: boolean
  icons?: string[]
  layout?: PanelLayout
}

const panelCode = (layout?: PanelLayout) =>
  layout
    ? '<main style="gap:' +
      layout.gap +
      "px;border-radius:" +
      layout.radius +
      'px">\n  <section data-panel="' +
      layout.first +
      '"></section>\n  <section data-panel="' +
      (layout.first === "session" ? "info" : "session") +
      '"></section>\n</main>'
    : ""

function parseLayout(value: string): PanelLayout | null {
  const m = value
    .trim()
    .match(
      /^<main style="gap:(\d{1,2})px;border-radius:(\d{1,2})px">\s*<section data-panel="(session|info)"><\/section>\s*<section data-panel="(session|info)"><\/section>\s*<\/main>$/
    )
  if (
    !m ||
    m[3] === m[4] ||
    Number(m[1]) < 8 ||
    Number(m[1]) > 32 ||
    Number(m[2]) > 32
  )
    return null
  return {
    first: m[3] as PanelLayout["first"],
    gap: Number(m[1]),
    radius: Number(m[2]),
  }
}

function markup(slides: Slide[]) {
  return slides
    .map(
      (s) =>
        "<" +
        s.tag +
        ' style="color:' +
        s.color +
        ";text-align:" +
        s.align +
        '">' +
        s.text +
        "</" +
        s.tag +
        ">"
    )
    .join("\n")
}

function parseSlides(raw: string): Slide[] | null {
  if (!raw.trim()) return []
  const lines = raw.trim().split("\n")
  if (lines.length > 6) return null
  const slides: Slide[] = []
  for (const row of lines) {
    const m =
      /^<(strong|em|span) style="color:(#[0-9a-fA-F]{6});text-align:(left|center|right)">([^<>]{1,120})<\/\1>$/.exec(
        row.trim()
      )
    if (!m || !m[4].trim()) return null
    slides.push({
      tag: m[1] as Slide["tag"],
      color: m[2],
      align: m[3] as Slide["align"],
      text: m[4],
    })
  }
  return slides
}

function Logo({ pixels }: { pixels: string }) {
  return (
    <canvas
      aria-label="Shop logo"
      width={32}
      height={32}
      className="rounded-md"
      ref={(node) => {
        if (!node || !/^[a-f0-9]{4096}$/i.test(pixels)) return
        const ctx = node.getContext("2d")!
        const im = ctx.createImageData(32, 32)
        for (let i = 0; i < 4096; i++) im.data[i] = parseInt(pixels[i], 16) * 17
        ctx.putImageData(im, 0, 0)
      }}
    />
  )
}

async function logoPixels(file: File) {
  if (
    file.size > 1048576 ||
    !["image/png", "image/jpeg", "image/webp"].includes(file.type)
  )
    throw Error()
  const bitmap = await createImageBitmap(file)
  try {
    const canvas = document.createElement("canvas")
    canvas.width = canvas.height = 32
    const ctx = canvas.getContext("2d")!
    const scale = 32 / Math.max(bitmap.width, bitmap.height)
    const w = bitmap.width * scale
    const h = bitmap.height * scale
    ctx.drawImage(bitmap, (32 - w) / 2, (32 - h) / 2, w, h)
    return Array.from(ctx.getImageData(0, 0, 32, 32).data, (n) =>
      Math.round(n / 17).toString(16)
    ).join("")
  } finally {
    bitmap.close()
  }
}

type Identity = {
  after?: string
  logo?: string
  subtitle: string
  monogram: string
  footer: string
  link: string
  alarm: number
}
const defaultIdentity: Identity = {
  subtitle: "",
  monogram: "",
  footer: "",
  link: "",
  alarm: 0,
}

function safeIdentity(v: unknown): Identity {
  if (!v || typeof v !== "object") return defaultIdentity
  const i = v as Identity
  return [i.subtitle, i.monogram, i.footer, i.link].every(
    (s) => typeof s === "string"
  ) &&
    Number.isInteger(i.alarm) &&
    i.alarm >= 0 &&
    i.alarm <= 1800 &&
    i.subtitle.length <= 128 &&
    i.footer.length <= 96 &&
    /^[a-zA-Z0-9]{0,3}$/.test(i.monogram) &&
    (!i.logo || /^[0-9a-f]{4096}$/i.test(i.logo)) &&
    ["", "device", "rates", "heading"].includes(i.after || "") &&
    ["", "device", "rates", "heading"].includes(i.link)
    ? i
    : defaultIdentity
}

export type Policy = {
  identity?: Identity
  studio?: Studio
  show_rates: boolean
  show_coin: boolean
  show_voucher: boolean
  version: number
  manual: boolean
  limit: number
  idle: number
  debounce: number
  quiet: number
  brand: string
  notice: string
  accent: string
}

export type Metrics = {
  themes?: {
    active: string
    list: { prefix: string; brand: string; revision: number }[]
  }
  edge?: {
    portal: number
    ceiling: number
    sessions?: number
    uplink:[string, string] | null
  }
  kernel?: string | null
  clock?: number
  temperature?: number | null
  model?: string | null
  arch?: string
  updates?: {
    github?: boolean
    ab?: boolean
    history?: {
      at: number
      target: string
      sequence: number
      event: string
      bytes: number
    }[]
    slots: [number, number] | null
    pending: {
      file: string
      header: null | {
        target: string
        sequence: number
        size: number
        arch: string
        sha256: string
      }
    }[]
  }
  schedule: { keep?: number; hours: number; copies: [string, string][] }
  dhcp: [number, number, number, string, string]
  firmware: boolean
  total: number | null
  available: number | null
  load: string | null
  bytes: number
}

type Grants = {
  used_ms?: number[]
  start: number
  daily: number[]
  recent: {
    at: number
    seconds: number
    cents: number
    station: number | null
    source: string
  }[]
}

const grantChartConfig = {
  credited: { label: "Credited (min)", color: "var(--chart-1)" },
  used: { label: "Used (min)", color: "var(--chart-2)" },
} satisfies ChartConfig

const stamp = (n: number) =>
  n ? new Date(n).toLocaleString("en-PH", { timeZone: "Asia/Manila" }) : "—"
const mb = (n: number) => Math.round(n / 1024) + " MiB"

function GrantChart({ data }: { data: Grants }) {
  const billed = data.used_ms ?? []
  const total = data.daily.reduce((a, b) => a + b, 0)
  const chartData = data.daily.map((seconds, i) => ({
    day: new Date(data.start + i * 86400000).toLocaleDateString("en-PH", {
      weekday: "short",
      timeZone: "Asia/Manila",
    }),
    credited: Math.floor(seconds / 60),
    used: billed[i] ? Math.floor(billed[i] / 60000) : 0,
  }))

  return (
    <SectionCard
      title="7-day time activity"
      description={`Credited ${Math.floor(total / 60)} min · Manila time`}
    >
      {total > 0 || billed.some((b) => b > 0) ? (
        <ChartContainer
          config={grantChartConfig}
          className="h-44 w-full aspect-auto"
        >
          <BarChart
            data={chartData}
            margin={{ top: 8, right: 8, left: -18, bottom: 0 }}
          >
            <CartesianGrid vertical={false} strokeDasharray="3 3" />
            <XAxis dataKey="day" tickLine={false} axisLine={false} />
            <YAxis tickLine={false} axisLine={false} width={40} />
            <ChartTooltip
              content={
                <ChartTooltipContent formatter={(v) => `${v} min`} />
              }
            />
            <Bar
              dataKey="credited"
              fill="var(--color-credited)"
              radius={[4, 4, 0, 0]}
            />
            {billed.length === 7 && (
              <Bar
                dataKey="used"
                fill="var(--color-used)"
                radius={[4, 4, 0, 0]}
              />
            )}
          </BarChart>
        </ChartContainer>
      ) : (
        <p className="text-sm text-muted-foreground">
          No linked grants this week.
        </p>
      )}

      {data.recent.length > 0 && (
        <Accordion type="single" collapsible className="border-t pt-1">
          <AccordionItem value="recent" className="border-b-0">
            <AccordionTrigger className="py-2 text-xs text-muted-foreground hover:no-underline">
              Recent grants ({data.recent.length})
            </AccordionTrigger>
            <AccordionContent>
              <div className="divide-y rounded-lg border text-xs">
                {data.recent.map((row, i) => (
                  <div
                    key={i}
                    className="flex flex-wrap justify-between gap-2 px-3 py-2"
                  >
                    <div>
                      <span className="font-medium">
                        {row.source}
                        {row.station ? " · #" + row.station : ""}
                      </span>
                      <div className="text-muted-foreground">
                        {stamp(row.at)}
                      </div>
                    </div>
                    <strong className="tabular-nums">
                      {row.cents ? "₱" + (row.cents / 100).toFixed(2) + " · " : ""}
                      {Math.floor(row.seconds / 60)} min
                    </strong>
                  </div>
                ))}
              </div>
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      )}
    </SectionCard>
  )
}

const ACCENT_PRESETS = [
  "#6141df",
  "#2563eb",
  "#0f766e",
  "#16a34a",
  "#ea580c",
  "#e11d48",
  "#18181b",
]

type Result = {
  grants?: Grants
  history?: { at: number; actor: string; detail: string }[]
  file?: string
  sha?: string
}

type Props = {
  report: (body: object) => Promise<Report>
  tab: string
  section?: "health" | "backups" | "updates"
  initialDevice?: number
  presenceSlot?: ReactNode
  policy: Policy
  system: Metrics
  network: NetworkState
  uptime: number
  write: (body: object) => Promise<Result>
}

export function ControlPanel({
  report,
  tab,
  section,
  initialDevice,
  presenceSlot,
  policy,
  system,
  network,
  uptime,
  write,
}: Props) {
  const dialogs = useDialogs()
  const [prefix, setPrefix] = useState(system.themes?.active ?? system.dhcp[3])
  const [p, set] = useState(policy)
  const [code, editCode] = useState(() => markup(policy.studio?.slides || []))
  const slides = parseSlides(code)
  const [layoutCode, setLayout] = useState(() =>
    panelCode(policy.studio?.layout)
  )
  const layout = parseLayout(layoutCode)
  const icons = p.studio?.icons ?? []
  const changeIcons = (nextIcons: string[]) =>
    set((prev) => ({
      ...prev,
      studio: {
        ...prev.studio,
        icons: nextIcons,
        sounds: !!prev.studio?.sounds,
        slides: prev.studio?.slides ?? [],
      },
    }))
  const identity = p.identity ?? defaultIdentity
  const updateIdentity = (change: Partial<Identity>) =>
    set({ ...p, identity: { ...identity, ...change } })

  type Theme = Pick<Policy, "brand" | "notice" | "accent"> & {
    layoutCode?: string
    icons?: string[]
    banners?: string
    sounds?: boolean
    identity?: Identity
  }
  const [themes, library] = useState<Theme[]>(() => {
    try {
      const saved: unknown = JSON.parse(
        localStorage.getItem("vx.theme.v1") || "[]"
      )
      return Array.isArray(saved)
        ? saved
            .filter(
              (t) =>
                typeof t?.brand === "string" &&
                typeof t.notice === "string" &&
                typeof t.accent === "string" &&
                /^#[0-9a-f]{6}$/i.test(t.accent) &&
                t.brand.length <= 24 &&
                t.notice.length <= 120
            )
            .slice(0, 8)
            .map(({ brand, notice, accent, banners, sounds, identity: id }) => ({
              brand,
              notice,
              accent,
              identity: safeIdentity(id),
              banners:
                typeof banners === "string" &&
                banners.length <= 1600 &&
                parseSlides(banners)
                  ? banners
                  : undefined,
              sounds: sounds === true,
            }))
        : []
    } catch {
      return []
    }
  })

  function storeThemes(next: Theme[]) {
    try {
      localStorage.setItem("vx.theme.v1", JSON.stringify(next))
      library(next)
      toast.success("Browser theme library updated")
    } catch {
      toast.error("Browser storage unavailable")
    }
  }

  const [direct, access] = useState(system.dhcp[4] !== "vlan")
  const [busy, lock] = useState(false)
  const [operation, choose] = useState("add")
  const [timeline, openTimeline] = useState(false)
  const [selected, select] = useState(initialDevice || 0)
  const [deviceQuery, setDeviceQuery] = useState("")
  const [grants, graph] = useState<Grants>()
  const [events, show] = useState<Result["history"]>()
  const [copy, snapshot] = useState<Result>()
  const [schedHours, setSchedHours] = useState(String(system.schedule.hours))
  const [designFile, setDesignFile] = useState("")
  const [topupMode, setTopupMode] = useState("")
  const [memberKind, setMemberKind] = useState("")
  const [voidEvent, setVoidEvent] = useState("")
  const [mergeTarget, setMergeTarget] = useState("")
  const [moveTarget, setMoveTarget] = useState("")
  const [settingsTab, setSettingsTab] = useState<
    "branding" | "studio" | "policies" | "themes"
  >("branding")

  const isSettingsDirty =
    JSON.stringify({ ...p, version: 0 }) !==
      JSON.stringify({ ...policy, version: 0 }) ||
    code !== markup(policy.studio?.slides || []) ||
    layoutCode !== panelCode(policy.studio?.layout)

  useEffect(() => {
    setSchedHours(String(system.schedule.hours))
  }, [system.schedule.hours])

  useEffect(() => {
    if (!isSettingsDirty && p.version !== policy.version) {
      set(policy)
      editCode(markup(policy.studio?.slides || []))
      setLayout(panelCode(policy.studio?.layout))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [policy.version])

  const device = network.clients.find((c) => c.client === selected)

  function pickDevice(clientId: number) {
    select(clientId)
    choose("add")
    openTimeline(false)
    show(undefined)
    graph(undefined)
    if (clientId) void run({ action: "history", client: clientId }, "")
  }

  useEffect(() => {
    if (tab !== "Devices") return
    if (initialDevice && initialDevice > 0 && initialDevice !== selected) {
      pickDevice(initialDevice)
      return
    }
    if (!selected && network.clients.length > 0) {
      pickDevice(network.clients[0].client)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, initialDevice, network.clients.length])

  async function run(body: object, success: string) {
    if (busy) return
    lock(true)
    try {
      const result = await write(body)
      if (success === "Settings saved")
        set((prev) => ({ ...prev, version: prev.version + 1 }))
      if (success === "Customer updated" || success.startsWith("Time moved")) {
        choose("add")
        show(undefined)
        const history = await write({ action: "history", client: selected })
        show(history.history)
        graph(history.grants)
      }
      if (result.history) {
        show(result.history)
        graph(result.grants)
      }
      if (result.file) snapshot(result)
      if (success) toast.success(success)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      lock(false)
    }
  }

  function numberField(
    key: "limit" | "idle" | "debounce" | "quiet",
    title: string,
    min: number,
    max: number
  ) {
    return (
      <div className="space-y-1.5">
        <Label className="text-xs text-muted-foreground">{title}</Label>
        <Input
          required
          type="number"
          min={min}
          max={max}
          value={p[key]}
          onChange={(e) => set({ ...p, [key]: Number(e.target.value) })}
        />
      </div>
    )
  }

  async function submitSettings(e?: FormEvent) {
    e?.preventDefault()
    if (p.idle !== 0 && p.idle < 30) {
      toast.error("Portal inactivity must be 0 or at least 30 seconds.")
      return
    }
    if (layoutCode.trim() && !layout) {
      toast.error("Correct the panel markup before saving.")
      return
    }
    if (!slides) {
      toast.error("Correct the banner markup before saving.")
      return
    }
    await run(
      {
        action: "save",
        policy: {
          ...p,
          studio: {
            slides,
            icons,
            layout: layout ?? undefined,
            sounds: p.studio?.sounds || false,
          },
        },
      },
      "Settings saved"
    )
  }

  /* SETTINGS TAB */
  if (tab === "Settings") {
    const settingsNav = [
      { id: "branding", label: "Branding", icon: Palette },
      { id: "studio", label: "Layout", icon: LayoutTemplate },
      { id: "policies", label: "Policies", icon: SlidersHorizontal },
      { id: "themes", label: "Themes", icon: Smartphone },
    ] as const
    return (
      <form onSubmit={submitSettings} className="space-y-4">
        <div className="flex flex-col gap-5 lg:flex-row lg:gap-8">
          <aside className="lg:w-44 shrink-0">
            <div className="lg:hidden">
              <Select
                value={settingsTab}
                onValueChange={(v) => setSettingsTab(v as typeof settingsTab)}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Section" />
                </SelectTrigger>
                <SelectContent>
                  {settingsNav.map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <nav className="hidden lg:flex lg:flex-col lg:sticky lg:top-20 gap-1">
              {settingsNav.map((item) => {
                const Icon = item.icon
                const active = settingsTab === item.id
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSettingsTab(item.id)}
                    className={cn(
                      "flex items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors text-left",
                      active
                        ? "bg-muted text-foreground"
                        : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                    )}
                  >
                    <Icon className="size-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                )
              })}
            </nav>
          </aside>

          <div className="flex-1 min-w-0 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-border">
              <div className="flex items-center gap-2">
                {isSettingsDirty && (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-orange-500/10 px-2.5 py-0.5 text-[11px] font-medium text-orange-600 dark:text-orange-400">
                    <span className="size-1.5 rounded-full bg-current" />
                    Unsaved
                  </span>
                )}
                {p.version !== policy.version && (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-destructive/10 px-2.5 py-0.5 text-[11px] font-medium text-destructive">
                    Updated remotely
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {p.version !== policy.version && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      set(policy)
                      setLayout(panelCode(policy.studio?.layout))
                      editCode(markup(policy.studio?.slides || []))
                      toast.info("Synced latest settings")
                    }}
                  >
                    Sync latest
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={!isSettingsDirty && p.version === policy.version}
                  onClick={() => {
                    set(policy)
                    setLayout(panelCode(policy.studio?.layout))
                    editCode(markup(policy.studio?.slides || []))
                    toast.info("Changes discarded")
                  }}
                >
                  <RotateCcw />
                  Reset
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={busy || p.version !== policy.version}
                >
                  <Save />
                  Save
                </Button>
              </div>
            </div>

            <Tabs
              value={settingsTab}
              onValueChange={(v) =>
                setSettingsTab(v as typeof settingsTab)
              }
              className="space-y-4"
            >

          <TabsContent value="branding">
            <div className="grid gap-5 @3xl/main:grid-cols-12 items-start">
              <div className="@3xl/main:col-span-7 space-y-4 min-w-0">
                <SectionCard title="Portal Identity">
                  <div className="grid gap-3.5 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label className="text-xs text-muted-foreground">
                        Portal name
                      </Label>
                      <Input
                        required
                        maxLength={24}
                        value={p.brand}
                        onChange={(e) => set({ ...p, brand: e.target.value })}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs text-muted-foreground">
                        Business subtitle
                      </Label>
                      <Input
                        maxLength={64}
                        value={identity.subtitle}
                        onChange={(e) =>
                          updateIdentity({ subtitle: e.target.value })
                        }
                      />
                    </div>
                    <div className="space-y-1.5 sm:col-span-2">
                      <Label className="text-xs text-muted-foreground">
                        Announcement banner
                      </Label>
                      <Input
                        maxLength={120}
                        value={p.notice}
                        onChange={(e) => set({ ...p, notice: e.target.value })}
                      />
                    </div>
                    <div className="space-y-1.5 sm:col-span-2">
                      <Label className="text-xs text-muted-foreground">
                        Brand accent color
                      </Label>
                      <div className="flex flex-wrap items-center gap-2">
                        {ACCENT_PRESETS.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            onClick={() => set({ ...p, accent: hex })}
                            className="size-7 rounded-full border-2 transition-transform hover:scale-110"
                            style={{
                              background: hex,
                              borderColor:
                                p.accent.toLowerCase() === hex
                                  ? "var(--foreground)"
                                  : "transparent",
                            }}
                            aria-label={`Set accent ${hex}`}
                          />
                        ))}
                        <input
                          type="color"
                          value={p.accent}
                          onChange={(e) =>
                            set({ ...p, accent: e.target.value })
                          }
                          className="h-8 w-12 rounded-md border cursor-pointer"
                        />
                        <code className="text-xs font-mono text-muted-foreground">
                          {p.accent}
                        </code>
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs text-muted-foreground">
                        Shop logo (PNG/JPG/WebP ≤1 MB)
                      </Label>
                      <Input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={async (e) => {
                          const el = e.currentTarget
                          const file = el.files?.[0]
                          if (!file) return
                          el.disabled = true
                          try {
                            const logo = await logoPixels(file)
                            if (el.isConnected)
                              set((prev) => ({
                                ...prev,
                                identity: {
                                  ...(prev.identity ?? defaultIdentity),
                                  logo,
                                },
                              }))
                            toast.success("Logo loaded into draft")
                          } catch {
                            toast.error("Choose a PNG, JPEG or WebP up to 1 MB.")
                          } finally {
                            el.value = ""
                            el.disabled = false
                          }
                        }}
                      />
                      {identity.logo && (
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          onClick={() => updateIdentity({ logo: "" })}
                        >
                          Remove logo
                        </Button>
                      )}
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs text-muted-foreground">
                        Monogram initials (max 3)
                      </Label>
                      <Input
                        placeholder="Default logo"
                        pattern="[a-zA-Z0-9]{0,3}"
                        maxLength={3}
                        value={identity.monogram}
                        onChange={(e) =>
                          updateIdentity({
                            monogram: e.target.value.toUpperCase(),
                          })
                        }
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs text-muted-foreground">
                        After payment jump
                      </Label>
                      <Select
                        value={identity.after || "__stay__"}
                        onValueChange={(v) =>
                          updateIdentity({ after: v === "__stay__" ? "" : v })
                        }
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__stay__">Stay here</SelectItem>
                          <SelectItem value="heading">Session</SelectItem>
                          <SelectItem value="device">My device</SelectItem>
                          <SelectItem value="rates">WiFi rates</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs text-muted-foreground">
                        Low-time alarm (sec, 0 off)
                      </Label>
                      <Input
                        type="number"
                        min={0}
                        max={1800}
                        required
                        value={Number.isNaN(identity.alarm) ? "" : identity.alarm}
                        onChange={(e) =>
                          updateIdentity({ alarm: e.target.valueAsNumber })
                        }
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs text-muted-foreground">
                        Footer label
                      </Label>
                      <Input
                        maxLength={48}
                        value={identity.footer}
                        onChange={(e) =>
                          updateIdentity({ footer: e.target.value })
                        }
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs text-muted-foreground">
                        Footer link target
                      </Label>
                      <Select
                        value={identity.link || "__text__"}
                        onValueChange={(v) =>
                          updateIdentity({ link: v === "__text__" ? "" : v })
                        }
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__text__">Text only</SelectItem>
                          <SelectItem value="device">My device</SelectItem>
                          <SelectItem value="rates">WiFi rates</SelectItem>
                          <SelectItem value="heading">Session</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                </SectionCard>

                <SectionCard
                  title="Portal modules & audio"
                  description="Control which purchase methods and sounds appear on the customer page."
                >
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    <ToggleRow
                      id="vx-show-rates"
                      title="WiFi rates table"
                      checked={p.show_rates !== false}
                      onCheckedChange={(v) => set({ ...p, show_rates: v })}
                    />
                    <ToggleRow
                      id="vx-show-coin"
                      title="Coin purchases"
                      checked={p.show_coin !== false}
                      onCheckedChange={(v) => set({ ...p, show_coin: v })}
                    />
                    <ToggleRow
                      id="vx-show-voucher"
                      title="Voucher redemption"
                      checked={p.show_voucher !== false}
                      onCheckedChange={(v) => set({ ...p, show_voucher: v })}
                    />
                    <ToggleRow
                      id="vx-sounds"
                      title="Coin & countdown tones"
                      checked={p.studio?.sounds || false}
                      onCheckedChange={(v) =>
                        set({
                          ...p,
                          studio: {
                            icons,
                            slides: slides || [],
                            sounds: v,
                          },
                        })
                      }
                    />
                  </div>
                </SectionCard>
              </div>

              <div className="@3xl/main:col-span-5 @3xl/main:sticky @3xl/main:top-20 min-w-0">
                <Card className="gap-4 py-5 shadow-xs">
                  <CardHeader className="px-5">
                    <CardTitle className="text-sm flex items-center gap-2">
                      <Smartphone className="size-4 text-primary" />
                      Live mobile portal preview
                    </CardTitle>
                    <CardDescription>
                      Updates instantaneously as you edit branding fields.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="px-5">
                    <div className="mx-auto max-w-[300px] rounded-[26px] border-4 border-foreground/15 bg-background p-4 shadow-lg space-y-3 break-words">
                      <div className="mx-auto h-1 w-14 rounded-full bg-muted-foreground/25" />
                      <div className="flex items-center gap-2 pt-1">
                        {identity.logo ? (
                          <Logo pixels={identity.logo} />
                        ) : identity.monogram ? (
                          <span
                            className="flex size-8 items-center justify-center rounded-lg text-xs font-bold text-white"
                            style={{ background: p.accent }}
                          >
                            {identity.monogram}
                          </span>
                        ) : (
                          <img alt="" width={28} src="/admin/VerizonX.svg" />
                        )}
                        <div className="min-w-0 leading-tight">
                          <strong className="block text-sm truncate">
                            {p.brand || "VerizonX"}
                          </strong>
                          {identity.subtitle && (
                            <span className="text-[11px] text-muted-foreground truncate block">
                              {identity.subtitle}
                            </span>
                          )}
                        </div>
                      </div>
                      <div
                        className="rounded-xl p-4 text-white space-y-1 shadow-sm"
                        style={{
                          background: `linear-gradient(135deg, #1e1b4b, ${p.accent})`,
                        }}
                      >
                        <p className="text-[11px] opacity-80">Time remaining</p>
                        <strong className="text-2xl font-bold tracking-tight tabular-nums block">
                          01:00:00
                        </strong>
                      </div>
                      {p.notice && (
                        <p className="text-xs text-muted-foreground">
                          {p.notice}
                        </p>
                      )}
                      {p.show_coin !== false && (
                        <div
                          className="py-2.5 rounded-lg text-center text-xs font-semibold text-white"
                          style={{ background: p.accent }}
                        >
                          Insert coin
                        </div>
                      )}
                      <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
                        {p.show_voucher !== false && (
                          <span className="rounded-md border px-2 py-1">
                            Use voucher
                          </span>
                        )}
                        {p.show_rates !== false && (
                          <span className="rounded-md border px-2 py-1">
                            WiFi rates
                          </span>
                        )}
                      </div>
                      <div className="border-t pt-2 flex items-center justify-between text-[11px] text-muted-foreground">
                        <span>My device · #27</span>
                        {identity.footer && (
                          <span style={{ color: p.accent }}>
                            {identity.footer}
                          </span>
                        )}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </div>
            </div>
          </TabsContent>

          <TabsContent value="studio" className="space-y-4">
            <SectionCard
              title="Rotating banners & media icons"
              description="Up to 6 rotating lines (8s interval) paired with optional 32 px icons."
            >
              <div className="space-y-2">
                <Label className="text-xs text-muted-foreground">
                  Upload banner icon ({icons.length}/6)
                </Label>
                <Input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  disabled={icons.length >= 6 || busy}
                  onChange={async (e) => {
                    const el = e.target
                    const file = el.files?.[0]
                    el.value = ""
                    if (!file) return
                    el.disabled = true
                    try {
                      const pixels = await logoPixels(file)
                      if (el.isConnected) changeIcons([...icons, pixels])
                      toast.success("Icon added")
                    } catch {
                      toast.error("Choose a PNG, JPEG or WebP up to 1 MB.")
                    } finally {
                      el.disabled = icons.length >= 5
                    }
                  }}
                />
                {icons.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {icons.map((v, i) => (
                      <div
                        key={i}
                        className="flex items-center gap-2 rounded-lg border p-2 text-xs"
                      >
                        <Logo pixels={v} />
                        <span className="font-mono">#{i + 1}</span>
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          onClick={() => updateIdentity({ logo: v })}
                        >
                          Logo
                        </Button>
                        {i > 0 && (
                          <Button
                            type="button"
                            size="icon-xs"
                            variant="outline"
                            onClick={() => {
                              const next = icons.slice()
                              next.splice(i, 1)
                              next.splice(i - 1, 0, v)
                              changeIcons(next)
                            }}
                          >
                            <ArrowUp className="size-3" />
                          </Button>
                        )}
                        <Button
                          type="button"
                          size="icon-xs"
                          variant="ghost"
                          onClick={() =>
                            changeIcons(icons.filter((_, j) => j !== i))
                          }
                        >
                          <Trash2 className="size-3 text-destructive" />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="slide-code" className="text-xs text-muted-foreground">
                  Banner markup (strong / em / span)
                </Label>
                <Textarea
                  id="slide-code"
                  className="font-mono text-xs"
                  spellCheck={false}
                  rows={4}
                  maxLength={1600}
                  value={code}
                  onChange={(e) => editCode(e.target.value)}
                />
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={!slides || slides.length >= 6}
                    onClick={() =>
                      editCode(
                        markup([
                          ...(slides || []),
                          {
                            tag: "strong",
                            align: "center",
                            color: "#5134bb",
                            text: "Welcome to " + p.brand.replace(/[<>]/g, ""),
                          },
                        ])
                      )
                    }
                  >
                    <Plus />
                    Add banner
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={() => editCode(markup(policy.studio?.slides || []))}
                  >
                    Discard banner edits
                  </Button>
                </div>
              </div>

              {slides ? (
                <div className="space-y-2">
                  {slides.map((s, i) => {
                    const Tag = s.tag
                    return (
                      <div
                        key={i}
                        className="rounded-lg border bg-card p-3 flex items-center gap-2 break-all"
                        style={{ color: s.color, textAlign: s.align }}
                      >
                        {icons[i] && <Logo pixels={icons[i]} />}
                        <Tag className="flex-1">{s.text}</Tag>
                      </div>
                    )
                  })}
                </div>
              ) : (
                <Alert variant="destructive">
                  <AlertTriangle />
                  <AlertDescription>
                    Invalid banner format. Use strong, em, or span without
                    custom attributes or nested tags.
                  </AlertDescription>
                </Alert>
              )}
            </SectionCard>

            <SectionCard
              title="Portal panel layout"
              description="Customize section order, corner radius (0–32 px), and gap (8–32 px)."
            >
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() =>
                    setLayout(
                      panelCode({ first: "session", radius: 16, gap: 12 })
                    )
                  }
                >
                  Session first
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() =>
                    setLayout(panelCode({ first: "info", radius: 8, gap: 16 }))
                  }
                >
                  Rates first
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  onClick={() => setLayout("")}
                >
                  Default layout
                </Button>
              </div>
              <Textarea
                className="font-mono text-xs"
                rows={4}
                maxLength={320}
                value={layoutCode}
                onChange={(e) => setLayout(e.target.value)}
              />
              {layoutCode.trim() && !layout ? (
                <Alert variant="destructive">
                  <AlertTriangle />
                  <AlertDescription>Invalid panel markup</AlertDescription>
                </Alert>
              ) : (
                <div
                  aria-label="Panel preview"
                  className="grid sm:grid-cols-2"
                  style={{ gap: layout?.gap ?? 14 }}
                >
                  {(layout?.first === "info"
                    ? ["Rates · My device", "Time · Actions"]
                    : ["Time · Actions", "Rates · My device"]
                  ).map((label) => (
                    <div
                      key={label}
                      className="border p-3 text-center text-xs font-medium"
                      style={{
                        borderRadius: layout?.radius ?? 16,
                        background: label.startsWith("Time")
                          ? p.accent
                          : "var(--muted)",
                        color: label.startsWith("Time")
                          ? "#fff"
                          : "var(--foreground)",
                      }}
                    >
                      {label}
                    </div>
                  ))}
                </div>
              )}
            </SectionCard>
          </TabsContent>

          <TabsContent value="policies" className="space-y-4">
            <SectionCard
              title="Customer pause policy"
              description="Control manual pausing and browser inactivity timeouts."
            >
              <ToggleRow
                id="vx-manual-pause"
                title="Allow customer pause"
                description="Customers can pause their active timer from the captive portal."
                checked={p.manual}
                onCheckedChange={(v) => set({ ...p, manual: v })}
              />
              <div className="grid sm:grid-cols-2 gap-3.5">
                {numberField("limit", "Pauses per session (0 = unlimited)", 0, 100)}
                {numberField("idle", "Portal inactivity timeout (sec, 0 = off)", 0, 86400)}
              </div>
              <p className="text-xs text-muted-foreground">
                Closing or backgrounding the portal can trigger auto-pause even
                while WiFi remains connected. Minimum non-zero value is 30s.
              </p>
            </SectionCard>

            <SectionCard
              title="Coin slot timing calibration"
              description="Fine-tune hardware coin pulse debounce and burst completion threshold."
            >
              <div className="grid sm:grid-cols-2 gap-3.5">
                {numberField("debounce", "Debounce (10–100 ms)", 10, 100)}
                {numberField("quiet", "End of burst (150–1000 ms)", 150, 1000)}
              </div>
            </SectionCard>

            {presenceSlot}
          </TabsContent>

          <TabsContent value="themes" className="space-y-4">
            <SectionCard
              title="Browser theme presets"
              description="Save up to 8 branding & layout presets locally in this browser."
              action={
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!slides || !p.brand.trim() || themes.length >= 8}
                  onClick={() =>
                    storeThemes([
                      ...themes,
                      {
                        brand: p.brand,
                        notice: p.notice,
                        accent: p.accent,
                        identity,
                        layoutCode,
                        icons,
                        banners: code,
                        sounds: p.studio?.sounds,
                      },
                    ])
                  }
                >
                  <Plus />
                  Save current draft
                </Button>
              }
            >
              {themes.length ? (
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {themes.map((t, i) => (
                    <div
                      key={i}
                      className="flex items-center justify-between gap-2 rounded-lg border p-3"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="size-5 rounded-full shrink-0 border"
                          style={{ background: t.accent }}
                        />
                        <span className="font-medium text-sm truncate">
                          {t.brand}
                        </span>
                      </div>
                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          onClick={() => {
                            const {
                              brand,
                              notice,
                              accent,
                              banners,
                              sounds,
                            } = t
                            setLayout(
                              typeof t.layoutCode === "string"
                                ? t.layoutCode
                                : ""
                            )
                            const nextIcons = Array.isArray(t.icons)
                              ? t.icons
                                  .filter(
                                    (v) =>
                                      typeof v === "string" &&
                                      /^[a-f0-9]{4096}$/i.test(v)
                                  )
                                  .slice(0, 6)
                              : []
                            if (banners !== undefined) editCode(banners)
                            set({
                              ...p,
                              brand,
                              notice,
                              accent,
                              identity: t.identity ?? defaultIdentity,
                              studio:
                                banners === undefined
                                  ? p.studio
                                  : {
                                      icons: nextIcons,
                                      slides: parseSlides(banners) || [],
                                      sounds: !!sounds,
                                    },
                            })
                            toast.success(`Loaded theme "${brand}"`)
                          }}
                        >
                          Load
                        </Button>
                        <Button
                          type="button"
                          size="icon-xs"
                          variant="ghost"
                          onClick={() =>
                            storeThemes(themes.filter((_, j) => j !== i))
                          }
                        >
                          <Trash2 className="size-3.5 text-destructive" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState
                  icon={Palette}
                  title="No saved browser themes"
                  description="Snapshot your current portal branding above to quickly switch designs."
                />
              )}
            </SectionCard>

            {system.themes && (
              <SectionCard
                title={`Per-subnet network themes · ${system.themes.active}.0/24 active`}
                description="Assign the saved portal design to specific LAN subnets."
              >
                <div className="flex flex-wrap gap-2 items-end">
                  <div className="space-y-1.5 flex-1 min-w-44">
                    <Label className="text-xs text-muted-foreground">
                      LAN prefix
                    </Label>
                    <Input
                      value={prefix}
                      onChange={(e) => setPrefix(e.target.value)}
                      placeholder="10.44.0"
                    />
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    className="h-9"
                    disabled={busy}
                    onClick={() =>
                      run(
                        {
                          action: "theme",
                          source: policy.version,
                          prefix,
                          revision:
                            system.themes?.list.find((t) => t.prefix === prefix)
                              ?.revision ?? 0,
                          remove: false,
                        },
                        "Network theme published"
                      )
                    }
                  >
                    Assign saved design
                  </Button>
                </div>
                {system.themes.list.length > 0 && (
                  <div className="divide-y rounded-lg border">
                    {system.themes.list.map((t) => (
                      <div
                        className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-sm"
                        key={t.prefix}
                      >
                        <span>
                          <code className="font-mono text-xs">
                            {t.prefix}.0/24
                          </code>{" "}
                          · {t.brand}
                        </span>
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          disabled={busy}
                          onClick={() =>
                            run(
                              {
                                action: "theme",
                                prefix: t.prefix,
                                source: policy.version,
                                revision: t.revision,
                                remove: true,
                              },
                              "Network restored to default design"
                            )
                          }
                        >
                          Use default
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </SectionCard>
            )}
          </TabsContent>
        </Tabs>
          </div>
        </div>
      </form>
    )
  }

  /* DEVICES TAB — Master-Detail Split Layout */
  if (tab === "Devices") {
    const q = deviceQuery.trim().toLowerCase()
    const filteredDevices = network.clients.filter((c) =>
      !q
        ? true
        : [c.client, c.alias, c.hostname, c.ip, c.last_ip, c.mac, c.kind]
            .filter(Boolean)
            .join(" ")
            .toLowerCase()
            .includes(q)
    )
    const deviceStatus = device
      ? device.ban
        ? "Blocked"
        : !device.remaining
          ? "Idle"
          : device.paused
            ? "Paused"
            : network.held
              ? "Held"
              : "Active"
      : ""

    return (
      <div className="grid gap-5 @3xl/main:grid-cols-12 items-start">
        {/* Master list (left 4 cols) */}
        <Card className="@3xl/main:col-span-4 gap-0 py-0 overflow-hidden shadow-xs @3xl/main:sticky @3xl/main:top-20">
          <div className="p-4 border-b space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold">Registered devices</h2>
                <p className="text-xs text-muted-foreground">
                  Click any endpoint to inspect
                </p>
              </div>
              <Badge variant="secondary" className="tabular-nums">
                {network.clients.length}
              </Badge>
            </div>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
              <Input
                type="search"
                value={deviceQuery}
                onChange={(e) => setDeviceQuery(e.target.value)}
                placeholder="Filter #ID, alias, IP, MAC…"
                className="h-8 pl-8 text-xs"
              />
            </div>
          </div>

          <div className="max-h-[540px] overflow-y-auto divide-y">
            {filteredDevices.length === 0 ? (
              <div className="p-6 text-center text-xs text-muted-foreground">
                {network.clients.length
                  ? "No devices match this filter."
                  : "No client devices observed yet."}
              </div>
            ) : (
              filteredDevices.map((c) => {
                const isSelected = c.client === selected
                const dot = c.ban
                  ? "bg-destructive"
                  : !c.remaining
                    ? "bg-muted-foreground/40"
                    : c.paused
                      ? "bg-amber-500"
                      : "bg-emerald-500"
                const initials = (c.alias?.trim() || `#${c.client}`)
                  .slice(0, 2)
                  .toUpperCase()
                return (
                  <button
                    key={c.client}
                    type="button"
                    disabled={busy}
                    onClick={() => pickDevice(c.client)}
                    className={cn(
                      "flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:bg-muted/60",
                      isSelected && "bg-muted/80"
                    )}
                  >
                    <div className="relative shrink-0">
                      <Avatar className="size-8 border">
                        <AvatarFallback className="text-[11px] font-semibold">
                          {initials}
                        </AvatarFallback>
                      </Avatar>
                      <span
                        className={cn(
                          "absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full ring-2 ring-card",
                          dot
                        )}
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-medium truncate">
                          #{c.client} {c.alias || "Unnamed"}
                        </span>
                        {c.ap && (
                          <Badge
                            variant="outline"
                            className="text-[10px] px-1 py-0"
                          >
                            AP
                          </Badge>
                        )}
                      </div>
                      <p className="text-[11px] text-muted-foreground font-mono truncate">
                        {c.ip || c.last_ip || "Browser"}
                        {c.mac ? ` · ${c.mac}` : ""}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-xs font-semibold tabular-nums">
                        {c.remaining ? Math.ceil(c.remaining / 60000) : 0}m
                      </p>
                      <p className="text-[10px] text-muted-foreground capitalize">
                        {c.ban ? "Blocked" : c.kind || "guest"}
                      </p>
                    </div>
                  </button>
                )
              })
            )}
          </div>
        </Card>

        {/* Detail inspector (right 8 cols) */}
        <div className="@3xl/main:col-span-8 min-w-0 space-y-4">
          {!device ? (
            <EmptyState icon={Smartphone} title="Select a device" />
          ) : (
            <div className="space-y-4">
              <div className="rounded-xl border border-border bg-card overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Avatar className="size-8 border border-border shrink-0">
                      <AvatarFallback className="text-[11px] font-semibold">
                        {(device.alias?.trim() || `#${device.client}`)
                          .slice(0, 2)
                          .toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-sm font-semibold truncate">
                          #{selected} {device.alias || "Unnamed"}
                        </h2>
                        <span
                          className={cn(
                            "inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium",
                            device.ban
                              ? "bg-destructive/10 text-destructive"
                              : deviceStatus === "Active"
                                ? "bg-teal-500/10 text-teal-600 dark:text-[#009689]"
                                : deviceStatus === "Paused" ||
                                    deviceStatus === "Held"
                                  ? "bg-orange-500/10 text-orange-600 dark:text-orange-400"
                                  : "bg-muted text-muted-foreground"
                          )}
                        >
                          {deviceStatus}
                        </span>
                      </div>
                      <p className="text-[11px] text-muted-foreground font-mono truncate">
                        {device.last_ip || device.ip || "Browser"} ·{" "}
                        {device.mac || "Cookie"}
                      </p>
                    </div>
                  </div>
                  <span className="text-[11px] text-muted-foreground tabular-nums">
                    Seen {stamp(device.seen)}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-border text-xs">
                  <div className="p-3.5">
                    <p className="text-muted-foreground">Time</p>
                    <p className="text-base font-semibold tabular-nums mt-0.5">
                      {Math.ceil(device.remaining / 60000)}m
                    </p>
                  </div>
                  <div className="p-3.5">
                    <p className="text-muted-foreground">Credit / Pts</p>
                    <p className="text-base font-semibold tabular-nums mt-0.5">
                      ₱{((device.stored ?? 0) / 100).toFixed(2)} · {device.points ?? 0}
                    </p>
                  </div>
                  <div className="p-3.5">
                    <p className="text-muted-foreground">Profile</p>
                    <p className="text-base font-semibold capitalize mt-0.5">
                      {device.ap ? "AP" : device.kind || "guest"}
                    </p>
                  </div>
                  <div className="p-3.5">
                    <p className="text-muted-foreground">Speed</p>
                    <p className="text-base font-semibold tabular-nums mt-0.5">
                      {device.down ?? "—"} / {device.up ?? "—"}
                    </p>
                  </div>
                </div>
              </div>

            {device.ban && (
              <Alert variant="destructive">
                <AlertTriangle />
                <AlertTitle>Blocked: {device.ban}</AlertTitle>
              </Alert>
            )}

            <SectionCard title="Actions">
              <form
                key={device.revision}
                className="space-y-4"
                onSubmit={async (e) => {
                  e.preventDefault()
                  const values = new FormData(e.currentTarget)
                  const op = device.ban ? "unban" : operation
                  const reason = String(values.get("reason")).trim()
                  if (!reason) {
                    toast.error("Enter a reason for the audit history.")
                    return
                  }
                  const target = network.clients.find(
                    (c) => c.client === Number(mergeTarget)
                  )
                  const minutes =
                    Number(values.get("minutes")) *
                    (op === "subtract" ? -1 : 1)
                  const hours = Number(values.get("hours"))
                  const cap = Number(values.get("cap"))
                  const delta = Number(values.get("delta"))
                  if (
                    op === "points" &&
                    (!delta || delta + (device.points ?? 0) < 0)
                  ) {
                    toast.error(
                      "Use a nonzero amount leaving a nonnegative point balance."
                    )
                    return
                  }
                  const change =
                    op === "void"
                      ? { operation: op, event: voidEvent }
                      : op === "speed"
                        ? {
                            operation: op,
                            down: Number(values.get("down")),
                            up: Number(values.get("up")),
                          }
                        : op === "points"
                          ? {
                              operation: op,
                              delta,
                              expected: device.points ?? 0,
                            }
                          : op === "topup"
                            ? { operation: op, mode: topupMode }
                            : op === "membership"
                              ? { operation: op, kind: memberKind }
                              : op === "expiry"
                                ? { operation: op, hours }
                                : op === "allowance"
                                  ? { operation: op, cap }
                                  : op === "merge"
                                    ? {
                                        operation: op,
                                        target: target?.client,
                                        destination_revision: target?.revision,
                                      }
                                    : ["add", "subtract"].includes(op)
                                      ? { operation: "adjust", minutes }
                                      : { operation: op }

                  const desc =
                    op === "void"
                      ? `Void unused deposit for #${selected}? Removes credit permanently.`
                      : op === "merge"
                        ? `Move all paused time from #${selected} to #${target?.client}?`
                        : op === "points"
                          ? `Adjust points for #${selected} from ${device.points ?? 0} to ${(device.points ?? 0) + delta}?`
                          : op === "topup"
                            ? `Change future top-up expiry rule to ${topupMode}?`
                            : op === "membership"
                              ? `Set #${selected} profile to ${memberKind}?`
                              : op === "speed"
                                ? `Replace pass speeds for #${selected} until balance ends?`
                                : op === "expiry"
                                  ? hours
                                    ? `Set expiry to ${hours} hours from now?`
                                    : `Remove expiry from #${selected}?`
                                  : op === "allowance"
                                    ? `Set pause cap to ${cap || "global policy"}?`
                                    : op === "markap"
                                      ? `Mark #${selected} as an access point?`
                                      : op === "unmarkap"
                                        ? `Remove access point label from #${selected}?`
                                        : op === "forget"
                                          ? `Forget inactive alias & device link? Requires 24h idle and zero balance.`
                                          : op === "ban"
                                            ? `Block #${selected} and its last recorded MAC? Remaining time pauses.`
                                            : op === "unban"
                                              ? `Unblock #${selected}? Saved time remains paused.`
                                              : `Apply ${minutes > 0 ? "+" : ""}${minutes} minutes to #${selected}? (No sale recorded)`

                  const ok = await dialogs.confirm({
                    title: `Confirm change on Device #${selected}`,
                    description: desc,
                    confirmLabel: "Apply change",
                    destructive: ["ban", "void", "forget", "subtract"].includes(
                      op
                    ),
                  })
                  if (ok) {
                    void run(
                      {
                        action: "manage",
                        client: selected,
                        revision: device.revision,
                        reason,
                        change,
                      },
                      "Customer updated"
                    )
                  }
                }}
              >
                <div className="grid gap-3.5 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground">
                      Action
                    </Label>
                    <Select
                      disabled={busy}
                      value={device.ban ? "unban" : operation}
                      onValueChange={choose}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {device.ban ? (
                          <SelectItem value="unban">Unblock device</SelectItem>
                        ) : (
                          <>
                            {!!device.deposits?.length && (
                              <SelectItem value="void">
                                Void stored deposit
                              </SelectItem>
                            )}
                            <SelectItem value="add">Add time</SelectItem>
                            <SelectItem value="subtract">
                              Deduct time
                            </SelectItem>
                            <SelectItem
                              value="merge"
                              disabled={!device.paused || !device.remaining}
                            >
                              Merge paused sessions
                            </SelectItem>
                            <SelectItem value="ban">Block device</SelectItem>
                            <SelectItem value="points">
                              Adjust loyalty points
                            </SelectItem>
                            <SelectItem value="topup">
                              Top-up validity rule
                            </SelectItem>
                            {!device.ap && (
                              <SelectItem value="membership">
                                Change WiFi profile
                              </SelectItem>
                            )}
                            {device.remaining > 0 && (
                              <>
                                <SelectItem value="speed">
                                  Change pass speed
                                </SelectItem>
                                <SelectItem value="expiry">
                                  Change expiry
                                </SelectItem>
                                <SelectItem value="allowance">
                                  Change pause cap
                                </SelectItem>
                              </>
                            )}
                            {(!device.kind || device.kind === "guest") &&
                              device.mac &&
                              (device.ap ? (
                                <SelectItem value="unmarkap">
                                  Remove access point label
                                </SelectItem>
                              ) : (
                                <SelectItem value="markap">
                                  Mark as access point
                                </SelectItem>
                              ))}
                            {(!device.kind || device.kind === "guest") &&
                              !device.ap &&
                              !device.remaining && (
                                <SelectItem value="forget">
                                  Forget inactive device link
                                </SelectItem>
                              )}
                          </>
                        )}
                      </SelectContent>
                    </Select>
                  </div>

                  {!device.ban && operation === "points" && (
                    <div className="space-y-1.5">
                      <Label className="text-xs text-muted-foreground">
                        Points delta
                      </Label>
                      <Input
                        name="delta"
                        type="number"
                        required
                        min={-Math.min(100000, device.points ?? 0)}
                        max={100000}
                      />
                    </div>
                  )}

                  {!device.ban && operation === "topup" && (
                    <div className="space-y-1.5">
                      <Label className="text-xs text-muted-foreground">
                        When both passes expire
                      </Label>
                      <Select value={topupMode} onValueChange={setTopupMode}>
                        <SelectTrigger>
                          <SelectValue placeholder="Choose a rule…" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem
                            value="strict"
                            disabled={(device.topup ?? "strict") === "strict"}
                          >
                            Earlier deadline
                          </SelectItem>
                          <SelectItem
                            value="latest"
                            disabled={device.topup === "latest"}
                          >
                            Later deadline
                          </SelectItem>
                          <SelectItem
                            value="extend"
                            disabled={device.topup === "extend"}
                          >
                            Add validity to current deadline
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  )}

                  {!device.ban && operation === "membership" && (
                    <div className="space-y-1.5">
                      <Label className="text-xs text-muted-foreground">
                        WiFi profile
                      </Label>
                      <Select value={memberKind} onValueChange={setMemberKind}>
                        <SelectTrigger>
                          <SelectValue placeholder="Select a profile…" />
                        </SelectTrigger>
                        <SelectContent>
                          {["guest", "member", "subscriber"]
                            .filter((k) => k !== (device.kind || "guest"))
                            .map((k) => (
                              <SelectItem key={k} value={k}>
                                {k}
                              </SelectItem>
                            ))}
                        </SelectContent>
                      </Select>
                    </div>
                  )}

                  {!device.ban && operation === "void" && (
                    <div className="space-y-1.5">
                      <Label className="text-xs text-muted-foreground">
                        Unused deposit
                      </Label>
                      <Select value={voidEvent} onValueChange={setVoidEvent}>
                        <SelectTrigger>
                          <SelectValue placeholder="Select deposit…" />
                        </SelectTrigger>
                        <SelectContent>
                          {device.deposits?.map((d) => (
                            <SelectItem key={d.event} value={d.event}>
                              ₱{d.cents / 100} · #{d.station} · {stamp(d.at)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  )}

                  {!device.ban &&
                    operation === "speed" &&
                    (["down", "up"] as const).map((k) => (
                      <div key={k} className="space-y-1.5">
                        <Label className="text-xs text-muted-foreground">
                          {k === "down" ? "Download" : "Upload"} (kbit/s, 0
                          inherits)
                        </Label>
                        <Input
                          name={k}
                          type="number"
                          min="0"
                          max="100000"
                          defaultValue={
                            (k === "down" ? device.pass_down : device.pass_up) ??
                            0
                          }
                          required
                        />
                      </div>
                    ))}

                  {!device.ban && operation === "expiry" && (
                    <div className="space-y-1.5">
                      <Label className="text-xs text-muted-foreground">
                        Hours from now (0 removes)
                      </Label>
                      <Input
                        name="hours"
                        type="number"
                        min="0"
                        max="8760"
                        required
                      />
                    </div>
                  )}

                  {!device.ban && operation === "allowance" && (
                    <div className="space-y-1.5">
                      <Label className="text-xs text-muted-foreground">
                        Pause cap (0 inherits global)
                      </Label>
                      <Input
                        name="cap"
                        type="number"
                        min="0"
                        max="100"
                        required
                      />
                    </div>
                  )}

                  {!device.ban && ["add", "subtract"].includes(operation) && (
                    <div className="space-y-1.5">
                      <Label className="text-xs text-muted-foreground">
                        Minutes
                      </Label>
                      <Input
                        name="minutes"
                        type="number"
                        min="1"
                        max="43200"
                        step="1"
                        required
                      />
                    </div>
                  )}

                  {!device.ban && operation === "merge" && (
                    <div className="space-y-1.5">
                      <Label className="text-xs text-muted-foreground">
                        Paused destination
                      </Label>
                      <Select value={mergeTarget} onValueChange={setMergeTarget}>
                        <SelectTrigger>
                          <SelectValue placeholder="Select customer…" />
                        </SelectTrigger>
                        <SelectContent>
                          {network.clients
                            .filter(
                              (c) =>
                                c.client !== selected &&
                                c.paused &&
                                c.remaining &&
                                !c.ban
                            )
                            .map((c) => (
                              <SelectItem
                                key={c.client}
                                value={String(c.client)}
                              >
                                #{c.client} {c.alias} ·{" "}
                                {Math.ceil(c.remaining / 60000)} min
                              </SelectItem>
                            ))}
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">
                    Audit reason
                  </Label>
                  <Input
                    name="reason"
                    maxLength={120}
                    required
                    placeholder="Recorded in device history"
                  />
                </div>
                <Button size="sm" disabled={busy}>
                  {busy ? "Saving…" : "Review & apply change"}
                </Button>
              </form>

              {!device.ban && device.paused && device.remaining > 0 && (
                <>
                  <Separator />
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault()
                      const id = Number(moveTarget)
                      const target = network.clients.find(
                        (c) => c.client === id
                      )
                      if (!target) {
                        toast.error("Select a destination device")
                        return
                      }
                      const ok = await dialogs.confirm({
                        title: `Move paused time to #${id}?`,
                        description: `Transfers all remaining time from #${selected} to #${id}. The old browser loses access to that time.`,
                        confirmLabel: "Move time",
                      })
                      if (ok) {
                        void run(
                          {
                            action: "recover",
                            source: selected,
                            target: id,
                            revision: device.revision,
                            destination_revision: target.revision,
                          },
                          "Time moved. Resume on the new device."
                        )
                      }
                    }}
                    className="grid gap-3 sm:grid-cols-[1fr_auto] items-end"
                  >
                    <div className="space-y-1.5">
                      <Label className="text-xs text-muted-foreground">
                        Transfer paused time to empty browser
                      </Label>
                      <Select value={moveTarget} onValueChange={setMoveTarget}>
                        <SelectTrigger>
                          <SelectValue placeholder="Select destination…" />
                        </SelectTrigger>
                        <SelectContent>
                          {network.clients
                            .filter(
                              (c) =>
                                c.client !== selected && !c.remaining && !c.ban
                            )
                            .map((c) => (
                              <SelectItem
                                key={c.client}
                                value={String(c.client)}
                              >
                                #{c.client} {c.alias}
                              </SelectItem>
                            ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <Button size="sm" className="h-9" disabled={busy}>
                      Move paused time
                    </Button>
                  </form>
                </>
              )}
            </SectionCard>

            {grants && <GrantChart data={grants} />}

            <div className="space-y-3">
              <Button
                type="button"
                size="sm"
                variant="outline"
                aria-expanded={timeline}
                onClick={() => openTimeline(!timeline)}
              >
                {timeline ? "Hide session archive" : "Open session archive"}
              </Button>
              {timeline && (
                <Records
                  key={selected}
                  mode="Session"
                  device={selected}
                  query={report}
                />
              )}
            </div>

            {events && events.length > 0 && (
              <SectionCard
                title="Device audit history"
                description="Chronological operator and ledger actions on this device."
              >
                <div className="rounded-lg border overflow-hidden">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/35 hover:bg-muted/35">
                        <TableHead>Actor</TableHead>
                        <TableHead>When (PHT)</TableHead>
                        <TableHead>Detail</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {events.map((e, i) => (
                        <TableRow key={i}>
                          <TableCell className="font-medium">
                            {e.actor}
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground tabular-nums">
                            {stamp(e.at)}
                          </TableCell>
                          <TableCell className="whitespace-normal text-sm">
                            {e.detail}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </SectionCard>
            )}
          </div>
        )}
        </div>
      </div>
    )
  }

  /* SYSTEM TAB (supports granular `section` sub-views) */
  const showHealth = !section || section === "health"
  const showBackups = !section || section === "backups"
  const showUpdates = !section || section === "updates"

  const allCopies: [string, string][] =
    copy?.file && copy.sha
      ? [
          [copy.file, copy.sha],
          ...system.schedule.copies.filter(([f]) => f !== copy.file),
        ]
      : system.schedule.copies

  return (
    <div className="space-y-4">
      {showHealth && (
        <>
          <div className="grid gap-3 grid-cols-1 @lg/main:grid-cols-2 @4xl/main:grid-cols-4">
            {Object.entries({
              "Linux kernel": system.kernel || "Unavailable",
              "Gateway clock": stamp(system.clock ?? 0),
              Platform:
                [system.model, system.arch].filter(Boolean).join(" · ") ||
                "Unavailable",
              "Thermal zone 0":
                system.temperature == null
                  ? "Unavailable"
                  : system.temperature + " °C",
              Uptime: Math.floor(uptime / 60) + " min",
              "1 min load": system.load ?? "Unavailable",
              "Memory available":
                system.available && system.total
                  ? mb(system.available) + " / " + mb(system.total)
                  : "Unavailable",
              Database: (system.bytes / 1048576).toFixed(2) + " MiB",
            }).map(([k, v]) => (
              <StatCard key={k} label={k} value={<span className="text-base">{v}</span>} />
            ))}
          </div>

          <SectionCard
            title={`Network diagnostics · ${network.leases?.length ?? 0} leases`}
            description="Live hotspot interface flags and observed ARP/neighbor table."
          >
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4 text-xs">
              {[
                ["WAN", network.wan ? "Online" : "Unavailable"],
                ["DNS", network.dns ? "Ready" : "Unavailable"],
                ["Access rules", network.applied ? "Applied" : "Not confirmed"],
                ["Service", network.held ? "On hold" : "Running"],
              ].map(([k, v]) => (
                <div
                  key={k}
                  className="flex items-center justify-between rounded-lg border bg-muted/25 px-3 py-2"
                >
                  <span className="text-muted-foreground">{k}</span>
                  <Badge variant="outline">{v}</Badge>
                </div>
              ))}
            </div>

            {!network.neighbor_cache ? (
              <p className="text-xs text-muted-foreground">
                Neighbor cache unavailable in this environment.
              </p>
            ) : network.neighbors && network.neighbors.length > 0 ? (
              <div className="rounded-lg border overflow-hidden max-h-64 overflow-y-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/35 hover:bg-muted/35">
                      <TableHead>IP &amp; Hostname</TableHead>
                      <TableHead>MAC</TableHead>
                      <TableHead className="text-right">Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {network.neighbors.map((n) => (
                      <TableRow key={n.ip}>
                        <TableCell className="text-xs font-medium">
                          {n.ip} · {n.name || "Unnamed"}
                        </TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground">
                          {n.mac || "Not observed"}
                        </TableCell>
                        <TableCell className="text-right">
                          <Badge variant={n.bound ? "default" : "secondary"}>
                            {n.bound ? "Linked" : "Unlinked"}
                          </Badge>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            ) : null}
          </SectionCard>
        </>
      )}

      {showBackups && (
        <>
          <SectionCard
            title="Database integrity & snapshots"
            description="Run SQLite integrity verification or create a signed point-in-time snapshot."
            action={
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    run({ action: "check" }, "Database integrity check passed")
                  }
                >
                  <CheckCircle2 />
                  Check DB
                </Button>
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() =>
                    run({ action: "backup" }, "Verified snapshot created")
                  }
                >
                  <Database />
                  Create backup
                </Button>
              </div>
            }
          >
            {copy && (
              <Alert>
                <HardDrive />
                <AlertTitle>Snapshot created: backups/{copy.file}</AlertTitle>
                <AlertDescription className="w-full space-y-2 mt-1">
                  {copy.sha && (
                    <div className="flex items-center gap-2 text-xs">
                      <code className="font-mono break-all flex-1">
                        SHA-256: {copy.sha}
                      </code>
                      <CopyButton value={copy.sha} label="SHA-256 copied" />
                    </div>
                  )}
                  {copy.file && (
                    <Button size="xs" variant="outline" asChild>
                      <a
                        href={"/api/v2/backups/" + encodeURIComponent(copy.file)}
                        download={copy.file}
                      >
                        <Download />
                        Download verified database
                      </a>
                    </Button>
                  )}
                </AlertDescription>
              </Alert>
            )}

            <form
              className="grid sm:grid-cols-[1fr_1fr_auto] gap-3 items-end"
              onSubmit={(e) => {
                e.preventDefault()
                void run(
                  {
                    action: "schedule",
                    keep: Number(new FormData(e.currentTarget).get("keep")),
                    hours: Number(schedHours),
                  },
                  "Backup schedule saved"
                )
              }}
            >
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">
                  Automatic backups
                </Label>
                <Select value={schedHours} onValueChange={setSchedHours}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {[0, 1, 6, 12, 24].map((h) => (
                      <SelectItem key={h} value={String(h)}>
                        {h === 0
                          ? "Off"
                          : h === 1
                            ? "Hourly"
                            : h === 24
                              ? "Daily"
                              : `Every ${h} hours`}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">
                  Copies to retain (1–30)
                </Label>
                <Input
                  type="number"
                  name="keep"
                  min="1"
                  max="30"
                  defaultValue={system.schedule.keep ?? 7}
                  required
                />
              </div>
              <Button size="sm" className="h-9" disabled={busy}>
                Save schedule
              </Button>
            </form>

            {allCopies.length > 0 && (
              <div className="rounded-lg border overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/35 hover:bg-muted/35">
                      <TableHead>Snapshot file</TableHead>
                      <TableHead>SHA-256 Digest</TableHead>
                      <TableHead className="text-right">Download</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {allCopies.map(([file, sha]) => (
                      <TableRow key={file}>
                        <TableCell className="font-medium font-mono text-xs">
                          {file}
                        </TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate max-w-44">{sha}</span>
                            <CopyButton value={sha} label="SHA-256 copied" />
                          </div>
                        </TableCell>
                        <TableCell className="text-right">
                          <Button size="xs" variant="outline" asChild>
                            <a
                              href={"/api/v2/backups/" + encodeURIComponent(file)}
                              download={file}
                            >
                              <Download />
                              Download
                            </a>
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </SectionCard>

          {allCopies.length > 0 && (
            <SectionCard
              title="Restore portal design only"
              description="Extracts branding & studio design from a snapshot without touching balances, pricing, or network settings."
            >
              <form
                className="grid sm:grid-cols-[1fr_auto] gap-3 items-end"
                onSubmit={async (e) => {
                  e.preventDefault()
                  const file = designFile || allCopies[0]?.[0] || ""
                  const sha = allCopies.find((c) => c[0] === file)?.[1]
                  if (!sha) return
                  const ok = await dialogs.confirm({
                    title: "Restore portal design from snapshot?",
                    description:
                      "A rollback snapshot will be created first. Balances, rates, reader, and network configs remain untouched.",
                    confirmLabel: "Restore design",
                  })
                  if (ok) {
                    void run(
                      { action: "design", file, sha, version: policy.version },
                      "Portal design restored"
                    )
                  }
                }}
              >
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">
                    Snapshot source
                  </Label>
                  <Select
                    value={designFile || allCopies[0]?.[0] || ""}
                    onValueChange={setDesignFile}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {allCopies.map(([file]) => (
                        <SelectItem key={file} value={file}>
                          {file}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <Button size="sm" className="h-9" variant="outline" disabled={busy}>
                  Restore design
                </Button>
              </form>
            </SectionCard>
          )}

          <BackupVault restore={network.lab} copies={allCopies} />
        </>
      )}

      {showUpdates && (
        <>
          {system.updates && (
            <SectionCard
              title={system.updates.github ? "GitHub updates" : "Update center · Offline packages"}
              description={
                system.updates.slots
                  ? `Active build: ${system.updates.slots[1] || "Base"} · Sequence floor: ${system.updates.slots[0]}`
                  : "Slot metadata unavailable"
              }
            >
              {system.updates.github && (
                <div className="space-y-3 mb-4">
                  <p className="text-sm text-muted-foreground">evorajhonj/VerizonX · {system.updates.ab ? "Full firmware · kernel, drivers and gateway" : "Gateway, admin and portal"}</p>
                  <Button disabled={busy || system.updates.pending.length > 0} onClick={async () => {
                    if (!await dialogs.confirm({title:"Check GitHub and stage the latest signed release?",description:"The new version starts at your next restart. A failed startup automatically returns to the previous version."})) return
                    lock(true)
                    const controller = new AbortController()
                    const deadline = window.setTimeout(() => controller.abort(), 200_000)
                    try {
                      const response=await fetch("/api/v2/github-update",{signal:controller.signal,method:"POST",headers:{"x-vx2":"local","x-confirm":"GITHUB"}})
                      if (!response.ok) throw new Error(response.status===503?"Cannot reach GitHub. Check WAN, DNS and clock.":"Update rejected. Check signature, free space and sign-in.")
                      const result=await response.json()
                      if(result.status==="staged") toast.success("Signed build "+result.sequence+" staged. Restart during a maintenance window.")
                      else toast.info(result.status==="missing"?"No Eee PC package on the latest release.":"No newer signed build available.")
                    } catch(error) {
                      toast.error(controller.signal.aborted
                        ? "Update check timed out. Refresh Updates to check for a staged package before retrying."
                        : (error as Error).message)
                    } finally {
                      window.clearTimeout(deadline)
                      lock(false)
                    }
                  }}>Check and stage update</Button>
                  {system.updates.ab && (
                    <div className="space-y-2 border-t pt-3">
                      <label htmlFor="vx-firmware" className="text-sm font-medium">Offline firmware upload</label>
                      <input id="vx-firmware" type="file" accept=".vxb" className="block w-full text-sm file:mr-3 file:rounded-md file:bg-secondary file:px-3 file:py-2 file:text-secondary-foreground"
                        disabled={busy || system.updates.pending.length > 0}
                        onChange={async (event) => {
                          const file = event.currentTarget.files?.[0]
                          event.currentTarget.value = ""
                          if (!file) return
                          if (!file.name.toLowerCase().endsWith(".vxb") || file.size < 128 || file.size > 33554432) {
                            toast.error("Choose a signed .vxb firmware file up to 32 MiB.")
                            return
                          }
                          if (!await dialogs.confirm({ title: "Stage offline firmware?", description: file.name + " · The signed update will start on the next restart." })) return
                          lock(true)
                          try {
                            const response = await fetch("/api/v2/github-update", {
                              method: "POST", body: file,
                              headers: { "x-vx2": "local", "x-confirm": "OFFLINE", "Content-Type": "application/octet-stream" }
                            })
                            if (!response.ok) throw new Error("Upload rejected. Check the package, storage and admin session.")
                            const result = await response.json()
                            if (result.status === "staged") toast.success("Build " + result.sequence + " staged. Restart to apply.")
                            else toast.info("Already on this build or newer.")
                          } catch (error) {
                            toast.error((error as Error).message)
                          } finally { lock(false) }
                        }} />
                      <p className="text-xs text-muted-foreground">Signed Eee PC .vxb only · 32 MiB max · No internet required</p>
                    </div>
                  )}
                </div>
              )}
              {!system.updates.pending.length ? (
                <p className="text-sm text-muted-foreground">
                  No update staged.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {system.updates.pending.map(({ file, header: h }) => (
                    <div
                      className="rounded-lg border bg-muted/25 p-3.5 text-sm space-y-1"
                      key={file}
                    >
                      <strong className="font-mono text-xs">{file}</strong>
                      {h ? (
                        <>
                          <p className="text-xs text-muted-foreground">
                            Signed header · {h.target} #{h.sequence} · {h.arch}{" "}
                            · {(h.size / 1048576).toFixed(2)} MiB
                          </p>
                          <code className="block break-all font-mono text-[11px] text-muted-foreground">
                            {h.sha256}
                          </code>
                        </>
                      ) : (
                        <p className="text-xs text-destructive" role="alert">
                          {file === "pending.vxb" ? "Full firmware staged · restart to begin trial" : "Invalid package metadata"}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {!!system.updates.history?.length && (
                <Accordion type="single" collapsible className="border-t pt-1">
                  <AccordionItem value="hist" className="border-b-0">
                    <AccordionTrigger className="py-2 text-xs text-muted-foreground hover:no-underline">
                      Upgrade history ({system.updates.history.length})
                    </AccordionTrigger>
                    <AccordionContent>
                      <div className="divide-y rounded-lg border max-h-60 overflow-y-auto text-xs">
                        {system.updates.history.map((r, i) => (
                          <div
                            key={i}
                            className="flex flex-wrap justify-between gap-2 px-3 py-2"
                          >
                            <span className="font-medium">
                              {r.target} #{r.sequence} · {r.event}
                            </span>
                            <span className="text-muted-foreground tabular-nums">
                              {new Date(r.at * 1000).toLocaleString()} ·{" "}
                              {(r.bytes / 1048576).toFixed(2)} MiB
                            </span>
                          </div>
                        ))}
                      </div>
                    </AccordionContent>
                  </AccordionItem>
                </Accordion>
              )}
            </SectionCard>
          )}

          {network.lab && !system.updates?.github && (
            <SectionCard
              title="Stage offline packages & restores"
              description="Upload signed firmware (.vxf), application updates (.vxu), or SQLite restores (max 64 MiB)."
            >
              <div className="grid gap-4">
                {["restore", "ota", ...(system.firmware ? ["firmware"] : [])].map(
                  (kind) => (
                    <form
                      key={kind}
                      className="rounded-lg border bg-muted/20 p-4 space-y-3"
                      onSubmit={async (e) => {
                        e.preventDefault()
                        const data = new FormData(e.currentTarget)
                        const file = data.get("payload")
                        if (
                          !(file instanceof File) ||
                          file.size === 0 ||
                          file.size > 67108864
                        ) {
                          toast.error("Choose a file up to 64 MiB.")
                          return
                        }
                        const ok = await dialogs.confirm({
                          title: `Stage ${file.name}?`,
                          description:
                            "Existing staged files of this type will be replaced.",
                          confirmLabel: "Upload & stage",
                          destructive: kind === "restore",
                        })
                        if (!ok) return
                        lock(true)
                        try {
                          const result = await fetch(
                            "/api/v2/uploads/" + kind,
                            {
                              method: "POST",
                              headers: {
                                "x-vx2": "local",
                                "x-confirm":
                                  kind !== "restore"
                                    ? "INSTALL"
                                    : String(data.get("sha")).toLowerCase(),
                              },
                              body: file,
                            }
                          )
                          if (result.ok) {
                            toast.success(
                              kind === "firmware"
                                ? "Signed disk staged. Run the VM controller after shutdown."
                                : kind === "ota"
                                  ? "Verified. Trial starts at next boot."
                                  : "Snapshot staged. Apply in offline recovery mode."
                            )
                          } else {
                            toast.error(
                              "Rejected. Check file, checksum, device, and version."
                            )
                          }
                        } catch {
                          toast.error("Upload interrupted.")
                        } finally {
                          lock(false)
                        }
                      }}
                    >
                      <div className="grid sm:grid-cols-2 gap-3">
                        <div className="space-y-1.5">
                          <Label className="text-xs font-medium">
                            {kind === "firmware"
                              ? "Full VM firmware (.vxf)"
                              : kind === "ota"
                                ? "Signed application update (.vxu)"
                                : "Restore database (.sqlite3)"}
                          </Label>
                          <Input
                            name="payload"
                            required
                            type="file"
                            accept={
                              kind === "firmware"
                                ? ".vxf"
                                : kind === "ota"
                                  ? ".vxu"
                                  : ".sqlite3"
                            }
                          />
                        </div>
                        {kind === "restore" && (
                          <div className="space-y-1.5">
                            <Label className="text-xs text-muted-foreground">
                              Expected SHA-256
                            </Label>
                            <Input
                              required
                              name="sha"
                              pattern="[a-fA-F0-9]{64}"
                            />
                          </div>
                        )}
                      </div>
                      <Button size="sm" variant="outline" disabled={busy}>
                        <Upload />
                        {kind === "restore"
                          ? "Validate & stage restore"
                          : "Verify & stage update"}
                      </Button>
                    </form>
                  )
                )}
              </div>
            </SectionCard>
          )}

          {network.lab && (
            <SectionCard
              title="Hotspot LAN & DHCP settings"
              description="Configure WAN static IP, subnet prefix, pool bounds, and management access (applies on next boot)."
            >
              <form
                className="space-y-4"
                onSubmit={async (e) => {
                  e.preventDefault()
                  const data = new FormData(e.currentTarget)
                  if (Number(data.get("first")) + Number(data.get("size")) > 255) {
                    toast.error(
                      "Pool ends past .254. Reduce its size or starting address."
                    )
                    return
                  }
                  const subnet = String(data.get("subnet")).trim()
                  const manager = direct
                    ? String(data.get("manager")).trim()
                    : "vlan"
                  const ok = await dialogs.confirm({
                    title: `Save ${subnet}.0/24 for next boot?`,
                    description: `Management access mode: ${manager}.`,
                    confirmLabel: "Save DHCP settings",
                  })
                  if (!ok) return
                  const ip = String(data.get("wanIP")).trim()
                  const gateway = String(data.get("wanGateway")).trim()
                  const edge = {
                    sessions: Number(data.get("sessions")),
                    portal: Number(data.get("portal")),
                    ceiling: Number(data.get("ceiling")),
                    uplink: ip || gateway ? [ip, gateway] : null,
                  }
                  void run(
                    {
                      action: "dhcp",
                      subnet,
                      manager,
                      edge,
                      size: Number(data.get("size")),
                      first: Number(data.get("first")),
                      minutes: Number(data.get("minutes")),
                    },
                    "DHCP settings saved for next boot"
                  )
                }}
              >
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground">
                      WAN IPv4 (/24)
                    </Label>
                    <Input
                      name="wanIP"
                      placeholder="DHCP when blank"
                      defaultValue={system.edge?.uplink?.[0] ?? ""}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground">
                      WAN gateway
                    </Label>
                    <Input
                      name="wanGateway"
                      placeholder="Automatic"
                      defaultValue={system.edge?.uplink?.[1] ?? ""}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground">
                      Portal last octet
                    </Label>
                    <Input
                      required
                      type="number"
                      min={1}
                      max={254}
                      name="portal"
                      defaultValue={system.edge?.portal ?? 1}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground">
                      Active sessions cap (0 = pool)
                    </Label>
                    <Input
                      required
                      type="number"
                      min={0}
                      max={128}
                      name="sessions"
                      defaultValue={system.edge?.sessions ?? 0}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground">
                      Lease limit (0 = pool)
                    </Label>
                    <Input
                      required
                      type="number"
                      min={0}
                      max={128}
                      name="ceiling"
                      defaultValue={system.edge?.ceiling ?? 0}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground">
                      LAN prefix (/24)
                    </Label>
                    <Input
                      name="subnet"
                      required
                      placeholder="10.44.0"
                      defaultValue={system.dhcp[3]}
                      maxLength={11}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground">
                      Admin access
                    </Label>
                    <Select
                      value={direct ? "direct" : "vlan"}
                      onValueChange={(v) => access(v === "direct")}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="vlan">VLAN 15</SelectItem>
                        <SelectItem value="direct">
                          Direct · approved device
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  {direct && (
                    <div className="space-y-1.5 sm:col-span-2">
                      <Label className="text-xs text-muted-foreground">
                        Owner Ethernet MAC
                      </Label>
                      <Input
                        required
                        name="manager"
                        defaultValue={
                          system.dhcp[4] === "vlan" ? "" : system.dhcp[4]
                        }
                        pattern="([A-Fa-f0-9]{2}:){5}[A-Fa-f0-9]{2}"
                        placeholder="02:00:00:00:00:02"
                      />
                    </div>
                  )}
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground">
                      Pool start octet
                    </Label>
                    <Input
                      name="first"
                      type="number"
                      defaultValue={system.dhcp[0]}
                      min={2}
                      max={253}
                      required
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground">
                      Lease time (min)
                    </Label>
                    <Input
                      name="minutes"
                      type="number"
                      defaultValue={system.dhcp[1]}
                      min={2}
                      max={1440}
                      required
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground">
                      Pool size (2–128)
                    </Label>
                    <Input
                      name="size"
                      type="number"
                      defaultValue={system.dhcp[2]}
                      min={2}
                      max={128}
                      required
                    />
                  </div>
                </div>
                <p className="text-xs text-muted-foreground">
                  Admin: https://10.15.0.1:8788/admin/ from 10.15.0.2/30
                  {direct ? " on the approved device." : " on VLAN 15."}
                </p>
                <Button size="sm" disabled={busy}>
                  Save network settings
                </Button>
              </form>
            </SectionCard>
          )}
        </>
      )}
    </div>
  )
}
