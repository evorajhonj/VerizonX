import { Overview as RevenueOverview } from "@/features/dashboard/components/overview"
import { useQuery } from "@tanstack/react-query"
import { useEffect, useId, useState, type ReactNode } from "react"
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  XAxis,
  YAxis,
} from "recharts"
import { toast } from "sonner"
import {
  Activity,
  AlertTriangle,
  AreaChart as AreaChartIcon,
  ArrowDownLeft,
  ArrowUpRight,
  BarChart3,
  CalendarCheck,
  Clock,
  Download,
  Power,
  Receipt,
  RefreshCw,
  ScrollText,
} from "lucide-react"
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
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Progress } from "@/components/ui/progress"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"

type Row = {
  category?: string
  severity?: string
  at: number
  ref: string
  kind: string
  channel: string
  state: string
  client: number | null
  station: number | null
  cents: number
  seconds: number
  expires: number | null
  detail: string
}
type Axis = "channel" | "product" | "date" | "station"
type Group = { axis: Axis; label: string; cents: number; count: number }
export type Report = {
  groups?: Group[]
  rows: Row[]
  sales: number
  gross: number
  count: number
}

const ALL_VALUE = "__all__"
const day = 86400000
const date = (offset = 0) =>
  new Date(Date.now() + 8 * 3600000 - offset * day).toISOString().slice(0, 10)
const stamp = (ms: number) =>
  new Date(ms).toLocaleString("en-PH", { timeZone: "Asia/Manila" })
const cash = (n: number) => "₱" + (n / 100).toFixed(2)

const revenueChartConfig = {
  revenue: { label: "Revenue", color: "var(--chart-1)" },
} satisfies ChartConfig

const trafficChartConfig = {
  down: { label: "RX (Mbps)", color: "var(--chart-1)" },
  up: { label: "TX (Mbps)", color: "var(--chart-2)" },
} satisfies ChartConfig

const archiveChartConfig = {
  rxMbps: { label: "RX (Mbps)", color: "var(--chart-1)" },
  txMbps: { label: "TX (Mbps)", color: "var(--chart-2)" },
} satisfies ChartConfig

function formatShortAxis(iso: string) {
  if (iso.length === 7) {
    const dt = new Date(iso + "-01T00:00:00Z")
    return dt.toLocaleDateString("en-PH", { month: "short", timeZone: "UTC" })
  }
  const dt = new Date(iso + "T00:00:00Z")
  return dt.toLocaleDateString("en-PH", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  })
}

function csv(rows: Row[]) {
  const cols = [
    "at",
    "ref",
    "kind",
    "channel",
    "state",
    "client",
    "station",
    "cents",
    "seconds",
    "expires",
    "detail",
    "category",
    "severity",
  ] as const
  const quote = (v: unknown) => {
    const t = String(v ?? "")
    return (
      '"' + (/^\s*[=+@-]/.test(t) ? "'" : "") + t.replaceAll('"', '""') + '"'
    )
  }
  const lines = rows.map((r) =>
    cols
      .map((k) =>
        quote(
          (k === "at" || k === "expires") && r[k]
            ? new Date(r[k]!).toISOString()
            : r[k]
        )
      )
      .join(",")
  )
  const a = document.createElement("a")
  a.href = URL.createObjectURL(
    new Blob([[cols.join(","), ...lines].join("\r\n")], {
      type: "text/csv;charset=utf-8",
    })
  )
  a.download = "VerizonX-records-" + date() + ".csv"
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
  toast.success(`Exported ${rows.length} records to CSV`)
}

