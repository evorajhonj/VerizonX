import { useEffect, useState } from "react"
import { createPortal } from "react-dom"
import { toDataURL } from "qrcode"
import { toast } from "sonner"
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Clock,
  Download,
  Globe,
  KeyRound,
  Plus,
  Printer,
  QrCode,
  Receipt,
  RefreshCw,
  Server,
  Ticket,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react"
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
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
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { useDialogs } from "@/components/confirm-dialog"
import { ConnectedKpiBar } from "@/components/kpi-bar"
import {
  CopyButton,
  EmptyState,
  SectionCard,
  ToggleRow,
} from "@/components/saas-primitives"
import type { Station } from "./Stations"

export type Pass = {
  from_issue?: boolean
  users?: number
  pesos?: number
  id: number
  code: string
  batch: string
  expires: number
  minutes: number
  down?: number
  up?: number
  mb: number
  station: number | null
  points: number
  cap: number
  validity: number
}
export type Business = {
  mcp?: { revision: number; sales: boolean; health: boolean; seen: number }
  ticket?: { revision: number; lines: TicketLine[] }
  operators?: {
    username: string
    label: string
    sales: boolean
    health: boolean
    revision: number
  }[]
  reporters: string[]
  sites: {
    requested?: boolean
    revision?: number
    down?: number
    up?: number
    pending: boolean
    issued: number | null
    approved: number | null
    fingerprint: string
    id: number
    name: string
    version: string
    seen: number
    seq: number
    wan: boolean
    leases: number
  }[]
  down: number
  up: number
  version: number
  keys: {
    id: number
    name: string
    created: number
    scope: string
    seen: number | null
  }[]
  expenses: { at: number; cents: number; memo: string }[]
}
type Reply = { codes?: Pass[]; token?: string }
export type Run = (body: object) => Promise<Reply>

const stamp = (n: number) =>
  new Date(n).toLocaleString("en-PH", { timeZone: "Asia/Manila" })

export function download(file: string, rows: (string | number)[][]) {
  const url = URL.createObjectURL(
    new Blob([rows.map((row) => row.join(",")).join("\r\n")], {
      type: "text/csv",
    })
  )
  const a = document.createElement("a")
  a.download = file
  a.href = url
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 3000)
}

const defaultTicket =
  '<strong style="color:#4924a9;text-align:left">{{heading}}</strong>\n<span style="color:#30304b;text-align:left">{{minutes}} min · {{price}}</span>'

type TicketLine = {
  tag: "strong" | "span" | "em"
  color: string
  align: "left" | "center" | "right"
  text: string
}

function parseTicket(raw: string): TicketLine[] | null {
  const rows = raw.trim().split("\n")
  if (rows.length > 4) return null
  const layout: TicketLine[] = []
  for (const row of rows) {
    const m =
      /^<(strong|span|em) style="color:(#[0-9a-fA-F]{6});text-align:(left|center|right)">([^<>]{1,100})<\/\1>$/.exec(
        row.trim()
      )
    if (
      !m ||
      !m[4].trim() ||
      /[{}]/.test(
        m[4].replace(
          /\{\{(heading|minutes|price|batch|id|points|station)\}\}/g,
          ""
        )
      )
    )
      return null
    layout.push({
      tag: m[1] as TicketLine["tag"],
      color: m[2],
      align: m[3] as TicketLine["align"],
      text: m[4],
    })
  }
  return layout
}

function ticketText(text: string, p: Pass, heading: string) {
  const vars: Record<string, string> = {
    heading,
    minutes: String(p.minutes),
    batch: p.batch,
    price: p.pesos ? "₱" + p.pesos : "WiFi pass",
    id: String(p.id),
    points: String(p.points),
    station: p.station ? "Station #" + p.station : "Any station",
  }
  return text.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? "")
}

function QR({ code }: { code: string }) {
  const [src, set] = useState("")
  useEffect(() => {
    let active = true
    void toDataURL(code, { width: 192, margin: 3 }).then((s) => {
      if (active) set(s)
    })
    return () => {
      active = false
    }
  }, [code])
  return src ? (
    <img src={src} width="96" height="96" alt="Voucher QR" className="rounded" />
  ) : (
    <div className="size-24 rounded bg-muted animate-pulse" />
  )
}

function NumberBox({
  name,
  label,
  value = 0,
  min = 0,
  max = 100000,
}: {
  name: string
  label: string
  value?: number
  min?: number
  max?: number
}) {
  return (
    <div className="space-y-1.5 min-w-0">
      <Label className="text-xs text-muted-foreground">{label}</Label>
      <Input type="number" {...{ min, max, name }} required defaultValue={value} />
    </div>
  )
}

