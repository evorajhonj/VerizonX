import { useQuery } from "@tanstack/react-query"
import { useEffect, useMemo, useState, type FormEvent } from "react"
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts"
import { toast } from "sonner"
import {
  ArrowUpDown,
  Award,
  Check,
  Coins,
  Download,
  ExternalLink,
  Gift,
  MoreHorizontal,
  Pause,
  PauseCircle,
  Pencil,
  Play,
  Receipt,
  RefreshCw,
  RotateCcw,
  ScrollText,
  Search,
  ShieldBan,
  SlidersHorizontal,
  Sparkles,
  Tag,
  Ticket,
  Trash2,
  TrendingUp,
  UserCheck,
  Users,
  X,
  XCircle,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Card,
  CardAction,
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useDialogs } from "@/components/confirm-dialog"
import { ConnectedKpiBar } from "@/components/kpi-bar"
import {
  EmptyState,
  SectionCard,
  ToggleRow,
} from "@/components/saas-primitives"
import { UserQuickDrawer } from "@/components/user-drawer"
import { download, type Business } from "./Desk"
import type { NetworkState } from "./NetworkPanel"

type Day = {
  locale?: import("./Setup").Locale
  expense: number
  commission: number
  at: number
  sales: number
  cents: number
  seconds: number
  uses: number
  serial: number
}
export type Shop = {
  plans?: { id: number; name: string; minutes: string }[]
  business: Business
  history: {
    station?: number
    kind: string
    client: number
    at: number
    points: number
    minutes: number
  }[]
  rewards: {
    cost: number
    minutes: number
    wheel: number
    threshold: number
    small: number
    big: number
    odds: number
    version: number
  }
  rates: {
    pesos?: number
    enabled?: boolean
    note?: string
    down?: number
    up?: number
    mb: number
    cap: number
    points: number
    validity: number
    penalty: number
    starts: number
    scheduled: number
    pulses: number
    minutes: number
    bonus: number
    until: number
    version: number
  }[]
  vouchers: {
    users?: number
    claimed?: number
    pesos?: number
    batch: string
    down?: number
    up?: number
    mb: number
    points: number
    issued: number
    used: number | null
    client: number | null
    id: number
    minutes: number
    expires: number
    state: string
  }[]
  daily: Day[]
  audit: {
    id: number
    at: number
    actor: string
    detail: string
    client: number | null
  }[]
}
type Code = { id: number; code: string }

const date = (at: number, time = true) =>
  new Date(at).toLocaleString("en-PH", {
    timeZone: "Asia/Manila",
    month: "short",
    day: "numeric",
    ...(time ? { hour: "2-digit", minute: "2-digit" } : {}),
  })

const salesChartConfig = {
  gross: { label: "Gross", color: "var(--chart-1)" },
  serial: { label: "Serial", color: "var(--chart-2)" },
} satisfies ChartConfig

function NumField({
  name,
  label,
  value,
  max = 10080,
  min = 1,
}: {
  name: string
  label: string
  value: number
  max?: number
  min?: number
}) {
  return (
    <div className="space-y-1.5 min-w-0">
      <Label className="text-xs text-muted-foreground">{label}</Label>
      <Input
        type="number"
        required
        name={name}
        min={min}
        max={max}
        defaultValue={value}
      />
    </div>
  )
}