function Breakdown({ groups }: { groups: Group[] }) {
  const [by, choose] = useState<Axis>("channel")
  const [all, expand] = useState(false)
  const rows = groups
    .filter((g) => g.axis === by)
    .sort((a, b) =>
      by === "date" ? b.label.localeCompare(a.label) : b.cents - a.cents
    )
  const peak = Math.max(1, ...rows.map((g) => g.cents))
  const labels: Record<Axis, string> = {
    channel: "Source",
    product: "Time sold",
    date: "Day",
    station: "Station",
  }
  return (
    <section
      aria-label="All matching sales"
      className="rounded-lg border bg-muted/35 p-4 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Sales breakdown
        </span>
        <Tabs
          value={by}
          onValueChange={(v) => {
            choose(v as Axis)
            expand(false)
          }}
        >
          <TabsList>
            {(Object.keys(labels) as Axis[]).map((k) => (
              <TabsTrigger key={k} value={k}>
                {labels[k]}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>
      <div className="space-y-2.5">
        {rows.slice(0, all ? undefined : 8).map(({ label, cents, count }) => (
          <div key={label} className="space-y-1">
            <div className="flex flex-wrap justify-between gap-1 text-sm">
              <span>
                <span className="font-medium">{label}</span>
                <span className="text-muted-foreground">
                  {" "}
                  · {count} {count === 1 ? "sale" : "sales"}
                </span>
              </span>
              <span className="font-semibold tabular-nums">{cash(cents)}</span>
            </div>
            <Progress value={(cents * 100) / peak} />
          </div>
        ))}
      </div>
      {rows.length > 8 && (
        <Button size="sm" variant="outline" onClick={() => expand(!all)}>
          {all ? "Show less" : "Show all " + rows.length}
        </Button>
      )}
    </section>
  )
}

function calendarStart(period: string) {
  const today = date()
  if (period === "Month to date") return today.slice(0, 7) + "-01"
  if (period === "Year to date") return today.slice(0, 4) + "-01-01"
  return date((new Date(today + "T00:00:00Z").getUTCDay() + 6) % 7)
}

export function Records({
  mode,
  query,
  device,
}: {
  mode: string
  device?: number
  query: (filter: object) => Promise<Report>
}) {
  const initial = () => ({
    from: date(6),
    to: date(),
    search: "",
    category: "",
    severity: "",
    client: device ? String(device) : "",
    station: "",
    kind: device
      ? "Session"
      : mode === "Audit"
        ? "Audit"
        : mode === "Vouchers"
          ? "Issue"
          : "Sale",
    channel: "",
    status: "",
  })
  const [f, set] = useState(initial)
  const [data, show] = useState<Report>()
  const [error, fail] = useState("")
  const [busy, lock] = useState(false)
  const [page, go] = useState(0)
  const [live, watch] = useState(false)
  const [updated, mark] = useState(0)

  async function load(
    v = initial(),
    index = 0,
    exporting = false,
    refresh = false
  ) {
    if (!refresh && !exporting) watch(false)
    lock(true)
    fail("")
    if (!exporting && !refresh) show(undefined)
    try {
      const { from, to, ...rest } = v
      const start = Date.parse(from + "T00:00:00+08:00")
      const end = Date.parse(to + "T00:00:00+08:00") + day
      if (
        !Number.isFinite(start + end) ||
        end <= start ||
        end - start > 366 * day
      )
        throw Error("Select 1 to 366 days.")
      const result = await query({
        ...rest,
        client: Number(v.client),
        station: Number(v.station),
        start,
        end,
        page: index,
        export: exporting,
      })
      if (exporting) {
        if (result.count !== result.rows.length)
          throw Error("Incomplete export. Narrow the date range.")
        csv(result.rows)
        return
      }
      go(index)
      show(result)
      mark(Date.now())
    } catch (e) {
      watch(false)
      const msg = e instanceof Error ? e.message : "Report unavailable"
      fail(msg)
      if (exporting) toast.error(msg)
    } finally {
      lock(false)
    }
  }

  useEffect(() => {
    void load()
  }, [])

  useEffect(() => {
    if (!live || busy) return
    const timer = setInterval(() => {
      if (document.hidden) return
      if (f.to !== date()) {
        watch(false)
        return
      }
      void load(f, 0, false, true)
    }, 5000)
    return () => clearInterval(timer)
  }, [live, busy, f])

  function fieldControl(
    k: keyof typeof f,
    title: string,
    choices?: string[],
    type = "text"
  ) {
    const update = (value: string) => {
      watch(false)
      set({
        ...f,
        ...(k === "kind" ? { category: "", severity: "" } : {}),
        [k]: value,
      })
      show(undefined)
    }
    return (
      <div className="space-y-1.5 min-w-0">
        <Label className="text-xs text-muted-foreground">{title}</Label>
        {choices ? (
          <Select
            disabled={busy}
            value={f[k] || ALL_VALUE}
            onValueChange={(val) => update(val === ALL_VALUE ? "" : val)}
          >
            <SelectTrigger>
              <SelectValue placeholder="All" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_VALUE}>All</SelectItem>
              {choices.map((v) => (
                <SelectItem key={v} value={v}>
                  {v}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <Input
            type={type}
            min={type === "number" ? 1 : undefined}
            required={type === "date"}
            maxLength={80}
            value={f[k]}
            onChange={(e) => update(e.target.value)}
          />
        )}
      </div>
    )
  }

  return (
    <Card className="gap-4 py-5 shadow-xs min-w-0">
      <CardHeader className="px-5">
        <CardTitle className="text-base">
          {device
            ? "Session archive · #" + device
            : mode === "Audit"
              ? "Activity archive"
              : mode === "Vouchers"
                ? "Voucher archive"
                : "Transaction explorer"}
        </CardTitle>
        <CardDescription>
          Query historical ledger records and export Manila-time CSV snapshots.
        </CardDescription>
      </CardHeader>
      <CardContent className="px-5 space-y-4">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void load(f)
          }}
        >
          <fieldset disabled={busy} className="space-y-3 min-w-0">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 min-w-0">
              {fieldControl("from", "From · Manila", undefined, "date")}
              {fieldControl("to", "Through", undefined, "date")}
              {fieldControl("kind", "Record type", [
                "Session",
                "Transition",
                "Sale",
                "Grant",
                "Deposit",
                "Attempt",
                "Issue",
                "Redemption",
                "Audit",
              ])}
              {f.kind === "Audit" && (
                <>
                  {fieldControl("category", "Event category", [
                    "Security",
                    "Device",
                    "Voucher",
                    "Maintenance",
                    "Network",
                    "Operations",
                  ])}
                  {fieldControl("severity", "Severity", [
                    "Info",
                    "Warning",
                    "Error",
                  ])}
                </>
              )}
              {fieldControl("status", "Status", [
                "Paid",
                "Granted",
                "Deducted",
                "Stored",
                "Voided",
                "Paused",
                "Resumed",
                "Ended",
                "Applied",
                "Ready",
                "Used",
                "Expired",
                "Retired",
                "saved",
                "empty",
                "restart",
                "Logged",
              ])}
              {!device &&
                fieldControl("client", "Device #", undefined, "number")}
              {fieldControl("station", "Station #", undefined, "number")}
              {fieldControl("channel", "Channel or actor")}
              {fieldControl("search", "Reference or text")}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              {["Week to date", "Month to date", "Year to date"].map(
                (label) => (
                  <Button
                    type="button"
                    size="xs"
                    key={label}
                    variant="outline"
                    onClick={() => {
                      const v = { ...f, from: calendarStart(label), to: date() }
                      set(v)
                      void load(v)
                    }}
                  >
                    {label}
                  </Button>
                )
              )}
              {(
                [
                  ["Today", 0],
                  ["7 days", 6],
                  ["30 days", 29],
                  ["365 days", 364],
                ] as const
              ).map(([label, n]) => (
                <Button
                  variant="outline"
                  size="xs"
                  key={label}
                  type="button"
                  onClick={() => {
                    const v = { ...f, from: date(n), to: date() }
                    set(v)
                    void load(v)
                  }}
                >
                  {label}
                </Button>
              ))}
              <div className="flex items-center gap-2 ml-auto">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    set(initial())
                    void load()
                  }}
                >
                  Reset
                </Button>
                <Button type="submit" size="sm">
                  Apply filters
                </Button>
              </div>
            </div>
          </fieldset>
        </form>

        {mode === "Audit" && data && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {f.kind === "Audit" && !page && f.to === date() && (
              <Button
                variant={live ? "secondary" : "outline"}
                size="sm"
                disabled={busy}
                aria-pressed={live}
                onClick={() => watch(!live)}
              >
                <RefreshCw className={live ? "animate-spin" : ""} />
                {live ? "Stop live updates" : "Follow activity"}
              </Button>
            )}
            <span className="text-muted-foreground">
              {live ? "Every 5s · " : ""}Last loaded {stamp(updated)}
            </span>
          </div>
        )}

        {busy && !data && (
          <div className="space-y-2">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-3/4" />
          </div>
        )}
        {error && (
          <Alert variant="destructive">
            <AlertTriangle />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {data && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/30 px-3.5 py-2.5 text-sm">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <strong className="font-semibold tabular-nums">
                  {data.count} records
                </strong>
                <span className="text-muted-foreground tabular-nums">
                  {data.sales} sales · {cash(data.gross)} ·{" "}
                  {data.sales ? cash(data.gross / data.sales) : "—"} avg
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy || !data.rows.length}
                  onClick={() => csv(data.rows)}
                >
                  <Download />
                  Page CSV
                </Button>
                <Button
                  size="sm"
                  disabled={busy || !data.count || data.count > 2000}
                  onClick={() => load(f, 0, true)}
                >
                  <Download />
                  Filtered CSV
                </Button>
              </div>
            </div>
            {data.count > 2000 && (
              <p className="text-xs text-muted-foreground">
                Narrow the date range to export up to 2,000 records.
              </p>
            )}

            {data.sales > 0 && data.groups && (
              <Breakdown groups={data.groups} />
            )}

            <div className="rounded-lg border overflow-hidden">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/35 hover:bg-muted/35">
                    <TableHead>Reference</TableHead>
                    <TableHead>State</TableHead>
                    <TableHead>Channel &amp; Details</TableHead>
                    <TableHead className="text-right">Value</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {!data.rows.length ? (
                    <TableRow>
                      <TableCell
                        colSpan={4}
                        className="h-24 text-center text-muted-foreground"
                      >
                        No matching records for the selected filters.
                      </TableCell>
                    </TableRow>
                  ) : (
                    data.rows.map((r) => (
                      <TableRow key={r.kind + r.ref}>
                        <TableCell className="whitespace-normal">
                          <div className="font-medium font-mono text-xs">
                            {r.ref}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {stamp(r.at)}
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap gap-1">
                            <Badge variant="outline">{r.kind}</Badge>
                            <Badge variant="secondary">{r.state}</Badge>
                          </div>
                        </TableCell>
                        <TableCell className="whitespace-normal max-w-sm">
                          <div className="text-sm">
                            {r.channel}
                            {r.category ? ` · ${r.category}` : ""}
                            {r.severity ? ` (${r.severity})` : ""}
                          </div>
                          {(r.client || r.station) && (
                            <div className="text-xs text-muted-foreground">
                              {r.client ? "Device #" + r.client : ""}
                              {r.client && r.station ? " · " : ""}
                              {r.station ? "Station #" + r.station : ""}
                            </div>
                          )}
                          {r.detail && (
                            <div className="text-xs text-muted-foreground break-words">
                              {r.detail}
                            </div>
                          )}
                          {r.expires && (
                            <div className="text-xs text-muted-foreground">
                              {r.kind === "Issue"
                                ? "Voucher expiry"
                                : "Pass expiry"}
                              : {stamp(r.expires)}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {r.cents > 0 && (
                            <div className="font-semibold">{cash(r.cents)}</div>
                          )}
                          {r.seconds !== 0 && (
                            <div className="text-xs text-muted-foreground">
                              {r.seconds / 60} min
                            </div>
                          )}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>

            {(!data.rows.length || data.count > 100) && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground">
                  Page {page + 1} of {Math.max(1, Math.ceil(data.count / 100))}
                </span>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy || !page}
                    onClick={() => load(f, page - 1)}
                  >
                    Previous
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy || (page + 1) * 100 >= data.count}
                    onClick={() => load(f, page + 1)}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

export type Counters = { name: string; rx: number; tx: number }
type Point = Counters & { at: number; time: string; down: number; up: number }
export type Archive = {
  now: number
  samples: (Counters & { at: number; span: number })[]
}

function ArchiveGraph({
  samples,
}: {
  samples: Archive["samples"]
}) {
  const chartData = samples.map((s) => ({
    label: new Date(s.at).toLocaleTimeString("en-PH", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Manila",
    }),
    rxMbps: Number(((s.rx / s.span) * 0.008).toFixed(3)),
    txMbps: Number(((s.tx / s.span) * 0.008).toFixed(3)),
  }))

  const peak = Math.max(
    0,
    ...chartData.flatMap((d) => [d.rxMbps, d.txMbps])
  )

  return (
    <Accordion type="single" collapsible className="border-t">
      <AccordionItem value="archive" className="border-b-0">
        <AccordionTrigger className="py-2.5 text-xs text-muted-foreground hover:text-foreground hover:no-underline">
          24-hour archive · {samples.length}{" "}
          {samples.length === 1 ? "interval" : "intervals"}
        </AccordionTrigger>
        <AccordionContent className="pb-1">
          {chartData.length ? (
            <div className="space-y-2">
              <ChartContainer
                config={archiveChartConfig}
                className="h-32 w-full aspect-auto"
              >
                <BarChart
                  data={chartData}
                  margin={{ top: 4, right: 4, left: -24, bottom: 0 }}
                >
                  <CartesianGrid vertical={false} strokeDasharray="3 3" />
                  <XAxis
                    dataKey="label"
                    tickLine={false}
                    axisLine={false}
                    minTickGap={24}
                  />
                  <YAxis tickLine={false} axisLine={false} width={44} />
                  <ChartTooltip
                    content={
                      <ChartTooltipContent
                        formatter={(val) => `${Number(val).toFixed(2)} Mbps`}
                      />
                    }
                  />
                  <Bar
                    dataKey="rxMbps"
                    fill="var(--color-rxMbps)"
                    radius={[3, 3, 0, 0]}
                  />
                  <Bar
                    dataKey="txMbps"
                    fill="var(--color-txMbps)"
                    radius={[3, 3, 0, 0]}
                  />
                </BarChart>
              </ChartContainer>
              <p className="text-[11px] text-muted-foreground tabular-nums">
                5-minute buckets · Peak {peak.toFixed(2)} Mbps
              </p>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              Waiting for a complete five-minute sample.
            </p>
          )}
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  )
}

export function Traffic({
  ports,
  fetchHistory,
}: {
  ports: Counters[]
  fetchHistory: () => Promise<Archive>
}) {
  const uid = useId().replace(/:/g, "")
  const archive = useQuery({
    queryKey: ["port-history"],
    queryFn: fetchHistory,
    refetchInterval: 300000,
    gcTime: 0,
  })
  const [history, set] = useState<Record<string, Point[]>>({})

  useEffect(() => {
    set((prev) => {
      const next = { ...prev }
      const clock = new Date().toLocaleTimeString("en-PH", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
      })
      for (const p of ports) {
        const at = performance.now()
        const list = prev[p.name] ?? []
        const last = list.at(-1)
        if (last && at - last.at < 500) continue
        const scale = last ? 8 / (at - last.at) / 1000 : 0
        const reset =
          !last || p.rx < last.rx || p.tx < last.tx || at - last.at > 45000
        next[p.name] = [
          ...(reset ? [] : list.slice(-59)),
          {
            ...p,
            at,
            time: clock,
            down: reset ? 0 : Number(((p.rx - last.rx) * scale).toFixed(3)),
            up: reset ? 0 : Number(((p.tx - last.tx) * scale).toFixed(3)),
          },
        ]
      }
      return next
    })
  }, [ports])

  return (
    <section
      className={
        ports.length > 1 ? "grid gap-4 @3xl/main:grid-cols-2" : "grid gap-4"
      }
    >
      {ports.map((p) => {
        const list = history[p.name] ?? []
        const last = list.at(-1)
        const chartSeries =
          list.length > 1
            ? list
            : [
                { time: "—", down: 0, up: 0 },
                { time: last?.time ?? "now", down: 0, up: 0 },
              ]
        const rxGrad = `rx-${uid}-${p.name}`
        const txGrad = `tx-${uid}-${p.name}`

        return (
          <Card className="gap-3 py-5 shadow-xs min-w-0" key={p.name}>
            <CardHeader className="px-5">
              <div className="flex items-center gap-2">
                <Activity className="size-4 text-primary" />
                <CardTitle className="text-base font-semibold">
                  {p.name}
                </CardTitle>
                <Badge variant="outline" className="text-[11px] font-normal">
                  Live throughput
                </Badge>
              </div>
              <CardDescription className="flex flex-wrap items-center gap-3 pt-0.5 tabular-nums">
                {list.length > 1 ? (
                  <>
                    <span className="inline-flex items-center gap-1 text-foreground font-medium">
                      <ArrowDownLeft className="size-3.5 text-[var(--chart-1)]" />
                      RX {last!.down.toFixed(2)} Mbps
                    </span>
                    <span className="inline-flex items-center gap-1 text-foreground font-medium">
                      <ArrowUpRight className="size-3.5 text-[var(--chart-2)]" />
                      TX {last!.up.toFixed(2)} Mbps
                    </span>
                  </>
                ) : (
                  <span>Sampling live counters…</span>
                )}
              </CardDescription>
            </CardHeader>
            <CardContent className="px-5 space-y-3">
              <ChartContainer
                config={trafficChartConfig}
                className="h-44 w-full aspect-auto"
              >
                <AreaChart
                  data={chartSeries}
                  margin={{ top: 8, right: 6, left: -18, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id={rxGrad} x1="0" y1="0" x2="0" y2="1">
                      <stop
                        offset="5%"
                        stopColor="var(--color-down)"
                        stopOpacity={0.32}
                      />
                      <stop
                        offset="95%"
                        stopColor="var(--color-down)"
                        stopOpacity={0.02}
                      />
                    </linearGradient>
                    <linearGradient id={txGrad} x1="0" y1="0" x2="0" y2="1">
                      <stop
                        offset="5%"
                        stopColor="var(--color-up)"
                        stopOpacity={0.28}
                      />
                      <stop
                        offset="95%"
                        stopColor="var(--color-up)"
                        stopOpacity={0.02}
                      />
                    </linearGradient>
                  </defs>
                  <CartesianGrid vertical={false} strokeDasharray="3 3" />
                  <XAxis
                    dataKey="time"
                    tickLine={false}
                    axisLine={false}
                    minTickGap={32}
                  />
                  <YAxis
                    tickLine={false}
                    axisLine={false}
                    width={46}
                    tickFormatter={(v) => `${v}`}
                  />
                  <ChartTooltip
                    content={
                      <ChartTooltipContent
                        formatter={(val) => `${Number(val).toFixed(2)} Mbps`}
                      />
                    }
                  />
                  <Area
                    type="monotone"
                    dataKey="down"
                    stroke="var(--color-down)"
                    strokeWidth={2}
                    fill={`url(#${rxGrad})`}
                    isAnimationActive={false}
                  />
                  <Area
                    type="monotone"
                    dataKey="up"
                    stroke="var(--color-up)"
                    strokeWidth={2}
                    fill={`url(#${txGrad})`}
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ChartContainer>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground tabular-nums">
                <div className="flex items-center gap-3">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-full bg-[var(--chart-1)]" />
                    RX {(p.rx / 1e6).toFixed(1)} MB
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-full bg-[var(--chart-2)]" />
                    TX {(p.tx / 1e6).toFixed(1)} MB
                  </span>
                </div>
                <span>60-sample rolling window</span>
              </div>

              {archive.isError ? (
                <p className="text-xs text-muted-foreground">
                  History unavailable
                </p>
              ) : (
                archive.data?.samples && (
                  <ArchiveGraph
                    samples={archive.data.samples.filter(
                      (row) => row.name === p.name
                    )}
                  />
                )
              )}
            </CardContent>
          </Card>
        )
      })}
    </section>
  )
}

export function VmPower({
  send,
}: {
  send: (body: object) => Promise<{ accepted: boolean }>
}) {
  const [action, choose] = useState("")
  const [confirmation, type] = useState("")
  const [state, set] = useState("")
  const [pending, lock] = useState(false)

  return (
    <Card className="gap-4 py-5 shadow-xs border-destructive/25">
      <CardHeader className="px-5">
        <CardTitle className="flex items-center gap-2 text-base">
          <Power className="size-4 text-destructive" />
          Virtual appliance power
        </CardTitle>
        <CardDescription>
          Disconnects all active sessions on this gateway immediately.
        </CardDescription>
      </CardHeader>
      <CardContent className="px-5 space-y-3">
        {!action ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => choose("reboot")}>
              Reboot VM
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={() => choose("shutdown")}
            >
              Shut down VM
            </Button>
          </div>
        ) : (
          <form
            className="space-y-3"
            onSubmit={async (e) => {
              e.preventDefault()
              if (pending || confirmation !== action.toUpperCase()) return
              lock(true)
              set("Requesting " + action + "…")
              try {
                const reply = await send({ action, confirm: confirmation })
                if (!reply.accepted) throw Error("Not accepted")
                const ok = "VM " + action + " accepted. Connection will close."
                set(ok)
                toast.success(ok)
              } catch (e) {
                const msg =
                  e instanceof Error
                    ? e.message
                    : "Check the gateway before retrying."
                set(msg)
                toast.error(msg)
                lock(false)
              }
            }}
          >
            <div className="space-y-1.5 max-w-sm">
              <Label>Type {action.toUpperCase()} to confirm</Label>
              <Input
                autoComplete="off"
                value={confirmation}
                disabled={pending}
                placeholder={action.toUpperCase()}
                onChange={(e) => type(e.target.value)}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="destructive"
                size="sm"
                disabled={pending || confirmation !== action.toUpperCase()}
              >
                Confirm {action}
              </Button>
              <Button
                disabled={pending}
                variant="outline"
                size="sm"
                type="button"
                onClick={() => {
                  choose("")
                  type("")
                  set("")
                }}
              >
                Cancel
              </Button>
            </div>
          </form>
        )}
        {state && (
          <p role="status" className="text-xs text-muted-foreground">
            {state}
          </p>
        )}
      </CardContent>
    </Card>
  )
}

const PERIOD_OPTIONS = [
  { value: "Today", short: "Today" },
  { value: "Week to date", short: "WTD" },
  { value: "Month to date", short: "MTD" },
  { value: "Year to date", short: "YTD" },
] as const

export function OverviewSales({
  query,
  statusSlot,
  audit = [],
  onNavigateAudit,
  onNavigateSales,
}: {
  query: (filter: object) => Promise<Report>
  statusSlot?: ReactNode
  audit?: {
    id: number
    at: number
    actor: string
    detail: string
    client: number | null
  }[]
  onNavigateAudit?: () => void
  onNavigateSales?: () => void
}) {
  const [period, set] = useState("Week to date")
  const [chartMode, setChartMode] = useState<"area" | "bar">("area")
  const today = date()
  const start = Date.parse(
    (period === "Today" ? today : calendarStart(period)) + "T00:00:00+08:00"
  )
  const end = Date.parse(today + "T00:00:00+08:00") + day
  const report = useQuery({
    queryKey: ["overview-sales", period, start, end],
    queryFn: () =>
      query({
        start,
        end,
        client: 0,
        station: 0,
        kind: "Sale",
        channel: "",
        status: "",
        search: "",
        page: 0,
        export: false,
      }),
    refetchInterval: 60000,
    gcTime: 0,
  })
  const data = report.data
  const totals = new Map(
    data?.groups
      ?.filter((g) => g.axis === "date")
      .map((g) => [g.label, g.cents])
  )
  const daily = Array.from({ length: (end - start) / day }, (_, i) => {
    const label = new Date(start + i * day + 28800000)
      .toISOString()
      .slice(0, 10)
    return { label, cents: totals.get(label) ?? 0 }
  })
  const months = new Map<string, number>()
  for (const row of daily) {
    const key = row.label.slice(0, 7)
    months.set(key, (months.get(key) ?? 0) + row.cents)
  }
  const series = (
    period === "Year to date"
      ? Array.from(months, ([label, cents]) => ({ label, cents }))
      : daily
  ).map((s) => ({
    label: s.label,
    axis: formatShortAxis(s.label),
    revenue: Number((s.cents / 100).toFixed(2)),
  }))

  const recentAudit = audit.slice(0, 5)

  return (
    <div className="space-y-4">
      {/* Row 2: 8-col Revenue Chart + 4-col Unified System Status */}
      <div className="grid grid-cols-1 gap-4 @3xl/main:grid-cols-12 items-stretch">
        <Card
          className={
            statusSlot
              ? "@3xl/main:col-span-8 gap-0 py-0 overflow-hidden min-w-0"
              : "@3xl/main:col-span-12 gap-0 py-0 overflow-hidden min-w-0"
          }
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
            <div className="flex items-center gap-2 min-w-0">
              <CalendarCheck className="size-4 text-muted-foreground shrink-0" />
              <h3 className="text-sm font-semibold tracking-tight">Revenue</h3>
              {data && (
                <span className="text-sm font-semibold tabular-nums text-foreground ms-1">
                  {cash(data.gross)}
                </span>
              )}
              {data && (
                <span className="text-xs text-teal-600 dark:text-[#009689] tabular-nums">
                  {data.sales} sales
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <div className="inline-flex items-center rounded-md border border-border bg-muted/40 p-0.5">
                <button
                  type="button"
                  onClick={() => setChartMode("area")}
                  aria-label="Area chart"
                  aria-pressed={chartMode === "area"}
                  title="Area chart"
                  className={
                    chartMode === "area"
                      ? "inline-flex size-6 items-center justify-center rounded-sm bg-background text-foreground shadow-2xs"
                      : "inline-flex size-6 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground"
                  }
                >
                  <AreaChartIcon className="size-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setChartMode("bar")}
                  aria-label="Bar chart"
                  aria-pressed={chartMode === "bar"}
                  title="Bar chart"
                  className={
                    chartMode === "bar"
                      ? "inline-flex size-6 items-center justify-center rounded-sm bg-background text-foreground shadow-2xs"
                      : "inline-flex size-6 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground"
                  }
                >
                  <BarChart3 className="size-3.5" />
                </button>
              </div>
              <Tabs value={period} onValueChange={set}>
                <TabsList aria-label="Revenue period" className="h-7.5">
                  {PERIOD_OPTIONS.map((opt) => (
                    <TabsTrigger
                      key={opt.value}
                      value={opt.value}
                      className="text-xs px-2 h-6"
                    >
                      {opt.short}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
            </div>
          </div>

          <CardContent className="p-4">
            {report.isError ? (
              <Alert variant="destructive">
                <AlertTriangle />
                <AlertTitle>Sales unavailable</AlertTitle>
              </Alert>
            ) : !data ? (
              <Skeleton className="h-[260px] w-full rounded-lg" />
            ) : (
              <RevenueOverview data={series} mode={chartMode} />
            )}
          </CardContent>
        </Card>

        {statusSlot && (
          <div className="@3xl/main:col-span-4 flex flex-col min-w-0">
            {statusSlot}
          </div>
        )}
      </div>

      {/* Row 3: 8-col Recent Sales + 4-col Activity */}
      <div className="grid grid-cols-1 gap-4 @3xl/main:grid-cols-12 items-start">
        <Card className="@3xl/main:col-span-8 gap-0 py-0 overflow-hidden min-w-0">
          <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
            <div className="flex items-center gap-2 min-w-0">
              <Receipt className="size-4 text-muted-foreground shrink-0" />
              <h3 className="text-sm font-semibold tracking-tight">
                Recent Sales
              </h3>
            </div>
            {onNavigateSales && (
              <Button
                variant="ghost"
                size="xs"
                className="text-xs text-muted-foreground hover:text-foreground"
                onClick={onNavigateSales}
              >
                All
              </Button>
            )}
          </div>

          <CardContent className="p-0">
            {!data ? (
              <div className="p-4 space-y-2.5">
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} className="h-9 w-full" />
                ))}
              </div>
            ) : !data.rows.length ? (
              <div className="flex py-10 flex-col items-center justify-center text-center px-4">
                <Receipt className="size-4 text-muted-foreground mb-1.5" />
                <p className="text-xs text-muted-foreground">No sales yet</p>
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/30 hover:bg-muted/30 border-border">
                    <TableHead className="px-4">Client</TableHead>
                    <TableHead>Channel</TableHead>
                    <TableHead>Time</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="px-4 text-right">Amount</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.rows.slice(0, 5).map((row) => {
                    const initials = row.client
                      ? `D${row.client}`
                      : row.channel.slice(0, 2).toUpperCase()
                    return (
                      <TableRow key={row.ref} className="border-border">
                        <TableCell className="px-4">
                          <div className="flex items-center gap-2 min-w-0">
                            <Avatar className="size-7 border border-border shrink-0">
                              <AvatarFallback className="text-[10px] font-semibold">
                                {initials}
                              </AvatarFallback>
                            </Avatar>
                            <span className="text-sm font-medium truncate">
                              {row.client ? `#${row.client}` : row.channel}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {row.channel}
                        </TableCell>
                        <TableCell className="text-xs tabular-nums">
                          {Math.round(row.seconds / 60)}m
                        </TableCell>
                        <TableCell>
                          <span className="inline-flex items-center rounded-full bg-teal-500/10 px-2 py-0.5 text-[11px] font-medium text-teal-600 dark:text-[#009689]">
                            {row.state || "Paid"}
                          </span>
                        </TableCell>
                        <TableCell className="px-4 text-right font-semibold tabular-nums">
                          +{cash(row.cents)}
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        <Card className="@3xl/main:col-span-4 gap-0 py-0 overflow-hidden min-w-0">
          <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
            <div className="flex items-center gap-2 min-w-0">
              <ScrollText className="size-4 text-muted-foreground shrink-0" />
              <h3 className="text-sm font-semibold tracking-tight">Activity</h3>
            </div>
            {onNavigateAudit && (
              <Button
                variant="ghost"
                size="xs"
                className="text-xs text-muted-foreground hover:text-foreground"
                onClick={onNavigateAudit}
              >
                All
              </Button>
            )}
          </div>

          <div className="divide-y divide-border">
            {recentAudit.length === 0 ? (
              <div className="px-4 py-10 text-center text-xs text-muted-foreground">
                No recent events
              </div>
            ) : (
              recentAudit.map((ev) => {
                const lower = `${ev.actor} ${ev.detail}`.toLowerCase()
                const tone =
                  lower.includes("ban") ||
                  lower.includes("revoke") ||
                  lower.includes("fail") ||
                  lower.includes("error")
                    ? { label: "Alert", cls: "bg-destructive/10 text-destructive" }
                    : lower.includes("sale") ||
                        lower.includes("coin") ||
                        lower.includes("voucher")
                      ? {
                          label: "Sale",
                          cls: "bg-teal-500/10 text-teal-600 dark:text-[#009689]",
                        }
                      : lower.includes("login") ||
                          lower.includes("sign") ||
                          lower.includes("owner")
                        ? {
                            label: "Auth",
                            cls: "bg-orange-500/10 text-orange-600 dark:text-orange-400",
                          }
                        : { label: "Sys", cls: "bg-muted text-muted-foreground" }
                return (
                  <div
                    key={ev.id}
                    className="flex items-center justify-between gap-2.5 px-4 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-foreground truncate">
                        {ev.detail}
                      </p>
                      <p className="flex items-center gap-1 text-[11px] text-muted-foreground tabular-nums">
                        <Clock className="size-2.5 shrink-0" />
                        <span>{ev.actor}</span>
                        <span>·</span>
                        <span>{stamp(ev.at)}</span>
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${tone.cls}`}
                    >
                      {tone.label}
                    </span>
                  </div>
                )
              })
            )}
          </div>
        </Card>
      </div>
    </div>
  )
}