function Exchange({
  clients,
  submit,
  busy,
}: {
  clients: import("./NetworkPanel").NetworkState["clients"]
  submit: (body: object) => Promise<void>
  busy: boolean
}) {
  const [pending, stage] = useState<{
    client: number
    revision: number
    minutes: number
    code: string
  } | null>(null)
  const eligible = clients.filter(
    (c) => c.paused && !c.ban && !c.pauses && c.remaining >= 60000
  )
  const [sourceId, setSourceId] = useState(
    eligible[0] ? String(eligible[0].client) : ""
  )

  return (
    <AccordionItem value="exchange">
      <AccordionTrigger className="hover:no-underline">
        Convert paused balance to voucher
      </AccordionTrigger>
      <AccordionContent className="space-y-3">
        <p className="text-xs text-muted-foreground">
          Unrestricted paused time only, before any pauses are used. Redeemable
          within 24 hours.
        </p>
        {pending ? (
          <div className="space-y-3 rounded-lg border bg-muted/30 p-3.5">
            <p className="text-xs">
              Deduct <strong>{pending.minutes} min</strong> from device #
              {pending.client}? Copy this code before confirming.
            </p>
            <div className="flex items-center gap-2 rounded-md border bg-background px-3 py-2">
              <code className="font-mono text-xs break-all flex-1 select-all">
                {pending.code}
              </code>
              <CopyButton value={pending.code} label="Voucher code copied" />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                disabled={busy}
                onClick={() => void submit({ action: "convert", ...pending })}
              >
                Confirm conversion
              </Button>
              <Button
                size="sm"
                disabled={busy}
                variant="outline"
                onClick={() => stage(null)}
              >
                Cancel
              </Button>
            </div>
          </div>
        ) : eligible.length ? (
          <form
            className="grid gap-3 sm:grid-cols-[2fr_1fr_auto] items-end"
            onSubmit={(e) => {
              e.preventDefault()
              const data = new FormData(e.currentTarget)
              const c = eligible.find(
                (item) => item.client === Number(sourceId || eligible[0].client)
              )
              const minutes = Number(data.get("transfer"))
              if (!c || minutes * 60000 > c.remaining) {
                toast.error("Not enough paused time")
                return
              }
              const code = Array.from(
                crypto.getRandomValues(new Uint8Array(16)),
                (b) => b.toString(16).padStart(2, "0")
              )
                .join("")
                .toUpperCase()
              stage({ client: c.client, revision: c.revision, minutes, code })
            }}
          >
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">
                Paused device
              </Label>
              <Select
                value={sourceId || String(eligible[0].client)}
                onValueChange={setSourceId}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {eligible.map((c) => (
                    <SelectItem key={c.client} value={String(c.client)}>
                      #{c.client} {c.alias} · {Math.floor(c.remaining / 60000)}{" "}
                      min
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Minutes</Label>
              <Input
                name="transfer"
                type="number"
                min={1}
                max={10080}
                required
              />
            </div>
            <Button size="sm" className="h-9" disabled={busy} variant="outline">
              Review
            </Button>
          </form>
        ) : (
          <p className="text-xs text-muted-foreground">
            No eligible paused balances available right now.
          </p>
        )}
      </AccordionContent>
    </AccordionItem>
  )
}

function OperatorRow({
  o,
  busy,
  onSubmit,
  onRemove,
}: {
  o: NonNullable<Business["operators"]>[number]
  busy: boolean
  onSubmit: (label: string, sales: boolean, health: boolean) => void
  onRemove: () => void
}) {
  const [label, setLabel] = useState(o.label)
  const [sales, setSales] = useState(o.sales)
  const [health, setHealth] = useState(o.health)

  return (
    <form
      className="rounded-lg border p-3.5 space-y-3"
      onSubmit={(e) => {
        e.preventDefault()
        onSubmit(label, sales, health)
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Badge variant="outline" className="font-mono">
            {o.username}
          </Badge>
          <span className="text-xs text-muted-foreground">Read-only</span>
        </div>
        <Button
          type="button"
          size="xs"
          variant="ghost"
          className="text-destructive hover:text-destructive"
          disabled={busy}
          onClick={onRemove}
        >
          <Trash2 />
          Remove
        </Button>
      </div>
      <div className="grid gap-3 sm:grid-cols-3 items-end">
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">Display name</Label>
          <Input
            maxLength={48}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            required
          />
        </div>
        <label className="flex items-center gap-2 text-xs h-9 cursor-pointer">
          <Checkbox
            checked={sales}
            onCheckedChange={(v) => setSales(v === true)}
          />
          Sales reports
        </label>
        <label className="flex items-center gap-2 text-xs h-9 cursor-pointer">
          <Checkbox
            checked={health}
            onCheckedChange={(v) => setHealth(v === true)}
          />
          Service health
        </label>
      </div>
      <Button size="xs" disabled={busy}>
        Save permissions
      </Button>
    </form>
  )
}

export function Desk({
  area,
  run,
  biz,
  stations,
  clients,
}: {
  clients: import("./NetworkPanel").NetworkState["clients"]
  area: string
  run: Run
  biz: Business
  stations: Station[]
}) {
  const dialogs = useDialogs()
  const [passes, set] = useState<Pass[]>([])
  const [selected, pick] = useState<number[]>([])
  const [label, title] = useState("VerizonX")
  const [token, secret] = useState("")
  const [busy, lock] = useState(false)
  const [color, tint] = useState("#6141df")
  const [revision, setRevision] = useState(biz.ticket?.revision ?? 0)
  const [alphabet, setAlphabet] = useState("readable")
  const [stationFilter, setStationFilter] = useState("0")
  const [fromIssue, setFromIssue] = useState(false)
  const [keyScope, setKeyScope] = useState("sales")
  const [mcpHealth, setMcpHealth] = useState(Boolean(biz.mcp?.health))
  const [mcpSales, setMcpSales] = useState(Boolean(biz.mcp?.sales))
  const [opSales, setOpSales] = useState(true)
  const [opHealth, setOpHealth] = useState(false)

  // Live Voucher Studio builder state (string-backed for clean numeric editing)
  const [vMinutesRaw, setVMinutesRaw] = useState("60")
  const [vCountRaw, setVCountRaw] = useState("10")
  const [vDaysRaw, setVDaysRaw] = useState("7")
  const [vPesosRaw, setVPesosRaw] = useState("5")
  const [vUsersRaw, setVUsersRaw] = useState("1")
  const [vPrefix, setVPrefix] = useState("")
  const [vLengthRaw, setVLengthRaw] = useState("20")
  const [vMbRaw, setVMbRaw] = useState("0")
  const [vPointsRaw, setVPointsRaw] = useState("0")
  const [vCapRaw, setVCapRaw] = useState("0")
  const [vDownRaw, setVDownRaw] = useState("0")
  const [vUpRaw, setVUpRaw] = useState("0")
  const [vValidityRaw, setVValidityRaw] = useState("0")

  const numOr = (raw: string, fallback = 0) => {
    const n = Number(raw)
    return raw.trim() === "" || !Number.isFinite(n) ? fallback : Math.trunc(n)
  }
  const vMinutes = numOr(vMinutesRaw, 0)
  const vCount = numOr(vCountRaw, 0)
  const vDays = numOr(vDaysRaw, 0)
  const vPesos = numOr(vPesosRaw, 0)
  const vUsers = numOr(vUsersRaw, 1)
  const vLength = numOr(vLengthRaw, 20)
  const vMb = numOr(vMbRaw, 0)
  const vPoints = numOr(vPointsRaw, 0)
  const vCap = numOr(vCapRaw, 0)
  const vDown = numOr(vDownRaw, 0)
  const vUp = numOr(vUpRaw, 0)
  const vValidity = numOr(vValidityRaw, 0)

  const published = biz.ticket?.lines
    .map(
      (t) =>
        "<" +
        t.tag +
        ' style="color:' +
        t.color +
        ";text-align:" +
        t.align +
        '">' +
        t.text +
        "</" +
        t.tag +
        ">"
    )
    .join("\n")
  const [source, design] = useState(() => {
    if (published && parseTicket(published)) return published
    try {
      const raw = localStorage.getItem("vx.ticket.v1")
      if (raw && raw.length <= 800 && parseTicket(raw)) return raw
    } catch {
      /* ignore */
    }
    return defaultTicket
  })
  const lines = parseTicket(source)
  const chosen = passes.filter((c) => selected.includes(c.id))

  async function submit(body: object, customMsg?: string) {
    if (busy) return
    lock(true)
    secret("")
    try {
      const r = await run(body)
      if (r.codes) {
        set(r.codes)
        pick(r.codes.map((v) => v.id))
      }
      if (r.token) secret(r.token)
      toast.success(
        customMsg ??
          (r.codes
            ? "Batch created — export CSV before leaving"
            : "Changes saved")
      )
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      lock(false)
    }
  }

  async function reopen(file: File) {
    if (busy) return
    lock(true)
    try {
      if (file.size > 16384)
        throw Error("Choose one exported batch (up to 50 vouchers).")
      const [header, ...rows] = (await file.text()).trim().split(/\r?\n/)
      if (
        header !==
          "id,code,minutes,batch,expires_ms,MB,points,face_value_pesos" ||
        !rows.length ||
        rows.length > 50
      )
        throw Error("Choose an original VerizonX voucher CSV.")
      const batch = rows[0].split(",")[3]
      const entries = rows.map((row) => {
        const parts = row.split(",")
        const id = Number(parts[0])
        if (
          parts.length !== 8 ||
          !Number.isSafeInteger(id) ||
          id < 1 ||
          !/^[A-Z0-9][A-Z0-9-]{15,31}$/.test(parts[1]) ||
          parts[3] !== batch ||
          !/^[A-F0-9]{16}$/.test(batch)
        )
          throw Error("Invalid or mixed voucher batch.")
        return [id, parts[1]]
      })
      const { codes = [] } = await run({ action: "reprint", batch, entries })
      set(codes)
      pick(codes.map((v) => v.id))
      toast.success(
        `${codes.length} of ${rows.length} unused vouchers verified for reprint`
      )
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      lock(false)
    }
  }

  const tokenBanner = token ? (
    <Alert>
      <KeyRound />
      <AlertTitle>Copy secret once — keep private</AlertTitle>
      <AlertDescription className="w-full space-y-2 mt-1">
        <div className="flex items-center gap-2 rounded-md border bg-background px-3 py-2 w-full">
          <code className="font-mono text-xs break-all flex-1 select-all">
            {token}
          </code>
          <CopyButton value={token} label="Secret token copied" />
        </div>
        <Button size="xs" variant="outline" onClick={() => secret("")}>
          Dismiss token
        </Button>
      </AlertDescription>
    </Alert>
  ) : null

  const tickets = (rows: Pass[]) => (
    <div className="grid gap-3 sm:grid-cols-2">
      {rows.map((c) => (
        <article
          key={c.id}
          className="rounded-xl border-2 bg-card p-3.5 space-y-2.5 break-inside-avoid shadow-xs"
          style={{ borderColor: color }}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 grow break-all">
              {lines?.map(({ tag: Tag, color: lineColor, align, text }, i) => (
                <Tag
                  key={i}
                  style={{ color: lineColor, textAlign: align, display: "block" }}
                >
                  {ticketText(text, c, label)}
                </Tag>
              ))}
            </div>
            <div className="print:hidden flex items-center gap-1">
              <CopyButton value={c.code} label="Voucher code copied" />
              <Checkbox
                aria-label={"Select #" + c.id}
                checked={selected.includes(c.id)}
                onCheckedChange={(v) =>
                  pick(
                    v === true
                      ? [...selected, c.id]
                      : selected.filter((id) => id !== c.id)
                  )
                }
              />
            </div>
          </div>
          <div className="flex items-center gap-3">
            <QR code={c.code} />
            <div className="text-xs space-y-0.5 min-w-0">
              <strong className="text-sm block">
                {c.minutes} min{c.pesos ? ` · ₱${c.pesos}` : ""}
              </strong>
              <p className="text-muted-foreground">
                {c.mb ? c.mb + " MB · " : ""}
                {c.points} pts ·{" "}
                {c.station ? "Station #" + c.station : "Any station"}
              </p>
              {(c.users ?? 1) > 1 && (
                <p className="text-muted-foreground">
                  {c.users} customers · once each
                </p>
              )}
              {(!!c.down || !!c.up) && (
                <p className="text-muted-foreground">
                  ↓ {c.down || "auto"} · ↑ {c.up || "auto"} kbit/s
                </p>
              )}
              {!!c.validity && (
                <p className="text-muted-foreground">
                  {c.validity} h from {c.from_issue ? "issue" : "redemption"}
                </p>
              )}
              <p className="text-[11px] text-muted-foreground">
                Redeem by {stamp(c.expires)}
              </p>
            </div>
          </div>
          <div className="rounded-md bg-muted/50 px-2.5 py-1.5 font-mono text-xs break-all text-center font-semibold tracking-wider">
            {c.code}
          </div>
        </article>
      ))}
    </div>
  )

  if (area === "Vouchers") {
    const sampleCore =
      alphabet === "hex"
        ? "A7F3C91E4B80D2569A1F3E7B"
        : alphabet === "letters"
          ? "KMPQRTWXYBCHJNPQRTVWXYZK"
          : "7K9M2P4X8Q3N6W5R9H2T4V8J"
    const cleanPrefix = vPrefix.trim().toUpperCase()
    const bodyLen = Math.max(4, vLength - cleanPrefix.length)
    const sampleCode = (cleanPrefix + sampleCore.slice(0, bodyLen)).slice(
      0,
      Math.max(16, vLength)
    )
    const selectedStationName =
      stationFilter === "0"
        ? "Any station"
        : stations.find((s) => String(s.id) === stationFilter)?.name ??
          `Station #${stationFilter}`

    const VOUCHER_PRESETS = [
      {
        label: "1 Hr · ₱5",
        apply: () => {
          setVMinutesRaw("60")
          setVPesosRaw("5")
          setVDaysRaw("7")
          setVUsersRaw("1")
          setVValidityRaw("0")
        },
      },
      {
        label: "3 Hr · ₱10",
        apply: () => {
          setVMinutesRaw("180")
          setVPesosRaw("10")
          setVDaysRaw("7")
          setVUsersRaw("1")
          setVValidityRaw("0")
        },
      },
      {
        label: "24 Hr Pass · ₱25",
        apply: () => {
          setVMinutesRaw("1440")
          setVPesosRaw("25")
          setVDaysRaw("30")
          setVUsersRaw("1")
          setVValidityRaw("24")
        },
      },
      {
        label: "Event 5-User",
        apply: () => {
          setVMinutesRaw("120")
          setVPesosRaw("0")
          setVDaysRaw("3")
          setVUsersRaw("5")
          setVPrefix("EVENT-")
          setVValidityRaw("0")
        },
      },
    ]

    return (
      <div className="space-y-4">
        {tokenBanner}
        {!passes.length ? (
          <div className="grid gap-4 @3xl/main:grid-cols-12 items-start">
            <div className="@3xl/main:col-span-8 space-y-4 min-w-0">
              <SectionCard
                title="Create Vouchers"
                action={
                  <div className="flex flex-wrap items-center gap-1.5">
                    {VOUCHER_PRESETS.map((preset) => (
                      <Button
                        key={preset.label}
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={preset.apply}
                      >
                        {preset.label}
                      </Button>
                    ))}
                  </div>
                }
              >
                <form
                  className="space-y-4"
                  onSubmit={(e) => {
                    e.preventDefault()
                    const f = new FormData(e.currentTarget)
                    const codes = String(f.get("imports") ?? "")
                      .split(/\s+/)
                      .filter(Boolean)
                    const finalCount = codes.length || vCount
                    if (vMinutes < 1 || vMinutes > 10080) {
                      toast.error("Minutes must be between 1 and 10,080")
                      return
                    }
                    if (finalCount < 1 || finalCount > 50) {
                      toast.error("Quantity must be between 1 and 50")
                      return
                    }
                    if (vDays < 1 || vDays > 365) {
                      toast.error("Expiry days must be between 1 and 365")
                      return
                    }
                    if (vLength < 16 || vLength > 24) {
                      toast.error("Code length must be between 16 and 24")
                      return
                    }
                    void submit({
                      action: "batch",
                      options: {
                        from_issue: fromIssue,
                        users: Math.max(1, vUsers),
                        alphabet,
                        pesos: Math.max(0, vPesos),
                        prefix: vPrefix,
                        minutes: vMinutes,
                        count: finalCount,
                        length: vLength,
                        days: vDays,
                        mb: Math.max(0, vMb),
                        down: Math.max(0, vDown),
                        up: Math.max(0, vUp),
                        validity: Math.max(0, vValidity),
                        cap: Math.max(0, vCap),
                        points: Math.max(0, vPoints),
                        station: Number(stationFilter) || null,
                        codes,
                      },
                    })
                  }}
                >
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    <div className="space-y-1.5 min-w-0">
                      <Label className="text-xs text-muted-foreground">
                        Minutes
                      </Label>
                      <Input
                        type="number"
                        name="minutes"
                        min={1}
                        max={10080}
                        required
                        value={vMinutesRaw}
                        onChange={(e) => setVMinutesRaw(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5 min-w-0">
                      <Label className="text-xs text-muted-foreground">
                        Qty (1–50)
                      </Label>
                      <Input
                        type="number"
                        name="count"
                        min={1}
                        max={50}
                        required
                        value={vCountRaw}
                        onChange={(e) => setVCountRaw(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5 min-w-0">
                      <Label className="text-xs text-muted-foreground">
                        Price (₱)
                      </Label>
                      <Input
                        type="number"
                        name="pesos"
                        min={0}
                        max={100000}
                        required
                        value={vPesosRaw}
                        onChange={(e) => setVPesosRaw(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5 min-w-0">
                      <Label className="text-xs text-muted-foreground">
                        Expires (days)
                      </Label>
                      <Input
                        type="number"
                        name="days"
                        min={1}
                        max={365}
                        required
                        value={vDaysRaw}
                        onChange={(e) => setVDaysRaw(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5 min-w-0">
                      <Label className="text-xs text-muted-foreground">
                        Prefix
                      </Label>
                      <Input
                        name="prefix"
                        maxLength={8}
                        pattern="[a-zA-Z0-9][a-zA-Z0-9-]*"
                        placeholder="WIFI-"
                        value={vPrefix}
                        onChange={(e) => setVPrefix(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5 min-w-0">
                      <Label className="text-xs text-muted-foreground">
                        Station
                      </Label>
                      <Select
                        value={stationFilter}
                        onValueChange={setStationFilter}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="0">Any station</SelectItem>
                          {stations
                            .filter((s) => s.enabled)
                            .map((s) => (
                              <SelectItem key={s.id} value={String(s.id)}>
                                {s.name}
                              </SelectItem>
                            ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <Accordion type="single" collapsible>
                    <AccordionItem
                      value="advanced"
                      className="rounded-lg border border-border px-3.5"
                    >
                      <AccordionTrigger className="py-2.5 text-xs font-medium text-muted-foreground hover:text-foreground hover:no-underline">
                        Advanced options (speed, limits, format, import)
                      </AccordionTrigger>
                      <AccordionContent className="space-y-3.5 pb-3.5">
                        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                          <div className="space-y-1.5 min-w-0">
                            <Label className="text-xs text-muted-foreground">
                              Users / code
                            </Label>
                            <Input
                              type="number"
                              name="users"
                              min={1}
                              max={16}
                              required
                              value={vUsersRaw}
                              onChange={(e) => setVUsersRaw(e.target.value)}
                            />
                          </div>
                          <div className="space-y-1.5 min-w-0">
                            <Label className="text-xs text-muted-foreground">
                              Alphabet
                            </Label>
                            <Select value={alphabet} onValueChange={setAlphabet}>
                              <SelectTrigger>
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="readable">Readable</SelectItem>
                                <SelectItem value="letters">Letters</SelectItem>
                                <SelectItem value="hex">Hex</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                          <div className="space-y-1.5 min-w-0">
                            <Label className="text-xs text-muted-foreground">
                              Length (16–24)
                            </Label>
                            <Input
                              type="number"
                              name="length"
                              min={16}
                              max={24}
                              required
                              value={vLengthRaw}
                              onChange={(e) => setVLengthRaw(e.target.value)}
                            />
                          </div>
                          <div className="space-y-1.5 min-w-0">
                            <Label className="text-xs text-muted-foreground">
                              Data (MB)
                            </Label>
                            <Input
                              type="number"
                              name="mb"
                              min={0}
                              max={1000000}
                              required
                              value={vMbRaw}
                              onChange={(e) => setVMbRaw(e.target.value)}
                            />
                          </div>
                          <div className="space-y-1.5 min-w-0">
                            <Label className="text-xs text-muted-foreground">
                              Points
                            </Label>
                            <Input
                              type="number"
                              name="points"
                              min={0}
                              max={100000}
                              required
                              value={vPointsRaw}
                              onChange={(e) => setVPointsRaw(e.target.value)}
                            />
                          </div>
                          <div className="space-y-1.5 min-w-0">
                            <Label className="text-xs text-muted-foreground">
                              Max pauses
                            </Label>
                            <Input
                              type="number"
                              name="cap"
                              min={0}
                              max={100}
                              required
                              value={vCapRaw}
                              onChange={(e) => setVCapRaw(e.target.value)}
                            />
                          </div>
                          <div className="space-y-1.5 min-w-0">
                            <Label className="text-xs text-muted-foreground">
                              Down (kbps)
                            </Label>
                            <Input
                              type="number"
                              name="down"
                              min={0}
                              max={100000}
                              required
                              value={vDownRaw}
                              onChange={(e) => setVDownRaw(e.target.value)}
                            />
                          </div>
                          <div className="space-y-1.5 min-w-0">
                            <Label className="text-xs text-muted-foreground">
                              Up (kbps)
                            </Label>
                            <Input
                              type="number"
                              name="up"
                              min={0}
                              max={100000}
                              required
                              value={vUpRaw}
                              onChange={(e) => setVUpRaw(e.target.value)}
                            />
                          </div>
                          <div className="space-y-1.5 min-w-0">
                            <Label className="text-xs text-muted-foreground">
                              Validity (hrs)
                            </Label>
                            <Input
                              type="number"
                              name="validity"
                              min={0}
                              max={8760}
                              required
                              value={vValidityRaw}
                              onChange={(e) => setVValidityRaw(e.target.value)}
                            />
                          </div>
                        </div>

                        <ToggleRow
                          id="vx-from-issue"
                          title="Start validity at issue"
                          checked={fromIssue}
                          onCheckedChange={setFromIssue}
                        />

                        <div className="space-y-1.5">
                          <Label className="text-xs text-muted-foreground">
                            Import custom codes (optional, 1 per line)
                          </Label>
                          <Textarea
                            name="imports"
                            rows={2}
                            className="font-mono text-xs"
                            placeholder="16–32 chars, up to 50 codes"
                          />
                        </div>
                      </AccordionContent>
                    </AccordionItem>
                  </Accordion>

                  <Button size="sm" disabled={busy}>
                    <Ticket />
                    Create {vCount} voucher{vCount === 1 ? "" : "s"}
                  </Button>
                </form>
              </SectionCard>

              <SectionCard title="Reprint & Convert">
                <Accordion type="multiple">
                  <AccordionItem value="reprint">
                    <AccordionTrigger className="hover:no-underline text-sm">
                      Reprint from CSV
                    </AccordionTrigger>
                    <AccordionContent>
                      <Input
                        type="file"
                        accept=".csv,text/csv"
                        disabled={busy}
                        onChange={(e) => {
                          const file = e.target.files?.[0]
                          e.target.value = ""
                          if (file) void reopen(file)
                        }}
                      />
                    </AccordionContent>
                  </AccordionItem>
                  <Exchange clients={clients} submit={submit} busy={busy} />
                </Accordion>
              </SectionCard>
            </div>

            {/* Live Ticket Preview (right 4 cols) */}
            <div className="@3xl/main:col-span-4 @3xl/main:sticky @3xl/main:top-20">
              <Card className="gap-0 py-0 overflow-hidden">
                <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
                  <h3 className="text-sm font-semibold">Preview</h3>
                  <Badge variant="outline" className="text-[10px]">
                    {vCount} × ₱{vPesos} = ₱{(vCount * vPesos).toLocaleString("en-PH")}
                  </Badge>
                </div>
                <CardContent className="p-4 space-y-3">
                  <div className="rounded-xl border border-dashed border-foreground/25 bg-muted/20 p-3.5 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-medium text-muted-foreground">
                          {label || "VerizonX"}
                        </p>
                        <p className="text-xl font-bold tracking-tight tabular-nums">
                          {vMinutes}m{vPesos > 0 ? ` · ₱${vPesos}` : ""}
                        </p>
                      </div>
                      <Badge variant="secondary" className="text-[10px]">
                        {selectedStationName}
                      </Badge>
                    </div>

                    <div className="flex items-center gap-3">
                      <div className="flex size-14 shrink-0 items-center justify-center rounded-lg border bg-background">
                        <QrCode className="size-9 opacity-85" />
                      </div>
                      <div className="text-[11px] text-muted-foreground space-y-0.5 min-w-0">
                        <p>{vMb ? `${vMb} MB` : "Unlimited data"}</p>
                        <p>{vUsers > 1 ? `${vUsers} users` : "Single use"}</p>
                        <p>
                          {vValidity > 0
                            ? `${vValidity}h valid`
                            : `${vDays}d expiry`}
                        </p>
                      </div>
                    </div>

                    <div className="rounded-md border bg-background px-2.5 py-1.5 text-center font-mono text-xs font-semibold tracking-wider break-all">
                      {sampleCode}
                    </div>
                  </div>
                </CardContent>
              </Card>
            </div>
          </div>
        ) : (
          <SectionCard
            title={`Print & export batch (${passes.length} vouchers)`}
            description="Only hashes are stored on the gateway. Export your CSV before closing."
            action={
              <div className="flex flex-wrap gap-1.5">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    pick(
                      selected.length === passes.length
                        ? []
                        : passes.map((v) => v.id)
                    )
                  }
                >
                  {selected.length === passes.length
                    ? "Clear selection"
                    : "Select all"}
                </Button>
                <Button
                  size="sm"
                  disabled={!chosen.length || !lines}
                  onClick={() => window.print()}
                >
                  <Printer />
                  Print ({chosen.length})
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!chosen.length}
                  onClick={() => {
                    download("vouchers.csv", [
                      [
                        "id",
                        "code",
                        "minutes",
                        "batch",
                        "expires_ms",
                        "MB",
                        "points",
                        "face_value_pesos",
                      ],
                      ...chosen.map((c) => [
                        c.id,
                        c.code,
                        c.minutes,
                        c.batch,
                        c.expires,
                        c.mb,
                        c.points,
                        c.pesos ?? 0,
                      ]),
                    ])
                    toast.success("Exported vouchers.csv")
                  }}
                >
                  <Download />
                  Export CSV
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    if (
                      await dialogs.confirm({
                        title: "Discard visible voucher codes?",
                        description:
                          "Only hashed digests remain in SQLite. Make sure you exported the CSV if you need reprints.",
                        confirmLabel: "Hide batch",
                        destructive: true,
                      })
                    ) {
                      set([])
                    }
                  }}
                >
                  Hide batch
                </Button>
              </div>
            }
          >
            <div className="grid sm:grid-cols-[2fr_auto] gap-3 items-end">
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">
                  Print heading
                </Label>
                <Input
                  maxLength={32}
                  value={label}
                  onChange={(e) => title(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">
                  Border ink
                </Label>
                <input
                  className="h-9 w-16 rounded-md border cursor-pointer"
                  type="color"
                  value={color}
                  onChange={(e) => tint(e.target.value)}
                />
              </div>
            </div>

            <Accordion type="single" collapsible>
              <AccordionItem value="tpl" className="border-b-0">
                <AccordionTrigger className="py-2 text-xs text-muted-foreground hover:no-underline">
                  Customize voucher print template
                </AccordionTrigger>
                <AccordionContent className="space-y-3">
                  <p className="text-xs text-muted-foreground">
                    Up to 4 lines. Variables: heading, minutes, price, batch,
                    id, points, station.
                  </p>
                  <Textarea
                    name="template"
                    className="font-mono text-xs"
                    rows={4}
                    maxLength={800}
                    spellCheck={false}
                    value={source}
                    onChange={(e) => design(e.target.value)}
                  />
                  {!lines && (
                    <Alert variant="destructive">
                      <AlertTriangle />
                      <AlertDescription>
                        Invalid ticket layout. Use strong, em, or span with hex
                        color, alignment, and supported fields.
                      </AlertDescription>
                    </Alert>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="xs"
                      disabled={busy || !lines}
                      onClick={async () => {
                        if (!lines || busy) return
                        lock(true)
                        try {
                          await run({ action: "ticket", revision, lines })
                          setRevision(revision + 1)
                          toast.success("Template published to gateway")
                        } catch (error) {
                          toast.error((error as Error).message)
                        } finally {
                          lock(false)
                        }
                      }}
                    >
                      Publish template
                    </Button>
                    {published && (
                      <Button
                        size="xs"
                        variant="outline"
                        disabled={busy}
                        onClick={() => {
                          design(published)
                          setRevision(biz.ticket!.revision)
                        }}
                      >
                        Load published
                      </Button>
                    )}
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={!lines}
                      onClick={() => {
                        try {
                          localStorage.setItem("vx.ticket.v1", source)
                          toast.success("Template saved in browser")
                        } catch {
                          toast.error("Browser storage unavailable")
                        }
                      }}
                    >
                      Save locally
                    </Button>
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => design(defaultTicket)}
                    >
                      Restore default
                    </Button>
                  </div>
                </AccordionContent>
              </AccordionItem>
            </Accordion>

            {tickets(passes)}
            {createPortal(
              <div id="voucher-print">
                <style>
                  {
                    "#voucher-print{display:none}@media print{body>*:not(#voucher-print){display:none!important}#voucher-print{display:block}#voucher-print>div{display:grid;grid-template-columns:1fr 1fr}}"
                  }
                </style>
                {tickets(chosen)}
              </div>,
              document.body
            )}
          </SectionCard>
        )}
      </div>
    )
  }

  if (area === "Network") {
    return (
      <SectionCard
        title="Shared bandwidth pool"
        description="16,384–100,000 kbps · 0 = off"
      >
        <form
          key={biz.version}
          className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] items-end"
          onSubmit={(e) => {
            e.preventDefault()
            const f = new FormData(e.currentTarget)
            void submit(
              {
                action: "pool",
                down: Number(f.get("down")),
                up: Number(f.get("up")),
                version: biz.version,
              },
              "Shared pool limits saved"
            )
          }}
        >
          <NumberBox name="down" label="Download (kbps)" value={biz.down} />
          <NumberBox name="up" label="Upload (kbps)" value={biz.up} />
          <Button size="sm" className="h-9" disabled={busy}>
            Save limits
          </Button>
        </form>
      </SectionCard>
    )
  }

  if (area === "Sales") {
    return (
      <div className="space-y-4">
        <SectionCard title="Log expense">
          <form
            className="grid gap-3 sm:grid-cols-[2fr_1fr_auto] items-end"
            onSubmit={async (e) => {
              e.preventDefault()
              const form = e.currentTarget
              const f = new FormData(form)
              const memo = String(f.get("memo"))
              const amount = Number(f.get("amount"))
              if (
                await dialogs.confirm({
                  title: `Record ₱${amount.toFixed(2)} expense?`,
                  description: `Log "${memo}" in the gateway expense ledger.`,
                  confirmLabel: "Record expense",
                })
              ) {
                await submit(
                  {
                    action: "expense",
                    request: crypto.randomUUID(),
                    memo,
                    cents: Math.round(amount * 100),
                  },
                  "Expense recorded"
                )
                form.reset()
              }
            }}
          >
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">
                Expense description
              </Label>
              <Input
                name="memo"
                required
                maxLength={100}
                placeholder="e.g. Monthly fiber uplink"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">
                Amount (PHP)
              </Label>
              <Input
                name="amount"
                required
                type="number"
                step=".01"
                min=".01"
                placeholder="0.00"
              />
            </div>
            <Button size="sm" className="h-9" disabled={busy}>
              <Plus />
              Record expense
            </Button>
          </form>
        </SectionCard>

        <SectionCard title="Expense ledger">
          {!biz.expenses.length ? (
            <EmptyState
              icon={Receipt}
              title="No expenses recorded"
              description="Operating expenses logged above will appear in this table."
            />
          ) : (
            <div className="rounded-lg border overflow-hidden">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/35 hover:bg-muted/35">
                    <TableHead>Timestamp</TableHead>
                    <TableHead>Description</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {biz.expenses.map((v, i) => (
                    <TableRow key={i}>
                      <TableCell className="text-xs text-muted-foreground tabular-nums">
                        {stamp(v.at)}
                      </TableCell>
                      <TableCell className="font-medium whitespace-normal">
                        {v.memo}
                      </TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">
                        ₱{(v.cents / 100).toFixed(2)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </SectionCard>
      </div>
    )
  }

  if (area === "Stations") {
    return (
      <div className="space-y-4">
        {tokenBanner}
        <div className="grid gap-4 @3xl/main:grid-cols-2">
          {stations
            .filter((s) => s.id > 1)
            .map((s) => (
              <Card key={s.id} className="gap-4 py-5 shadow-xs">
                <CardHeader className="px-5">
                  <CardTitle className="text-base">{s.name}</CardTitle>
                  <CardDescription className="tabular-nums">
                    ₱{(s.commission / 100).toFixed(2)} seller commission earned
                  </CardDescription>
                  <CardAction>
                    <Badge variant={s.paired ? "default" : "secondary"}>
                      {s.paired ? "Paired reader" : "Simulated"}
                    </Badge>
                  </CardAction>
                </CardHeader>
                <CardContent className="px-5 space-y-4">
                  <form
                    key={s.multiplier + ":" + s.share}
                    className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] items-end"
                    onSubmit={(e) => {
                      e.preventDefault()
                      const f = new FormData(e.currentTarget)
                      void submit(
                        {
                          action: "terms",
                          station: s.id,
                          multiplier: Number(f.get("multiplier")),
                          share: Number(f.get("share")),
                        },
                        "Station terms saved"
                      )
                    }}
                  >
                    <NumberBox
                      name="multiplier"
                      label="Time multiplier (%)"
                      min={25}
                      max={400}
                      value={s.multiplier}
                    />
                    <NumberBox
                      name="share"
                      label="Seller share (%)"
                      max={100}
                      value={s.share}
                    />
                    <Button size="sm" className="h-9" disabled={busy}>
                      Save
                    </Button>
                  </form>

                  <div className="rounded-lg border bg-muted/25 p-3 space-y-2.5 text-xs">
                    <p className="text-muted-foreground">
                      {s.paired
                        ? s.heartbeat
                          ? "Last contact " + stamp(s.heartbeat)
                          : "Waiting for reader heartbeat"
                        : "Running with local simulated reader"}
                    </p>
                    {!s.paired && s.discovery && (
                      <div className="rounded-md border bg-background p-2.5 space-y-2">
                        <p className="font-mono break-all">
                          Discovered: {s.discovery.board} ·{" "}
                          {s.discovery.firmware} · {s.discovery.port}
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <Button
                            size="xs"
                            disabled={busy || s.busy}
                            onClick={async () => {
                              const fp = (
                                await dialogs.prompt({
                                  title: `Approve reader for ${s.name}`,
                                  label: "Reader fingerprint",
                                  placeholder: "Enter fingerprint from reader",
                                  confirmLabel: "Approve reader",
                                })
                              )
                                ?.trim()
                                .toLowerCase()
                              if (!fp) return
                              if (fp === s.discovery?.fingerprint) {
                                void submit(
                                  {
                                    action: "bind",
                                    station: s.id,
                                    fingerprint: fp,
                                  },
                                  "Reader bound"
                                )
                              } else {
                                toast.error("Fingerprint mismatch")
                              }
                            }}
                          >
                            Approve reader
                          </Button>
                          <Button
                            size="xs"
                            variant="outline"
                            disabled={busy || s.busy}
                            onClick={() =>
                              submit(
                                { action: "pair", station: s.id, enable: false },
                                "Discovery rejected"
                              )
                            }
                          >
                            Reject
                          </Button>
                        </div>
                      </div>
                    )}
                    <div className="flex flex-wrap gap-2">
                      {!s.paired && (
                        <Button
                          size="xs"
                          variant="outline"
                          disabled={busy || s.busy}
                          onClick={() =>
                            submit(
                              { action: "discover", station: s.id },
                              "Generated 5-minute discovery key"
                            )
                          }
                        >
                          New discovery key · 5 min
                        </Button>
                      )}
                      <Button
                        size="xs"
                        variant={s.paired ? "destructive" : "outline"}
                        disabled={busy || s.busy}
                        onClick={async () => {
                          if (
                            await dialogs.confirm({
                              title: `${s.paired ? "Revoke" : "Enable"} reader pairing for ${s.name}?`,
                              description: s.paired
                                ? "The hardware reader will be disconnected until re-paired."
                                : "Generate a pairing token to connect a hardware satellite reader.",
                              confirmLabel: s.paired
                                ? "Revoke reader"
                                : "Pair reader",
                              destructive: s.paired,
                            })
                          ) {
                            void submit({
                              action: "pair",
                              station: s.id,
                              enable: !s.paired,
                            })
                          }
                        }}
                      >
                        {s.paired ? "Revoke reader" : "Pair reader"}
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
        </div>
      </div>
    )
  }

  if (area === "Fleet") {
    const onlineSites = biz.sites.filter(
      (s) => s.seen && Date.now() - s.seen <= 90000 && s.wan
    ).length
    const pendingSites = biz.sites.filter((s) => s.pending).length
    const fleetLeases = biz.sites.reduce((sum, s) => sum + (s.leases || 0), 0)

    return (
      <div className="space-y-4">
        <ConnectedKpiBar
          items={[
            {
              id: "sites",
              label: "Sites",
              icon: Server,
              value: biz.sites.length,
              delta: "Linked",
              deltaTone: "neutral",
            },
            {
              id: "online",
              label: "Online",
              icon: CheckCircle2,
              value: `${onlineSites}/${biz.sites.length}`,
              delta: "WAN up",
              deltaTone: "positive",
            },
            {
              id: "pending",
              label: "Pending",
              icon: Clock,
              value: pendingSites,
              delta: pendingSites ? "Approve key" : "Verified",
              deltaTone: pendingSites ? "negative" : "positive",
            },
            {
              id: "leases",
              label: "Leases",
              icon: Users,
              value: fleetLeases,
              delta: "Fleet total",
              deltaTone: "positive",
            },
          ]}
        />
        {tokenBanner}
        <SectionCard title="Register Gateway">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const form = e.currentTarget
              void submit(
                { action: "site", name: new FormData(form).get("site") },
                "Gateway site registered"
              )
              form.reset()
            }}
            className="flex flex-wrap gap-2"
          >
            <Input
              required
              name="site"
              maxLength={48}
              placeholder="New branch or site name…"
              className="flex-1 min-w-52"
            />
            <Button size="sm" className="h-9" disabled={busy}>
              <Plus />
              Register gateway
            </Button>
          </form>
        </SectionCard>

        {!biz.sites.length ? (
          <EmptyState
            icon={Globe}
            title="No remote gateways registered"
            description="Register a satellite gateway above to monitor multi-site health and sync policies."
          />
        ) : (
          <div className="grid gap-4 @3xl/main:grid-cols-2">
            {biz.sites.map((s) => {
              const online = s.seen && Date.now() - s.seen <= 90000 && s.wan
              return (
                <Card key={s.id} className="gap-4 py-5 shadow-xs">
                  <CardHeader className="px-5">
                    <CardTitle className="text-base">{s.name}</CardTitle>
                    <CardDescription>
                      {s.pending
                        ? s.requested
                          ? "Join requested"
                          : "Pending approval"
                        : s.approved
                          ? "Approved · " + stamp(s.approved)
                          : "Legacy key"}
                    </CardDescription>
                    <CardAction>
                      <Badge
                        variant={
                          online
                            ? "default"
                            : s.pending
                              ? "secondary"
                              : "outline"
                        }
                      >
                        {s.seen
                          ? Date.now() - s.seen > 90000
                            ? "Stale"
                            : s.wan
                              ? "Online"
                              : "WAN down"
                          : "Waiting"}
                      </Badge>
                    </CardAction>
                  </CardHeader>
                  <CardContent className="px-5 space-y-4">
                    <div className="rounded-lg border bg-muted/25 p-3 text-xs space-y-1">
                      {!s.pending && (
                        <div className="flex items-center justify-between gap-2">
                          <code className="font-mono break-all">
                            {s.fingerprint}
                          </code>
                          <CopyButton
                            value={s.fingerprint}
                            label="Fingerprint copied"
                          />
                        </div>
                      )}
                      {s.seen ? (
                        <p className="text-muted-foreground tabular-nums">
                          v{s.version} · {s.leases} leases · last seen{" "}
                          {stamp(s.seen)} (#{s.seq})
                        </p>
                      ) : (
                        <p className="text-muted-foreground">
                          Waiting for first gateway telemetry report.
                        </p>
                      )}
                      {s.pending && s.issued && (
                        <p className="text-amber-600 dark:text-amber-400">
                          Approve before {stamp(s.issued + 900000)} PHT
                        </p>
                      )}
                    </div>

                    {!s.pending && s.approved != null && (
                      <form
                        className="grid gap-2.5 sm:grid-cols-[1fr_1fr_auto] items-end"
                        key={s.revision}
                        onSubmit={(e) => {
                          e.preventDefault()
                          const data = new FormData(e.currentTarget)
                          void submit(
                            {
                              action: "distribute",
                              id: s.id,
                              fingerprint: s.fingerprint,
                              revision: s.revision ?? 0,
                              down: Number(data.get("down")),
                              up: Number(data.get("up")),
                            },
                            `Pool profile queued for ${s.name}`
                          )
                        }}
                      >
                        <div className="space-y-1">
                          <Label className="text-xs text-muted-foreground">
                            Pool down (kbps)
                          </Label>
                          <Input
                            name="down"
                            type="number"
                            required
                            min={0}
                            max={100000}
                            defaultValue={s.down ?? 0}
                          />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs text-muted-foreground">
                            Pool up (kbps)
                          </Label>
                          <Input
                            name="up"
                            type="number"
                            required
                            min={0}
                            max={100000}
                            defaultValue={s.up ?? 0}
                          />
                        </div>
                        <Button size="sm" className="h-9" disabled={busy}>
                          Publish
                        </Button>
                      </form>
                    )}

                    <div className="flex flex-wrap gap-2 pt-2 border-t">
                      {s.pending && (
                        <Button
                          size="xs"
                          disabled={busy}
                          onClick={async () => {
                            const fp = (
                              await dialogs.prompt({
                                title: `Approve ${s.name}`,
                                description:
                                  "Enter the first 24 hex characters of the key SHA-256 from the target gateway.",
                                label: "24-char SHA-256 prefix",
                                maxLength: 24,
                                confirmLabel: "Approve key",
                              })
                            )
                              ?.trim()
                              .toLowerCase()
                            if (!fp) return
                            if (
                              !/^[a-f0-9]{24}$/.test(fp) ||
                              fp !== s.fingerprint
                            ) {
                              toast.error("Fingerprint mismatch")
                              return
                            }
                            void submit(
                              { action: "approve", id: s.id, fingerprint: fp },
                              `Approved ${s.name}`
                            )
                          }}
                        >
                          Approve key
                        </Button>
                      )}
                      <Button
                        size="xs"
                        variant="outline"
                        disabled={busy}
                        onClick={async () => {
                          if (
                            await dialogs.confirm({
                              title: `Rotate key for ${s.name}?`,
                              description:
                                "Invalidates the current key and clears existing reports.",
                              confirmLabel: "Rotate key",
                              destructive: true,
                            })
                          ) {
                            void submit(
                              {
                                action: "rotate",
                                id: s.id,
                                fingerprint: s.fingerprint,
                              },
                              "Gateway key rotated"
                            )
                          }
                        }}
                      >
                        <RefreshCw />
                        Rotate key
                      </Button>
                      <Button
                        size="xs"
                        variant="ghost"
                        className="text-destructive hover:text-destructive ml-auto"
                        disabled={busy}
                        onClick={async () => {
                          if (
                            await dialogs.confirm({
                              title: `Remove ${s.name}?`,
                              description:
                                "Revokes this gateway site permanently.",
                              confirmLabel: "Remove site",
                              destructive: true,
                            })
                          ) {
                            void submit(
                              { action: "remove", id: s.id },
                              `Removed ${s.name}`
                            )
                          }
                        }}
                      >
                        <Trash2 />
                        Remove
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              )
            })}
          </div>
        )}
      </div>
    )
  }

  /* area === "System" */
  return (
    <div className="space-y-4">
      {tokenBanner}

      {biz.mcp && (
        <SectionCard
          title="AI reports · MCP endpoint"
          description={`/api/v2/mcp · Read-only · ${biz.mcp.seen ? "Last request " + stamp(biz.mcp.seen) : "No requests yet"}`}
          action={
            <Badge
              variant={biz.mcp.sales || biz.mcp.health ? "default" : "secondary"}
            >
              <Bot className="size-3" />
              {biz.mcp.sales || biz.mcp.health ? "Enabled" : "Off"}
            </Badge>
          }
        >
          <form
            className="space-y-3"
            key={biz.mcp.revision}
            onSubmit={async (e) => {
              e.preventDefault()
              if (
                await dialogs.confirm({
                  title: "Replace MCP key?",
                  description:
                    "Generating updated MCP access replaces the key and revokes prior tokens.",
                  confirmLabel: "Update access",
                })
              ) {
                void submit(
                  {
                    action: "mcp",
                    revision: biz.mcp?.revision,
                    sales: mcpSales,
                    health: mcpHealth,
                  },
                  "MCP access updated"
                )
              }
            }}
          >
            <div className="grid sm:grid-cols-2 gap-2.5">
              <ToggleRow
                id="vx-mcp-health"
                title="Service health"
                description="Expose WAN, DNS, and active session counts"
                checked={mcpHealth}
                onCheckedChange={setMcpHealth}
              />
              <ToggleRow
                id="vx-mcp-sales"
                title="Daily sales"
                description="Expose read-only daily revenue summaries"
                checked={mcpSales}
                onCheckedChange={setMcpSales}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={busy}>
                Update MCP access
              </Button>
              {(biz.mcp.sales || biz.mcp.health) && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    setMcpSales(false)
                    setMcpHealth(false)
                    void submit(
                      {
                        action: "mcp",
                        revision: biz.mcp?.revision,
                        sales: false,
                        health: false,
                      },
                      "MCP endpoint disabled"
                    )
                  }}
                >
                  Stop MCP
                </Button>
              )}
            </div>
          </form>
        </SectionCard>
      )}

      <SectionCard
        title="Read-only report operators"
        description="Dedicated staff accounts limited to sales and/or health dashboards."
      >
        <form
          className="space-y-3 rounded-lg border bg-muted/20 p-4"
          onSubmit={(e) => {
            e.preventDefault()
            const form = e.currentTarget
            const f = new FormData(form)
            void submit(
              {
                action: "reporter",
                username: f.get("username"),
                password: f.get("password"),
                permissions: {
                  label: f.get("label"),
                  sales: opSales,
                  health: opHealth,
                },
              },
              "Report operator added"
            )
            form.reset()
          }}
        >
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Username</Label>
              <Input name="username" maxLength={32} required autoComplete="off" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">
                Display name
              </Label>
              <Input name="label" maxLength={48} required />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">
                Password (15+ chars)
              </Label>
              <Input
                type="password"
                minLength={15}
                maxLength={128}
                required
                autoComplete="new-password"
                name="password"
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <Checkbox
                checked={opSales}
                onCheckedChange={(v) => setOpSales(v === true)}
              />
              Sales reports
            </label>
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <Checkbox
                checked={opHealth}
                onCheckedChange={(v) => setOpHealth(v === true)}
              />
              Service health
            </label>
            <Button size="sm" disabled={busy} className="ml-auto">
              <UserPlus />
              Add operator
            </Button>
          </div>
        </form>

        {(biz.operators ?? []).length > 0 && (
          <div className="space-y-2.5">
            {(biz.operators ?? []).map((o) => (
              <OperatorRow
                key={o.username + ":" + o.revision}
                o={o}
                busy={busy}
                onSubmit={async (lbl, sls, hlth) => {
                  if (
                    await dialogs.confirm({
                      title: `Update permissions for ${o.username}?`,
                      description:
                        "Saving permission changes signs out this operator immediately.",
                      confirmLabel: "Save permissions",
                    })
                  ) {
                    void submit(
                      {
                        action: "profile",
                        username: o.username,
                        revision: o.revision,
                        permissions: { label: lbl, sales: sls, health: hlth },
                      },
                      "Operator permissions updated"
                    )
                  }
                }}
                onRemove={async () => {
                  if (
                    await dialogs.confirm({
                      title: `Remove operator ${o.username}?`,
                      description:
                        "Revokes dashboard access for this account permanently.",
                      confirmLabel: "Remove operator",
                      destructive: true,
                    })
                  ) {
                    void submit(
                      { action: "disable", username: o.username },
                      "Operator removed"
                    )
                  }
                }}
              />
            ))}
          </div>
        )}
      </SectionCard>

      <SectionCard
        title="Read-only API reporting keys"
        description="Scoped bearer tokens for external analytics scripts and dashboards."
      >
        <form
          className="grid gap-2.5 sm:grid-cols-[2fr_1fr_auto] items-end"
          onSubmit={(e) => {
            e.preventDefault()
            const form = e.currentTarget
            void submit(
              {
                action: "key",
                name: new FormData(form).get("name"),
                scope: keyScope,
              },
              "API key created — copy it above"
            )
            form.reset()
          }}
        >
          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">Key label</Label>
            <Input
              required
              name="name"
              maxLength={36}
              placeholder="e.g. Nightly BI export"
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">Scope</Label>
            <Select value={keyScope} onValueChange={setKeyScope}>
              <SelectTrigger aria-label="Reporting access">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="sales">Sales only</SelectItem>
                <SelectItem value="health">Health only</SelectItem>
                <SelectItem value="summary">Sales and health</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Button size="sm" className="h-9" disabled={busy}>
            <KeyRound />
            Create key
          </Button>
        </form>

        {biz.keys.length > 0 ? (
          <div className="rounded-lg border overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/35 hover:bg-muted/35">
                  <TableHead>Name</TableHead>
                  <TableHead>Scope</TableHead>
                  <TableHead>Activity</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {biz.keys.map((k) => (
                  <TableRow key={k.id}>
                    <TableCell className="font-medium">{k.name}</TableCell>
                    <TableCell>
                      <Badge variant="outline">{k.scope}</Badge>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      Created {stamp(k.created)} ·{" "}
                      {k.seen ? "Last used " + stamp(k.seen) : "Unused"}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        size="xs"
                        variant="outline"
                        disabled={busy}
                        onClick={async () => {
                          if (
                            await dialogs.confirm({
                              title: `Revoke key "${k.name}"?`,
                              description:
                                "Clients using this token will lose access immediately.",
                              confirmLabel: "Revoke key",
                              destructive: true,
                            })
                          ) {
                            void submit(
                              { action: "revoke", id: k.id },
                              "API key revoked"
                            )
                          }
                        }}
                      >
                        Revoke
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            No API reporting keys created yet.
          </p>
        )}
      </SectionCard>
    </div>
  )
}