export function Sales({ days }: { days: Day[] }) {
  const prefs = days[0]?.locale
  const zone = prefs?.zone ?? "Asia/Manila"
  const local = zone === "UTC" ? "UTC" : "Manila"
  const lang = prefs?.language === "fil" ? "fil-PH" : "en-PH"
  const fmtMoney = (c: number) =>
    (prefs?.currency === "PHP-code" ? "PHP " : "₱") +
    (c / 100).toLocaleString(lang)
  const sum = (k: Exclude<keyof Day, "locale">) =>
    days.reduce((s, d) => s + d[k], 0)
  const gross = sum("cents")
  const expense = sum("expense")
  const commission = sum("commission")
  const net = gross - expense - commission

  const chartData = days
    .slice()
    .reverse()
    .map((d) => ({
      day: new Date(d.at).toLocaleDateString(lang, {
        timeZone: zone,
        month: "short",
        day: "numeric",
      }),
      gross: Number((d.cents / 100).toFixed(2)),
      serial: Number((d.serial / 100).toFixed(2)),
    }))

  return (
    <div className="space-y-4">
      <ConnectedKpiBar
        items={[
          {
            id: "gross",
            label: "7-Day Gross",
            icon: TrendingUp,
            value: fmtMoney(gross),
            delta: `Serial ${fmtMoney(sum("serial"))}`,
            deltaTone: "positive",
          },
          {
            id: "net",
            label: "Net",
            icon: Coins,
            value: fmtMoney(net),
            delta: `Exp ${fmtMoney(expense)} · Share ${fmtMoney(commission)}`,
            deltaTone: "neutral",
          },
          {
            id: "receipts",
            label: "Receipts",
            icon: Receipt,
            value: sum("sales"),
            delta: `${sum("seconds") / 60} min`,
            deltaTone: "positive",
          },
          {
            id: "vouchers",
            label: "Vouchers",
            icon: Ticket,
            value: sum("uses"),
            delta: local,
            deltaTone: "neutral",
          },
        ]}
      />

      <Card className="gap-0 py-0 overflow-hidden">
        <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
          <h3 className="text-sm font-semibold">Daily Revenue</h3>
          <Button
            size="xs"
            variant="outline"
            onClick={() => {
              download("revenue.csv", [
                [
                  local + " day",
                  "gross_cents",
                  "expenses_cents",
                  "shares_cents",
                  "net_cents",
                ],
                ...days.map((d) => [
                  new Date(d.at + (zone === "UTC" ? 0 : 28800000))
                    .toISOString()
                    .slice(0, 10),
                  d.cents,
                  d.expense,
                  d.commission,
                  d.cents - d.expense - d.commission,
                ]),
              ])
              toast.success("Exported revenue.csv")
            }}
          >
            <Download />
            CSV
          </Button>
        </div>
        <CardContent className="p-4 space-y-4">
          <ChartContainer
            config={salesChartConfig}
            className="h-56 w-full aspect-auto"
          >
            <BarChart
              data={chartData}
              margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
            >
              <CartesianGrid vertical={false} strokeDasharray="3 3" />
              <XAxis dataKey="day" tickLine={false} axisLine={false} />
              <YAxis
                tickLine={false}
                axisLine={false}
                width={52}
                tickFormatter={(v) => `₱${v}`}
              />
              <ChartTooltip
                content={
                  <ChartTooltipContent
                    formatter={(val) => `₱${Number(val).toFixed(2)}`}
                  />
                }
              />
              <Bar
                dataKey="gross"
                fill="var(--color-gross)"
                radius={[4, 4, 0, 0]}
              />
              <Bar
                dataKey="serial"
                fill="var(--color-serial)"
                radius={[4, 4, 0, 0]}
              />
            </BarChart>
          </ChartContainer>

          <div className="rounded-lg border overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/35 hover:bg-muted/35">
                  <TableHead>Day</TableHead>
                  <TableHead className="text-right">Sales</TableHead>
                  <TableHead className="text-right">Vouchers</TableHead>
                  <TableHead className="text-right">Serial</TableHead>
                  <TableHead className="text-right">Gross</TableHead>
                  <TableHead className="text-right">Net</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {days.map((d) => (
                  <TableRow key={d.at}>
                    <TableCell className="font-medium">
                      {new Date(d.at).toLocaleDateString(lang, {
                        timeZone: zone,
                        month: "short",
                        day: "numeric",
                      })}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {d.sales}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {d.uses}
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-muted-foreground">
                      {fmtMoney(d.serial)}
                    </TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">
                      {fmtMoney(d.cents)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-muted-foreground">
                      {fmtMoney(d.cents - d.expense - d.commission)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

function DenominationRow({
  r,
  busy,
  onSave,
}: {
  r: Shop["rates"][number]
  busy: boolean
  onSave: (body: object) => void
}) {
  const [enabled, setEnabled] = useState(r.enabled !== false)
  return (
    <form
      className="rounded-lg border p-4 space-y-3 bg-card"
      onSubmit={(e) => {
        e.preventDefault()
        const fd = new FormData(e.currentTarget)
        onSave({
          action: "face",
          channel: r.pulses,
          version: r.version,
          pesos: Number(fd.get("pesos")),
          enabled,
          note: fd.get("note"),
        })
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Badge variant="outline" className="font-mono">
            Channel {r.pulses}
          </Badge>
          <span className="font-semibold text-sm">
            ₱{r.pesos ?? r.pulses} coin
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Label className="text-xs text-muted-foreground">Accepted</Label>
          <Switch checked={enabled} onCheckedChange={setEnabled} />
        </div>
      </div>
      <div className="grid sm:grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label className="text-xs text-muted-foreground">
            Face value (pesos)
          </Label>
          <Input
            type="number"
            min={1}
            max={1000}
            required
            name="pesos"
            defaultValue={r.pesos ?? r.pulses}
          />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs text-muted-foreground">Portal note</Label>
          <Input name="note" maxLength={80} defaultValue={r.note ?? ""} />
        </div>
      </div>
      <Button size="sm" disabled={busy}>
        {r.enabled === false ? "Add tier" : "Update denomination"}
      </Button>
    </form>
  )
}

type Props = {
  directory: (
    v: object
  ) => Promise<{ clients: NetworkState["clients"]; more: boolean }>
  gift: (body: object) => Promise<void>
  retire: (batch: string) => Promise<void>
  onInspectDevice?: (id: number) => void
  onManage?: (body: object, success: string) => Promise<void>
  onSaveLimits?: (body: object) => Promise<void>
  tab: string
  shop: Shop
  network: NetworkState
  write: (body: object) => Promise<{ codes?: Code[] }>
}

export function Operations({
  directory,
  tab,
  shop,
  network,
  write,
  retire,
  gift,
  onInspectDevice,
  onManage,
  onSaveLimits,
}: Props) {
  const dialogs = useDialogs()
  const [presence, setPresence] = useState("any")
  const [group, filterGroup] = useState("all")
  const [query, setQuery] = useState("")
  const [archive, browse] = useState(false)
  const [page, move] = useState(0)
  const [wheelEnabled, setWheelEnabled] = useState(shop.rewards.wheel === 1)
  const [selectedTier, setSelectedTier] = useState<number>(
    () => shop.rates[0]?.pulses ?? 1
  )
  const [sortBy, setSortBy] = useState<"client" | "remaining" | "status">(
    "client"
  )
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc")
  const [selectedIds, setSelectedIds] = useState<number[]>([])
  const [drawerClientId, setDrawerClientId] = useState<number | null>(null)

  useEffect(() => {
    setWheelEnabled(shop.rewards.wheel === 1)
  }, [shop.rewards.version, shop.rewards.wheel])

  const records = useQuery({
    queryKey: ["directory", query, group, presence, page],
    queryFn: () => directory({ search: query, group, presence, page }),
    enabled: tab === "Customers" && archive,
    staleTime: 0,
    retry: false,
    gcTime: 0,
  })
  const versions = shop.rates.map((r) => r.version)
  const [busy, setBusy] = useState(false)

  async function send(body: object, customSuccess?: string) {
    if (busy) return
    setBusy(true)
    try {
      const result = await write(body)
      if (archive) void records.refetch()
      toast.success(
        customSuccess ?? (result.codes ? "Vouchers created" : "Changes saved")
      )
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const match = (value: string) =>
    value.toLowerCase().includes(query.trim().toLowerCase())
  const eligible =
    network.recipients ??
    network.clients
      .filter(
        (c) =>
          !c.ban &&
          c.ip &&
          network.leases?.includes(c.ip) &&
          !c.paused &&
          c.remaining > 0
      )
      .map((c) => [c.client, c.revision])
  const connected = (c: NetworkState["clients"][number]) =>
    !!c.ip && network.leases.includes(c.ip)
  const rawPeople = archive
    ? records.data?.clients || []
    : network.clients
        .filter(
          (c) =>
            presence === "any" ||
            (presence === "paused"
              ? c.paused && c.remaining > 0
              : presence === "online"
                ? connected(c)
                : !connected(c))
        )
        .filter(
          (c) =>
            group === "all" ||
            (group === "ap" ? c.ap : !c.ap && (c.kind || "guest") === group)
        )
        .filter((c) =>
          match(
            [
              c.client,
              c.alias,
              c.hostname,
              c.ip,
              c.mac,
              c.last_ip,
              c.ap ? "access point" : "",
            ].join(" ")
          )
        )

  const people = useMemo(() => {
    const statusWeight = (c: NetworkState["clients"][number]) =>
      c.ban
        ? 4
        : !c.remaining
          ? 3
          : c.paused
            ? 1
            : network.held
              ? 2
              : 0
    const dir = sortDir === "asc" ? 1 : -1
    return [...rawPeople].sort((a, b) => {
      if (sortBy === "remaining") {
        const diff = a.remaining - b.remaining
        return diff !== 0 ? diff * dir : (a.client - b.client) * dir
      }
      if (sortBy === "status") {
        const diff = statusWeight(a) - statusWeight(b)
        return diff !== 0 ? diff * dir : (a.client - b.client) * dir
      }
      return (a.client - b.client) * dir
    })
  }, [rawPeople, sortBy, sortDir, network.held])

  function toggleSort(col: "client" | "remaining" | "status") {
    if (sortBy === col) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"))
    } else {
      setSortBy(col)
      setSortDir(col === "remaining" ? "desc" : "asc")
    }
  }

  function exportUsersCsv(rows: NetworkState["clients"]) {
    const clean = (v: unknown) => {
      const s = String(v ?? "")
      return `"${s.replaceAll('"', '""')}"`
    }
    download("users.csv", [
      [
        "client_id",
        "alias",
        "type",
        "ip",
        "mac",
        "remaining_min",
        "down_kbps",
        "up_kbps",
        "status",
      ],
      ...rows.map((c) => [
        c.client,
        clean(c.alias || "Unnamed"),
        c.ap ? "ap" : c.kind || "guest",
        clean(c.ip || c.last_ip || ""),
        clean(c.mac || ""),
        c.remaining ? Math.ceil(c.remaining / 60000) : 0,
        c.down ?? "",
        c.up ?? "",
        c.ban
          ? "Blocked"
          : !c.remaining
            ? "Idle"
            : c.paused
              ? "Paused"
              : network.held
                ? "Held"
                : "Active",
      ]),
    ])
    toast.success(`Exported ${rows.length} user${rows.length === 1 ? "" : "s"}`)
  }

  async function runSessionOp(
    c: NetworkState["clients"][number],
    op: "rename" | "pause" | "resume" | "end",
    alias?: string
  ) {
    await send(
      {
        action: "session",
        client: c.client,
        revision: c.revision,
        op,
        alias,
      },
      op === "rename"
        ? "Customer renamed"
        : op === "end"
          ? `Ended session #${c.client}`
          : op === "pause"
            ? `Paused #${c.client}`
            : `Resumed #${c.client}`
    )
  }

  async function runBulkOp(
    rows: NetworkState["clients"],
    op: "pause" | "resume" | "end"
  ) {
    const targets = rows.filter((c) => {
      if (c.ban || c.remaining <= 0) return false
      if (op === "pause") return !c.paused
      if (op === "resume") return c.paused && !network.held
      return true
    })
    if (!targets.length) {
      toast.info(`No selected sessions eligible to ${op}`)
      return
    }
    if (op === "end") {
      const ok = await dialogs.confirm({
        title: `End ${targets.length} selected session${targets.length === 1 ? "" : "s"}?`,
        description: "Remaining session time will be removed immediately.",
        confirmLabel: "End sessions",
        destructive: true,
      })
      if (!ok) return
    }
    setBusy(true)
    let okCount = 0
    let failCount = 0
    try {
      for (const c of targets) {
        try {
          await write({
            action: "session",
            client: c.client,
            revision: c.revision,
            op,
          })
          okCount++
        } catch {
          failCount++
        }
      }
      if (archive) void records.refetch()
      setSelectedIds([])
      if (okCount > 0) {
        toast.success(
          `${op === "pause" ? "Paused" : op === "resume" ? "Resumed" : "Ended"} ${okCount} session${okCount === 1 ? "" : "s"}${failCount ? ` (${failCount} failed)` : ""}`
        )
      } else if (failCount > 0) {
        toast.error(`Failed to ${op} selected sessions`)
      }
    } finally {
      setBusy(false)
    }
  }

  if (tab === "Sales") {
    return <Sales days={shop.daily} />
  }

  if (tab === "Rates") {
    return (
      <Tabs defaultValue="tiers" className="space-y-4">
        <TabsList className="flex-wrap h-auto">
          <TabsTrigger value="tiers">Tiers</TabsTrigger>
          <TabsTrigger value="rewards">Rewards</TabsTrigger>
          <TabsTrigger value="presets">Presets</TabsTrigger>
        </TabsList>

        <TabsContent value="tiers" className="space-y-4">
          {(() => {
            const activeRate =
              shop.rates.find((r) => r.pulses === selectedTier) ?? shop.rates[0]
            if (!activeRate) return null
            const activePromoStatus = !activeRate.scheduled
              ? null
              : activeRate.until <= Date.now()
                ? "Ended"
                : activeRate.starts > Date.now()
                  ? "Scheduled"
                  : "Active promo"
            return (
              <>
                <div className="grid gap-4 grid-cols-1 @2xl/main:grid-cols-3">
                  {shop.rates.map((r) => {
                    const isSelected = r.pulses === activeRate.pulses
                    const promoStatus = !r.scheduled
                      ? null
                      : r.until <= Date.now()
                        ? "Ended"
                        : r.starts > Date.now()
                          ? "Scheduled"
                          : "Active promo"
                    return (
                      <button
                        key={r.pulses}
                        type="button"
                        onClick={() => setSelectedTier(r.pulses)}
                        className={cn(
                          "group text-left rounded-xl border bg-card p-5 shadow-xs transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          isSelected
                            ? "border-primary ring-2 ring-primary/20"
                            : "hover:border-foreground/30 hover:bg-muted/20"
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <Badge
                            variant={isSelected ? "default" : "outline"}
                            className="font-mono text-[11px]"
                          >
                            Channel {r.pulses}
                          </Badge>
                          <div className="flex items-center gap-1.5">
                            {r.enabled === false && (
                              <Badge variant="secondary" className="text-[10px]">
                                Disabled
                              </Badge>
                            )}
                            {promoStatus && (
                              <Badge
                                variant={
                                  promoStatus === "Active promo"
                                    ? "default"
                                    : "outline"
                                }
                                className="text-[10px]"
                              >
                                {promoStatus}
                              </Badge>
                            )}
                          </div>
                        </div>

                        <div className="mt-4 flex items-baseline justify-between gap-2">
                          <span className="text-3xl font-bold tracking-tight tabular-nums">
                            ₱{r.pesos ?? r.pulses}
                          </span>
                          <div className="text-right">
                            <span className="text-sm font-semibold tabular-nums">
                              {r.minutes + r.bonus} min
                            </span>
                            {r.bonus > 0 && (
                              <span className="block text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
                                +{r.bonus}m promo
                              </span>
                            )}
                          </div>
                        </div>

                        <dl className="mt-4 space-y-1.5 border-t pt-3 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <dt className="text-muted-foreground">Data cap</dt>
                            <dd className="font-medium tabular-nums">
                              {r.mb ? `${r.mb} MB` : "Unlimited"}
                            </dd>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <dt className="text-muted-foreground">Speed</dt>
                            <dd className="font-medium tabular-nums">
                              {r.down || r.up
                                ? `↓ ${r.down || "auto"} / ↑ ${r.up || "auto"}`
                                : "Default"}
                            </dd>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <dt className="text-muted-foreground">
                              Points &amp; validity
                            </dt>
                            <dd className="font-medium tabular-nums">
                              {r.points} pts ·{" "}
                              {r.validity ? `${r.validity}h` : "No expiry"}
                            </dd>
                          </div>
                        </dl>

                        <div className="mt-4 flex items-center justify-between text-xs pt-2.5 border-t">
                          <span
                            className={cn(
                              "font-medium",
                              isSelected
                                ? "text-primary"
                                : "text-muted-foreground group-hover:text-foreground"
                            )}
                          >
                            {isSelected ? "Editing this tier" : "Click to configure"}
                          </span>
                          {isSelected && (
                            <Check className="size-3.5 text-primary" />
                          )}
                        </div>
                      </button>
                    )
                  })}
                </div>

                <Card
                  key={activeRate.pulses + ":" + activeRate.version}
                  className="gap-0 py-0 overflow-hidden"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <Tag className="size-4 text-muted-foreground" />
                      <h3 className="text-sm font-semibold">
                        ₱{activeRate.pesos ?? activeRate.pulses} Tier
                      </h3>
                      <Badge variant="secondary" className="text-xs">
                        {activeRate.minutes + activeRate.bonus}m
                        {activeRate.mb ? ` · ${activeRate.mb} MB` : ""}
                      </Badge>
                      {activePromoStatus && (
                        <Badge
                          variant={
                            activePromoStatus === "Active promo"
                              ? "default"
                              : "outline"
                          }
                          className="text-xs"
                        >
                          {activePromoStatus}
                        </Badge>
                      )}
                    </div>
                    <span className="text-xs text-muted-foreground">
                      Ch {activeRate.pulses} · 0 = off
                    </span>
                  </div>
                  <CardContent className="p-4">
                    <form
                      className="space-y-4"
                      onSubmit={(e) => {
                        e.preventDefault()
                        const f = new FormData(e.currentTarget)
                        const n = (key: string) => Number(f.get(key))
                        const start = f.get("start")
                        void send(
                          {
                            action: "rate",
                            pulses: activeRate.pulses,
                            version: activeRate.version,
                            minutes: n("minutes"),
                            bonus: n("bonus"),
                            hours: n("hours"),
                            terms: {
                              starts: start
                                ? Date.parse(String(start) + ":00+08:00")
                                : 0,
                              mb: n("mb"),
                              down: n("down"),
                              up: n("up"),
                              validity: n("validity"),
                              cap: n("cap"),
                              penalty: n("penalty"),
                              points: n("points"),
                            },
                          },
                          `Saved ₱${activeRate.pesos ?? activeRate.pulses} rate`
                        )
                      }}
                    >
                      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                        <NumField
                          name="minutes"
                          label="Minutes"
                          value={activeRate.minutes}
                        />
                        <NumField
                          name="mb"
                          label="Data (MB)"
                          value={activeRate.mb}
                          min={0}
                          max={1000000}
                        />
                        <NumField
                          name="down"
                          label="Down (kbps)"
                          value={activeRate.down ?? 0}
                          min={0}
                          max={100000}
                        />
                        <NumField
                          name="up"
                          label="Up (kbps)"
                          value={activeRate.up ?? 0}
                          min={0}
                          max={100000}
                        />
                      </div>

                      <details
                        open={Boolean(
                          activeRate.scheduled ||
                            activeRate.validity ||
                            activeRate.points ||
                            activeRate.cap
                        )}
                        className="rounded-lg border border-border px-3.5 py-2.5"
                      >
                        <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground select-none">
                          Limits, Points &amp; Promo
                        </summary>
                        <div className="mt-3 space-y-3">
                          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                            <NumField
                              name="validity"
                              label="Validity (hrs)"
                              value={activeRate.validity}
                              min={0}
                              max={8760}
                            />
                            <NumField
                              name="points"
                              label="Points"
                              value={activeRate.points}
                              min={0}
                              max={100000}
                            />
                            <NumField
                              name="cap"
                              label="Max pauses"
                              value={activeRate.cap}
                              min={0}
                              max={100}
                            />
                            <NumField
                              name="penalty"
                              label="Pause cost (s)"
                              value={activeRate.penalty}
                              min={0}
                              max={3600}
                            />
                          </div>
                          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 pt-2 border-t border-border">
                            <NumField
                              name="bonus"
                              label="Bonus (min)"
                              value={activeRate.scheduled}
                              min={0}
                            />
                            <NumField
                              name="hours"
                              label="Promo (hrs)"
                              value={Math.max(
                                1,
                                Math.ceil(
                                  (activeRate.until - activeRate.starts) /
                                    3600000
                                )
                              )}
                              max={8760}
                            />
                            <div className="space-y-1.5 sm:col-span-2 min-w-0">
                              <Label className="text-xs text-muted-foreground">
                                Promo start (blank = now)
                              </Label>
                              <Input
                                type="datetime-local"
                                name="start"
                                defaultValue={
                                  activeRate.scheduled
                                    ? new Date(activeRate.starts + 28800000)
                                        .toISOString()
                                        .slice(0, 16)
                                    : ""
                                }
                              />
                            </div>
                          </div>
                        </div>
                      </details>

                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border">
                        <Button size="sm" disabled={busy}>
                          Save ₱{activeRate.pesos ?? activeRate.pulses}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={async () => {
                            const minutes = (
                              { 1: 15, 5: 60, 10: 180 } as Record<
                                number,
                                number
                              >
                            )[activeRate.pulses]
                            if (!minutes) return
                            const ok = await dialogs.confirm({
                              title: `Reset ₱${activeRate.pesos ?? activeRate.pulses} tier?`,
                              description: `Restore to ${minutes} min and clear overrides.`,
                              confirmLabel: "Reset",
                              destructive: true,
                            })
                            if (ok) {
                              void send(
                                {
                                  action: "rate",
                                  pulses: activeRate.pulses,
                                  minutes,
                                  bonus: 0,
                                  hours: 0,
                                  version: activeRate.version,
                                  terms: {
                                    starts: 0,
                                    mb: 0,
                                    validity: 0,
                                    cap: 0,
                                    penalty: 0,
                                    points: 0,
                                  },
                                },
                                `Reset ₱${activeRate.pesos ?? activeRate.pulses} rate`
                              )
                            }
                          }}
                        >
                          <RotateCcw />
                          Reset
                        </Button>
                      </div>
                    </form>
                  </CardContent>
                </Card>
              </>
            )
          })()}
        </TabsContent>

        <TabsContent value="rewards" className="space-y-4">
          <SectionCard
            title="Loyalty & daily wheel"
            description="Configure point redemptions and free daily spin odds."
          >
            <form
              key={"reward" + shop.rewards.version}
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault()
                const fields = Object.fromEntries(
                  Array.from(new FormData(e.currentTarget), ([k, v]) => [
                    k,
                    Number(v),
                  ])
                )
                void send(
                  {
                    action: "rewards",
                    policy: {
                      ...fields,
                      wheel: wheelEnabled ? 1 : 0,
                      version: shop.rewards.version,
                    },
                  },
                  "Loyalty policy saved"
                )
              }}
            >
              <ToggleRow
                id="vx-daily-wheel"
                title="Free daily wheel spin"
                description="Allow eligible customers with minimum point balance one spin per day."
                checked={wheelEnabled}
                onCheckedChange={setWheelEnabled}
              />
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <NumField
                  name="cost"
                  label="Redemption cost (pts)"
                  value={shop.rewards.cost}
                  max={100000}
                />
                <NumField
                  name="minutes"
                  label="Minutes per redemption"
                  value={shop.rewards.minutes}
                  max={1440}
                />
                <NumField
                  name="threshold"
                  label="Required point balance"
                  value={shop.rewards.threshold}
                  max={100000}
                />
                <NumField
                  name="small"
                  label="Standard prize (min)"
                  value={shop.rewards.small}
                  max={1440}
                />
                <NumField
                  name="big"
                  label="Top prize (min)"
                  value={shop.rewards.big}
                  max={1440}
                />
                <NumField
                  name="odds"
                  label="Top prize chance (%)"
                  value={shop.rewards.odds}
                  max={99}
                />
              </div>
              <Button size="sm" disabled={busy}>
                <Sparkles />
                Save rewards policy
              </Button>
            </form>
          </SectionCard>

          <SectionCard
            title="Recent reward activity"
            description="Latest loyalty redemptions and wheel wins."
          >
            {shop.history.length === 0 ? (
              <EmptyState
                icon={Award}
                title="No rewards claimed yet"
                description="Loyalty point redemptions and daily wheel prizes will appear here."
              />
            ) : (
              <div className="rounded-lg border overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/35 hover:bg-muted/35">
                      <TableHead>Customer</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead>When</TableHead>
                      <TableHead className="text-right">Reward</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {shop.history.map((h, i) => (
                      <TableRow key={i}>
                        <TableCell className="font-medium">
                          #{h.client} · Station {h.station ?? 1}
                        </TableCell>
                        <TableCell>
                          <Badge variant="secondary">{h.kind}</Badge>
                        </TableCell>
                        <TableCell className="text-muted-foreground text-xs">
                          {date(h.at)}
                        </TableCell>
                        <TableCell className="text-right font-semibold tabular-nums">
                          {h.points} pts · +{h.minutes} min
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </SectionCard>
        </TabsContent>

        <TabsContent value="presets" className="space-y-4">
          <SectionCard
            title="Saved rate sets"
            description="Snapshot your three global tiers without promotions. Local station overrides stay separate."
          >
            <form
              className="flex flex-wrap gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                const form = e.currentTarget
                void send(
                  {
                    action: "saveplan",
                    versions,
                    name: new FormData(form).get("plan"),
                  },
                  "Rate preset saved"
                )
                form.reset()
              }}
            >
              <Input
                name="plan"
                required
                maxLength={32}
                placeholder="e.g. Weekend Promo Base"
                aria-label="Rate set name"
                className="flex-1 min-w-48"
              />
              <Button
                size="sm"
                className="h-9"
                disabled={
                  busy || versions.length !== 3 || (shop.plans?.length || 0) >= 16
                }
              >
                Save active rates
              </Button>
            </form>
            {shop.plans && shop.plans.length > 0 ? (
              <div className="divide-y rounded-lg border">
                {shop.plans.map((plan) => (
                  <div
                    className="flex flex-wrap gap-2 items-center justify-between px-4 py-3"
                    key={plan.id}
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-sm">{plan.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {plan.minutes} min
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        disabled={busy}
                        onClick={async () => {
                          if (
                            await dialogs.confirm({
                              title: `Apply "${plan.name}"?`,
                              description:
                                "This replaces your current global rates and clears scheduled bonuses.",
                              confirmLabel: "Apply preset",
                            })
                          ) {
                            void send(
                              { action: "applyplan", versions, id: plan.id },
                              "Rate set applied"
                            )
                          }
                        }}
                      >
                        Apply
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={async () => {
                          if (
                            await dialogs.confirm({
                              title: `Delete "${plan.name}"?`,
                              description:
                                "Remove this saved rate preset permanently.",
                              confirmLabel: "Delete",
                              destructive: true,
                            })
                          ) {
                            void send(
                              { action: "deleteplan", id: plan.id },
                              "Rate set removed"
                            )
                          }
                        }}
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                No saved rate presets yet.
              </p>
            )}
          </SectionCard>

          <SectionCard
            title="Coin denominations"
            description="Customize coin face values, portal notes, and enabled channels."
          >
            <div className="grid gap-3 @3xl/main:grid-cols-3">
              {shop.rates.map((r) => (
                <DenominationRow
                  key={r.pulses + ":" + r.version}
                  r={r}
                  busy={busy}
                  onSave={(body) => void send(body, "Denomination updated")}
                />
              ))}
            </div>
          </SectionCard>
        </TabsContent>
      </Tabs>
    )
  }

  if (tab === "Vouchers") {
    const activeBatches = Array.from(
      new Set(
        shop.vouchers
          .filter((v) => v.state === "Ready" && v.batch !== "legacy")
          .map((v) => v.batch)
      )
    )
    const filteredVouchers = shop.vouchers.filter((v) =>
      match([v.batch, v.state, v.id].join(" "))
    )
    return (
      <SectionCard
        title="Latest vouchers"
        description="Showing up to 100 most recently issued passes."
        action={
          activeBatches.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {activeBatches.map((batch) => (
                <Button
                  key={batch}
                  size="xs"
                  disabled={busy}
                  variant="outline"
                  onClick={async () => {
                    if (
                      !(await dialogs.confirm({
                        title: `Retire batch ${batch}?`,
                        description:
                          "Every unused pass in this batch will be immediately revoked.",
                        confirmLabel: "Retire batch",
                        destructive: true,
                      }))
                    )
                      return
                    setBusy(true)
                    try {
                      await retire(batch)
                      toast.success(`Retired unused passes in ${batch}`)
                    } catch (e) {
                      toast.error((e as Error).message)
                    } finally {
                      setBusy(false)
                    }
                  }}
                >
                  Retire {batch}
                </Button>
              ))}
            </div>
          ) : undefined
        }
      >
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
          <Input
            type="search"
            placeholder="Filter by batch, status, or voucher ID…"
            value={query}
            maxLength={64}
            onChange={(e) => {
              setQuery(e.target.value)
              move(0)
            }}
            className="pl-9"
          />
        </div>
        {!filteredVouchers.length ? (
          <EmptyState
            icon={Ticket}
            title={
              shop.vouchers.length
                ? "No matching vouchers"
                : "No vouchers issued yet"
            }
            description="Create a new batch under Generate & Print to issue QR passes."
          />
        ) : (
          <div className="rounded-lg border overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/35 hover:bg-muted/35">
                  <TableHead>Voucher</TableHead>
                  <TableHead>Batch &amp; Terms</TableHead>
                  <TableHead>Schedule</TableHead>
                  <TableHead>State</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredVouchers.map((v) => (
                  <TableRow key={v.id}>
                    <TableCell className="font-medium tabular-nums">
                      #{v.id} · {v.minutes} min
                      {v.pesos ? ` · ₱${v.pesos}` : ""}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      <span className="font-mono text-foreground">
                        {v.batch}
                      </span>{" "}
                      · {v.mb ? v.mb + " MB" : "Time pass"} · {v.points} pts
                      {(v.users ?? 1) > 1 && ` · ${v.claimed}/${v.users} claimed`}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground whitespace-normal">
                      <div>
                        Issued {date(v.issued)} · Exp {date(v.expires)}
                      </div>
                      {v.used && (
                        <div>
                          Used by #{v.client} · {date(v.used)}
                        </div>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          v.state === "Ready"
                            ? "default"
                            : v.state === "Used"
                              ? "secondary"
                              : "outline"
                        }
                      >
                        {v.state}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      {v.state === "Ready" && (
                        <Button
                          size="xs"
                          variant="outline"
                          disabled={busy}
                          onClick={async () => {
                            if (
                              await dialogs.confirm({
                                title: `Revoke voucher #${v.id}?`,
                                description:
                                  "This unused pass will no longer be redeemable.",
                                confirmLabel: "Revoke",
                                destructive: true,
                              })
                            ) {
                              void send(
                                { action: "revoke", id: v.id },
                                `Voucher #${v.id} revoked`
                              )
                            }
                          }}
                        >
                          Revoke
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </SectionCard>
    )
  }

  if (tab === "Audit") {
    const filteredAudit = shop.audit.filter((a) =>
      match([a.actor, a.detail, a.client].join(" "))
    )
    return (
      <SectionCard
        title="Recent audit events"
        description="Latest 100 operator and gateway actions."
      >
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
          <Input
            aria-label="Search"
            type="search"
            placeholder="Filter last 100 events…"
            value={query}
            maxLength={64}
            onChange={(e) => {
              setQuery(e.target.value)
              move(0)
            }}
            className="pl-9"
          />
        </div>
        {!filteredAudit.length ? (
          <EmptyState
            icon={ScrollText}
            title="No audit events found"
            description="Try adjusting your filter query."
          />
        ) : (
          <div className="rounded-lg border overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/35 hover:bg-muted/35">
                  <TableHead>Timestamp (PHT)</TableHead>
                  <TableHead>Actor</TableHead>
                  <TableHead>Detail</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredAudit.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell className="text-xs text-muted-foreground tabular-nums">
                      {date(a.at)}
                    </TableCell>
                    <TableCell className="font-medium">
                      {a.actor}
                      {a.client && (
                        <Badge variant="outline" className="ml-1.5 text-[11px]">
                          #{a.client}
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-normal text-sm">
                      {a.detail}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </SectionCard>
    )
  }

  /* Customers */
  const totalClients = network.clients.length
  const leasedCount = network.clients.filter(connected).length
  const activeClients = network.clients.filter(
    (c) => !c.ban && !c.paused && c.remaining > 0
  ).length
  const pausedClients = network.clients.filter(
    (c) => !c.ban && c.paused && c.remaining > 0
  ).length
  const bannedClients = network.clients.filter((c) => c.ban).length
  const apClients = network.clients.filter((c) => c.ap).length

  return (
    <div className="space-y-4">
      <ConnectedKpiBar
        items={[
          {
            id: "known",
            label: "Clients",
            icon: Users,
            value: totalClients,
            delta: `${leasedCount} leased`,
            deltaTone: "positive",
          },
          {
            id: "active",
            label: "Active",
            icon: UserCheck,
            value: activeClients,
            delta: network.held ? "Held" : "Live",
            deltaTone: network.held ? "negative" : "positive",
          },
          {
            id: "paused",
            label: "Paused",
            icon: PauseCircle,
            value: pausedClients,
            delta: "On hold",
            deltaTone: "neutral",
          },
          {
            id: "blocked",
            label: "Blocked / AP",
            icon: ShieldBan,
            value: `${bannedClients} / ${apClients}`,
            delta: "Restricted / AP",
            deltaTone: bannedClients > 0 ? "negative" : "neutral",
          },
        ]}
      />

      {network.lab && (
        <SectionCard title={`Bulk Gift (${eligible.length} active)`}>
          <form
            className="grid sm:grid-cols-[1fr_2fr_auto] gap-3 items-end"
            onSubmit={async (e) => {
              e.preventDefault()
              const form = e.currentTarget
              const fields = new FormData(form)
              const minutes = Number(fields.get("giftMinutes"))
              const reason = String(fields.get("giftReason")).trim()
              if (!reason || busy || !eligible.length) return
              const ok = await dialogs.confirm({
                title: `Grant ${minutes} minutes to ${eligible.length} sessions?`,
                description:
                  "Existing data caps and expiry rules remain in effect.",
                confirmLabel: "Grant time",
              })
              if (!ok) return
              setBusy(true)
              try {
                await gift({ minutes, reason, recipients: eligible })
                toast.success(`Time granted to ${eligible.length} sessions`)
                form.reset()
              } catch (err) {
                toast.error((err as Error).message)
              } finally {
                setBusy(false)
              }
            }}
          >
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">
                Minutes per session
              </Label>
              <Input
                type="number"
                min={1}
                max={1440}
                required
                name="giftMinutes"
                placeholder="15"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">
                Audit reason
              </Label>
              <Input
                name="giftReason"
                required
                maxLength={80}
                placeholder="e.g. Brief ISP drop compensation"
              />
            </div>
            <Button
              size="sm"
              className="h-9"
              disabled={
                busy ||
                !eligible.length ||
                !network.applied ||
                !network.wan ||
                network.held
              }
            >
              <Gift />
              Grant time
            </Button>
          </form>
        </SectionCard>
      )}

      <SectionCard
        title="Users"
        action={
          <div className="flex items-center gap-1.5">
            <Button
              size="xs"
              variant="outline"
              disabled={!people.length}
              onClick={() => exportUsersCsv(people)}
            >
              <Download />
              CSV
            </Button>
            <Button
              size="xs"
              variant={archive ? "secondary" : "outline"}
              aria-pressed={archive}
              onClick={() => {
                browse(!archive)
                setSelectedIds([])
                move(0)
              }}
            >
              {archive ? "Recent" : "Archive"}
            </Button>
          </div>
        }
      >
        <div className="flex flex-col gap-3 @2xl/main:flex-row @2xl/main:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
            <Input
              aria-label="Search"
              type="search"
              placeholder="Search #ID, alias, hostname, IP, or MAC…"
              value={query}
              maxLength={64}
              onChange={(e) => {
                setQuery(e.target.value)
                move(0)
              }}
              className="pl-9"
            />
          </div>
          <div className="w-full @2xl/main:w-52">
            <Select
              value={presence}
              onValueChange={(v) => {
                setPresence(v)
                move(0)
              }}
            >
              <SelectTrigger aria-label="Device state">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="any">All known devices</SelectItem>
                <SelectItem value="online">Connected · leased</SelectItem>
                <SelectItem value="paused">Paused</SelectItem>
                <SelectItem value="offline">Disconnected</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <Tabs
          value={group}
          onValueChange={(v) => {
            filterGroup(v)
            move(0)
          }}
        >
          <TabsList className="flex-wrap h-auto">
            <TabsTrigger value="all">All</TabsTrigger>
            <TabsTrigger value="guest">Guests</TabsTrigger>
            <TabsTrigger value="member">Members</TabsTrigger>
            <TabsTrigger value="subscriber">Subscribers</TabsTrigger>
            <TabsTrigger value="ap">Access points</TabsTrigger>
          </TabsList>
        </Tabs>

        {archive && records.isError && (
          <Alert variant="destructive">
            <AlertDescription>Could not load directory.</AlertDescription>
          </Alert>
        )}

        {(() => {
          const visibleSet = new Set(people.map((p) => p.client))
          const activeSelected = people.filter((p) =>
            selectedIds.includes(p.client)
          )
          const allSelected =
            people.length > 0 && activeSelected.length === people.length
          const someSelected =
            activeSelected.length > 0 && activeSelected.length < people.length

          return (
            <>
              {activeSelected.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2">
                  <div className="flex items-center gap-2 text-xs font-medium">
                    <Badge variant="secondary" className="tabular-nums">
                      {activeSelected.length} selected
                    </Badge>
                    <Button
                      size="xs"
                      variant="ghost"
                      className="h-6 px-1.5 text-muted-foreground"
                      onClick={() => setSelectedIds([])}
                    >
                      <X className="size-3" />
                      Clear
                    </Button>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={busy}
                      onClick={() => void runBulkOp(activeSelected, "pause")}
                    >
                      <Pause />
                      Pause
                    </Button>
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={busy || network.held}
                      onClick={() => void runBulkOp(activeSelected, "resume")}
                    >
                      <Play />
                      Resume
                    </Button>
                    <Button
                      size="xs"
                      variant="outline"
                      className="text-destructive hover:text-destructive"
                      disabled={busy}
                      onClick={() => void runBulkOp(activeSelected, "end")}
                    >
                      <XCircle />
                      End
                    </Button>
                    <Button
                      size="xs"
                      variant="outline"
                      onClick={() => exportUsersCsv(activeSelected)}
                    >
                      <Download />
                      CSV
                    </Button>
                  </div>
                </div>
              )}

              {!people.length && !records.isFetching ? (
                <EmptyState
                  icon={Users}
                  title="No matching customers"
                  description="Relax filters or connect a client via the portal."
                />
              ) : (
                <div className="rounded-lg border overflow-hidden">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/35 hover:bg-muted/35">
                        <TableHead className="w-9 pr-0">
                          <Checkbox
                            aria-label="Select all visible users"
                            checked={
                              allSelected
                                ? true
                                : someSelected
                                  ? "indeterminate"
                                  : false
                            }
                            onCheckedChange={(checked) =>
                              setSelectedIds(
                                checked === true
                                  ? people.map((p) => p.client)
                                  : selectedIds.filter((id) => !visibleSet.has(id))
                              )
                            }
                          />
                        </TableHead>
                        <TableHead>
                          <button
                            type="button"
                            onClick={() => toggleSort("client")}
                            className="inline-flex items-center gap-1 font-medium hover:text-foreground transition-colors"
                          >
                            Customer
                            <ArrowUpDown
                              className={cn(
                                "size-3",
                                sortBy === "client"
                                  ? "text-foreground"
                                  : "text-muted-foreground/60"
                              )}
                            />
                          </button>
                        </TableHead>
                        <TableHead>Network</TableHead>
                        <TableHead>
                          <button
                            type="button"
                            onClick={() => toggleSort("remaining")}
                            className="inline-flex items-center gap-1 font-medium hover:text-foreground transition-colors"
                          >
                            Balance &amp; Speed
                            <ArrowUpDown
                              className={cn(
                                "size-3",
                                sortBy === "remaining"
                                  ? "text-foreground"
                                  : "text-muted-foreground/60"
                              )}
                            />
                          </button>
                        </TableHead>
                        <TableHead>
                          <button
                            type="button"
                            onClick={() => toggleSort("status")}
                            className="inline-flex items-center gap-1 font-medium hover:text-foreground transition-colors"
                          >
                            Status
                            <ArrowUpDown
                              className={cn(
                                "size-3",
                                sortBy === "status"
                                  ? "text-foreground"
                                  : "text-muted-foreground/60"
                              )}
                            />
                          </button>
                        </TableHead>
                        <TableHead className="text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {people.map((c) => {
                        const edit = (
                          op: "rename" | "pause" | "resume" | "end",
                          alias?: string
                        ) => runSessionOp(c, op, alias)
                        const statusText = c.ban
                          ? "Blocked"
                          : !c.remaining
                            ? "Idle"
                            : c.paused
                              ? "Paused"
                              : network.held
                                ? "Held"
                                : "Active"
                        const statusDot = c.ban
                          ? "bg-destructive"
                          : statusText === "Active"
                            ? "bg-emerald-500"
                            : statusText === "Paused" || statusText === "Held"
                              ? "bg-amber-500"
                              : "bg-muted-foreground/40"
                        const initials = (
                          c.alias?.trim() || `#${c.client}`
                        )
                          .slice(0, 2)
                          .toUpperCase()
                        const isChecked = selectedIds.includes(c.client)
                        return (
                          <TableRow
                            key={c.client}
                            data-state={isChecked ? "selected" : undefined}
                          >
                            <TableCell className="w-9 pr-0">
                              <Checkbox
                                aria-label={`Select #${c.client}`}
                                checked={isChecked}
                                onCheckedChange={(checked) =>
                                  setSelectedIds((prev) =>
                                    checked === true
                                      ? prev.includes(c.client)
                                        ? prev
                                        : [...prev, c.client]
                                      : prev.filter((id) => id !== c.client)
                                  )
                                }
                              />
                            </TableCell>
                            <TableCell>
                              <div className="flex items-center gap-2.5">
                                <Avatar className="size-8 border shrink-0">
                                  <AvatarFallback className="text-[11px] font-semibold">
                                    {initials}
                                  </AvatarFallback>
                                </Avatar>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() => setDrawerClientId(c.client)}
                                      className="font-semibold text-left hover:underline focus-visible:outline-none focus-visible:underline truncate"
                                    >
                                      #{c.client} {c.alias || "Unnamed"}
                                    </button>
                                    <Badge
                                      variant="outline"
                                      className="text-[10px] capitalize px-1.5 py-0"
                                    >
                                      {c.ap ? "AP" : c.kind || "guest"}
                                    </Badge>
                                  </div>
                                  <div className="text-xs text-muted-foreground">
                                    {c.expiry
                                      ? "Expires " + date(c.expiry)
                                      : "No expiry"}
                                  </div>
                                </div>
                              </div>
                            </TableCell>
                            <TableCell className="text-xs">
                              <div className="font-medium flex items-center gap-1.5">
                                <span
                                  className={cn(
                                    "size-1.5 rounded-full shrink-0",
                                    connected(c)
                                      ? "bg-emerald-500"
                                      : "bg-muted-foreground/40"
                                  )}
                                />
                                {connected(c) ? "Leased" : "No lease"} ·{" "}
                                {c.ip || c.last_ip || "Browser"}
                              </div>
                              <div className="text-muted-foreground font-mono">
                                {c.hostname ? c.hostname + " · " : ""}
                                {c.mac || "Cookie identity"}
                              </div>
                            </TableCell>
                            <TableCell className="text-xs tabular-nums">
                              <div className="font-semibold">
                                {c.remaining
                                  ? Math.ceil(c.remaining / 60000) + " min"
                                  : "0 min"}
                              </div>
                              <div className="text-muted-foreground">
                                ↓ {c.down ?? "—"} / ↑ {c.up ?? "—"} kbit/s
                              </div>
                            </TableCell>
                            <TableCell>
                              <span
                                className={cn(
                                  "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium",
                                  c.ban
                                    ? "bg-destructive/10 text-destructive"
                                    : statusText === "Active"
                                      ? "bg-teal-500/10 text-teal-600 dark:text-[#009689]"
                                      : statusText === "Paused" ||
                                          statusText === "Held"
                                        ? "bg-orange-500/10 text-orange-600 dark:text-orange-400"
                                        : "bg-muted text-muted-foreground"
                                )}
                              >
                                <span
                                  className={cn(
                                    "size-1.5 rounded-full shrink-0",
                                    c.ban ? "bg-current" : statusDot
                                  )}
                                />
                                {statusText}
                              </span>
                            </TableCell>
                            <TableCell className="text-right">
                              <div className="inline-flex items-center justify-end gap-1.5">
                                {!c.ban && c.remaining > 0 && (
                                  <Button
                                    size="xs"
                                    variant={c.paused ? "default" : "outline"}
                                    disabled={busy || (network.held && c.paused)}
                                    onClick={() =>
                                      void edit(c.paused ? "resume" : "pause")
                                    }
                                  >
                                    {c.paused ? <Play /> : <Pause />}
                                    {c.paused ? "Resume" : "Pause"}
                                  </Button>
                                )}
                                <DropdownMenu>
                                  <DropdownMenuTrigger asChild>
                                    <Button
                                      size="icon-xs"
                                      variant="ghost"
                                      disabled={busy}
                                      aria-label={`Actions for customer #${c.client}`}
                                    >
                                      <MoreHorizontal className="size-4" />
                                    </Button>
                                  </DropdownMenuTrigger>
                                  <DropdownMenuContent align="end" className="w-44">
                                    <DropdownMenuItem
                                      onClick={() => setDrawerClientId(c.client)}
                                    >
                                      <SlidersHorizontal />
                                      Quick Inspector
                                    </DropdownMenuItem>
                                    {onInspectDevice && (
                                      <DropdownMenuItem
                                        onClick={() => onInspectDevice(c.client)}
                                      >
                                        <ExternalLink />
                                        Full Device View
                                      </DropdownMenuItem>
                                    )}
                                    {!c.ban && (
                                      <DropdownMenuItem
                                        onClick={async () => {
                                          const name = await dialogs.prompt({
                                            title: `Rename customer #${c.client}`,
                                            label:
                                              "Display alias (up to 32 characters)",
                                            defaultValue: c.alias,
                                            maxLength: 32,
                                            confirmLabel: "Save name",
                                          })
                                          if (name !== null)
                                            void edit("rename", name)
                                        }}
                                      >
                                        <Pencil />
                                        Rename device
                                      </DropdownMenuItem>
                                    )}
                                    {!c.ban && c.remaining > 0 && (
                                      <>
                                        <DropdownMenuItem
                                          disabled={network.held && c.paused}
                                          onClick={() =>
                                            void edit(
                                              c.paused ? "resume" : "pause"
                                            )
                                          }
                                        >
                                          {c.paused ? <Play /> : <Pause />}
                                          {c.paused
                                            ? "Resume session"
                                            : "Pause session"}
                                        </DropdownMenuItem>
                                        <DropdownMenuSeparator />
                                        <DropdownMenuItem
                                          variant="destructive"
                                          onClick={async () => {
                                            if (
                                              await dialogs.confirm({
                                                title: `End session #${c.client}?`,
                                                description:
                                                  "Remaining session time will be removed immediately.",
                                                confirmLabel: "End session",
                                                destructive: true,
                                              })
                                            ) {
                                              void edit("end")
                                            }
                                          }}
                                        >
                                          <XCircle />
                                          End session
                                        </DropdownMenuItem>
                                      </>
                                    )}
                                  </DropdownMenuContent>
                                </DropdownMenu>
                              </div>
                            </TableCell>
                          </TableRow>
                        )
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}
            </>
          )
        })()}

        {archive && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-xs text-muted-foreground">
              Archive page {page + 1}
            </span>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={!page || records.isFetching}
                onClick={() => move(page - 1)}
              >
                Previous
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={!records.data?.more || records.isFetching}
                onClick={() => move(page + 1)}
              >
                Next
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={records.isFetching}
                onClick={() => records.refetch()}
              >
                <RefreshCw className={records.isFetching ? "animate-spin" : ""} />
                Refresh
              </Button>
            </div>
          </div>
        )}
      </SectionCard>

      {(() => {
        const drawerClient =
          drawerClientId == null
            ? null
            : (network.clients.find((c) => c.client === drawerClientId) ??
              people.find((c) => c.client === drawerClientId) ??
              null)
        return (
          <UserQuickDrawer
            client={drawerClient}
            held={network.held}
            leased={drawerClient ? connected(drawerClient) : false}
            onClose={() => setDrawerClientId(null)}
            onSessionOp={runSessionOp}
            onManage={onManage}
            onSaveLimits={onSaveLimits}
            onOpenDevices={onInspectDevice}
          />
        )
      })()}
    </div>
  )
}
