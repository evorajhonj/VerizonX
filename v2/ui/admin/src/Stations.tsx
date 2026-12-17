import { useState, type FormEvent } from "react"
import { toast } from "sonner"
import {
  AlertTriangle,
  CheckCircle2,
  Coins,
  Plus,
  Radio,
  Server,
  Trash2,
  Wallet,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { Alert, AlertDescription } from "@/components/ui/alert"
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
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useDialogs } from "@/components/confirm-dialog"
import { ConnectedKpiBar } from "@/components/kpi-bar"
import { SectionCard, ToggleRow } from "@/components/saas-primitives"

type Till = {
  seller: string
  location: string
  revision: number
  total: number
  collected: number
  cash: number
  history: {
    id: number
    at: number
    cents: number
    seller: string
    location: string
    note: string
  }[]
}

const money = (cents: number) => "₱" + (cents / 100).toFixed(2)
const stamp = (n: number) =>
  new Date(n).toLocaleString("en-PH", { timeZone: "Asia/Manila" })

function Register({
  s,
  box,
  busy,
  change,
}: {
  s: Station
  box: Till
  busy: boolean
  change: (body: object, msg?: string) => Promise<boolean | undefined>
}) {
  const dialogs = useDialogs()
  const blocked = busy || s.busy
  const locked = blocked || (box.revision > 0 && box.cash > 0)
  const profile = { station: s.id, revision: box.revision }

  return (
    <div className="space-y-4 text-sm">
      <div className="grid grid-cols-2 gap-2.5">
        <div className="rounded-lg border bg-muted/25 p-3">
          <p className="text-xs text-muted-foreground">Expected in box</p>
          <p className="text-lg font-semibold tabular-nums mt-0.5">
            {money(box.cash)}
          </p>
        </div>
        <div className="rounded-lg border bg-muted/25 p-3">
          <p className="text-xs text-muted-foreground">Total collected</p>
          <p className="text-lg font-semibold tabular-nums mt-0.5">
            {money(box.collected)}
          </p>
        </div>
      </div>

      <form
        className="space-y-2.5 rounded-lg border p-3"
        onSubmit={async (e) => {
          e.preventDefault()
          const form = e.currentTarget
          const note = String(new FormData(form).get("note")).trim()
          if (!note || blocked || !box.cash) return
          const ok = await dialogs.confirm({
            title: `Record ${money(box.cash)} collected from ${s.name}?`,
            description:
              "Includes saved deposits and does not change sales or customer credit.",
            confirmLabel: "Record collection",
          })
          if (!ok) return
          if (
            await change(
              {
                ...profile,
                action: "collect",
                note,
                expected: box.cash,
                total: box.total,
              },
              "Collection recorded"
            )
          ) {
            form.reset()
          }
        }}
      >
        <div className="space-y-1.5">
          <Label className="text-xs text-muted-foreground">
            Collection note
          </Label>
          <Input
            name="note"
            maxLength={64}
            required
            placeholder="Shift or receipt reference"
          />
        </div>
        <Button size="sm" disabled={blocked || !box.cash}>
          Record collection
        </Button>
      </form>

      <form
        key={box.revision}
        className="space-y-2.5 rounded-lg border p-3"
        onSubmit={(e) => {
          e.preventDefault()
          const d = new FormData(e.currentTarget)
          if (!locked) {
            void change(
              {
                ...profile,
                action: "profile",
                seller: d.get("seller"),
                location: d.get("location"),
              },
              "Seller profile saved"
            )
          }
        }}
      >
        <p className="text-xs font-medium">Seller &amp; location</p>
        {box.revision > 0 && box.cash > 0 && (
          <p className="text-xs text-muted-foreground">
            Record the pending collection before reassigning seller/location.
          </p>
        )}
        <div className="grid sm:grid-cols-2 gap-2.5">
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Seller</Label>
            <Input
              name="seller"
              disabled={locked}
              required
              maxLength={64}
              defaultValue={box.seller}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Location</Label>
            <Input
              name="location"
              disabled={locked}
              required
              maxLength={64}
              defaultValue={box.location}
            />
          </div>
        </div>
        <Button size="sm" disabled={locked} variant="outline">
          Save profile
        </Button>
      </form>

      {box.history.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-muted-foreground">
            Recent collections ({box.history.length})
          </p>
          <div className="divide-y rounded-lg border max-h-40 overflow-y-auto text-xs">
            {box.history.map((r) => (
              <div key={r.id} className="px-3 py-2 space-y-0.5">
                <div className="flex justify-between font-medium">
                  <span>
                    {money(r.cents)} · #{r.id}
                  </span>
                  <span className="text-muted-foreground tabular-nums">
                    {stamp(r.at)}
                  </span>
                </div>
                <p className="text-muted-foreground">
                  {r.seller} · {r.location} — {r.note}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

type Tier = {
  pulses: number
  minutes: number | null
  points: number | null
  note: string
}

function LocalRates({
  s,
  rows,
  busy,
  change,
}: {
  s: Station
  rows: Station[]
  busy: boolean
  change: (body: object, msg?: string) => Promise<boolean | undefined>
}) {
  const dialogs = useDialogs()
  const [draft, update] = useState<Tier[]>(s.overrides || [])
  const [counts, setCounts] = useState<number[]>(s.counts || [1, 5, 10])
  const enabled = counts.filter((n) => n > 0)
  const invalid =
    s.id > 1 &&
    (!enabled.length ||
      enabled.length !== new Set(enabled).size ||
      counts.some((n) => !Number.isInteger(n) || n < 0 || n > 32))

  function patch(pulses: number, changes: Partial<Tier>) {
    const current = draft.find((t) => t.pulses === pulses) || {
      pulses,
      minutes: null,
      points: null,
      note: "",
    }
    update([...draft.filter((t) => t.pulses !== pulses), { ...current, ...changes }])
  }

  return (
    <form
      className="space-y-3 text-sm"
      onSubmit={async (e) => {
        e.preventDefault()
        if (invalid || busy || s.busy) return
        const ok = await dialogs.confirm({
          title: `Publish local rates for ${s.name}?`,
          description: "Deposits already saved keep their original terms.",
          confirmLabel: "Publish rates",
        })
        if (ok) {
          void change(
            {
              action: "rates",
              station: s.id,
              revision: s.rate_revision,
              tiers: draft,
              counts: s.id > 1 ? counts : undefined,
            },
            "Local rates published"
          )
        }
      }}
    >
      <p className="text-xs text-muted-foreground">
        Blank fields use global rates. Promotions apply before the{" "}
        {s.multiplier}% time multiplier.
      </p>

      <div className="space-y-1.5">
        <Label className="text-xs text-muted-foreground">Copy a rate set</Label>
        <Select
          value=""
          onValueChange={(val) => {
            if (!val) return
            const src = rows.find((t) => t.id === Number(val))
            update(src?.overrides || [])
            setCounts(src?.counts || [1, 5, 10])
          }}
        >
          <SelectTrigger>
            <SelectValue placeholder="Choose source…" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="0">Global defaults</SelectItem>
            {rows.map((t) => (
              <SelectItem key={t.id} value={String(t.id)}>
                {t.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {s.id > 1 && (
        <fieldset className="grid grid-cols-3 gap-2 rounded-lg border p-3">
          <legend className="text-xs font-medium px-1">
            Remote pulses (0 disables)
          </legend>
          {[1, 5, 10].map((p, i) => (
            <div key={p} className="space-y-1">
              <Label className="text-xs text-muted-foreground">
                {s.faces && !s.faces[p]
                  ? "Ch " + p
                  : "₱" + (s.faces?.[p] ?? p)}
              </Label>
              <Input
                name={"raw-" + p}
                type="number"
                min={0}
                max={32}
                required
                value={Number.isNaN(counts[i]) ? "" : counts[i]}
                onChange={(e) =>
                  setCounts(
                    counts.map((n, j) => (i === j ? e.target.valueAsNumber : n))
                  )
                }
              />
            </div>
          ))}
          {invalid && (
            <p role="alert" className="col-span-3 text-xs text-destructive">
              Use distinct counts from 1 to 32 for at least one coin.
            </p>
          )}
        </fieldset>
      )}

      <div className="space-y-2.5">
        {[1, 5, 10].map((p) => {
          const tier = draft.find((t) => t.pulses === p)
          return (
            <div
              key={p}
              className="grid grid-cols-2 gap-2 rounded-lg border p-3"
            >
              <div className="col-span-2 text-xs font-semibold">
                {s.faces && !s.faces[p]
                  ? "Off · channel " + p
                  : "₱" + (s.faces?.[p] ?? p)}
              </div>
              {(["minutes", "points"] as const).map((k) => (
                <div key={k} className="space-y-1">
                  <Label className="text-xs text-muted-foreground">
                    {k === "minutes" ? "Minutes" : "Points"}
                  </Label>
                  <Input
                    type="number"
                    name={k + "-" + p}
                    min={k === "minutes" ? 1 : 0}
                    max={k === "minutes" ? 10080 : 100000}
                    placeholder="Default"
                    value={tier?.[k] ?? ""}
                    onChange={(e) =>
                      patch(p, {
                        [k]: e.target.value ? Number(e.target.value) : null,
                      })
                    }
                  />
                </div>
              ))}
              <div className="col-span-2 space-y-1">
                <Label className="text-xs text-muted-foreground">
                  Portal note
                </Label>
                <Input
                  name={"note-" + p}
                  value={tier?.note || ""}
                  maxLength={64}
                  onChange={(e) => patch(p, { note: e.target.value })}
                />
              </div>
            </div>
          )
        })}
      </div>

      <Button size="sm" disabled={invalid || busy || s.busy}>
        Publish local rates
      </Button>
    </form>
  )
}

type Details = {
  revision: number
  description: string
  vlan: number | null
  brand: string
  notice: string
  accent: string
}

function StationDetails({
  station: s,
  details: d,
  busy,
  change,
}: {
  station: Station
  details: Details
  busy: boolean
  change: (body: object, msg?: string) => Promise<boolean | undefined>
}) {
  const [draft, set] = useState(d)
  const [name, rename] = useState(s.name)

  return (
    <form
      className="space-y-3 text-sm"
      onSubmit={(e) => {
        e.preventDefault()
        if (!busy && !s.busy) {
          void change(
            { action: "details", station: s.id, name, settings: draft },
            "Station details saved"
          )
        }
      }}
    >
      <div className="grid sm:grid-cols-2 gap-2.5">
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">Station name</Label>
          <Input
            name="stationName"
            value={name}
            onChange={(e) => rename(e.target.value)}
            required
            maxLength={32}
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">Reserve VLAN</Label>
          <Input
            type="number"
            name="stationVlan"
            min={2}
            max={4094}
            placeholder="Optional"
            value={draft.vlan ?? ""}
            onChange={(e) =>
              set({
                ...draft,
                vlan: e.target.value ? Number(e.target.value) : null,
              })
            }
          />
        </div>
        <div className="space-y-1 sm:col-span-2">
          <Label className="text-xs text-muted-foreground">
            Internal description
          </Label>
          <Input
            name="description"
            maxLength={120}
            value={draft.description}
            onChange={(e) => set({ ...draft, description: e.target.value })}
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">Portal name</Label>
          <Input
            name="brand"
            maxLength={24}
            value={draft.brand}
            onChange={(e) => set({ ...draft, brand: e.target.value })}
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">Announcement</Label>
          <Input
            name="notice"
            maxLength={120}
            value={draft.notice}
            onChange={(e) => set({ ...draft, notice: e.target.value })}
          />
        </div>
      </div>

      <div className="flex flex-wrap gap-2.5 items-center">
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          Accent
          <input
            type="color"
            className="h-8 w-10 rounded border cursor-pointer"
            value={draft.accent || "#6138e8"}
            onChange={(e) => set({ ...draft, accent: e.target.value })}
          />
        </label>
        <Button
          type="button"
          size="xs"
          variant="outline"
          onClick={() => set({ ...draft, accent: "", notice: "", brand: "" })}
        >
          Use global theme
        </Button>
      </div>

      <div
        className="rounded-lg border p-3 text-xs break-all"
        style={{
          borderLeftWidth: 4,
          borderLeftColor: draft.accent || "#6138e8",
        }}
      >
        <strong className="block">{draft.brand || "Global portal name"}</strong>
        <p className="text-muted-foreground">
          {draft.notice || "Global announcement"}
        </p>
      </div>

      {draft.vlan === 15 && (
        <Alert variant="destructive">
          <AlertTriangle />
          <AlertDescription>
            VLAN 15 is reserved for management. Choose another VLAN.
          </AlertDescription>
        </Alert>
      )}

      <Button
        size="sm"
        disabled={busy || s.busy || !name.trim() || draft.vlan === 15}
      >
        Save station details
      </Button>
    </form>
  )
}

export type Station = {
  faces?: Record<number, number>
  discovery?: {
    board: string
    firmware: string
    port: string
    fingerprint: string
  }
  offline?: boolean
  hardware?: {
    board: string
    firmware: string
    interface: string
    uptime: number
    observed: number
  }
  counts?: number[]
  details?: Details
  overrides?: Tier[]
  rate_revision?: number
  register?: Till
  paired: boolean
  heartbeat: number
  commission: number
  multiplier: number
  share: number
  id: number
  name: string
  enabled: boolean
  busy: boolean
  lease: string | null
  cents: number
  pending: number
  sales: number
}

type Props = {
  locked: boolean
  rows: Station[]
  held: boolean
  write: (path: string, body: object) => Promise<void>
}

export function Stations({ locked, rows, held, write }: Props) {
  const dialogs = useDialogs()
  const [name, setName] = useState("")
  const [busy, lock] = useState(false)

  async function change(body: object, msg = "Station updated") {
    if (busy) return
    lock(true)
    try {
      await write("stations", body)
      toast.success(msg)
      return true
    } catch (error) {
      toast.error((error as Error).message)
      return false
    } finally {
      lock(false)
    }
  }

  async function create(e: FormEvent) {
    e.preventDefault()
    if (await change({ action: "create", name }, `Added station "${name}"`))
      setName("")
  }

  const readyCount = rows.filter((s) => s.enabled && !s.offline).length
  const busyCount = rows.filter((s) => s.busy).length
  const expectedBoxCents = rows.reduce(
    (sum, s) => sum + (s.register?.cash ?? 0),
    0
  )
  const collectedCents = rows.reduce(
    (sum, s) => sum + (s.register?.collected ?? 0),
    0
  )
  const totalSales = rows.reduce((sum, s) => sum + s.sales, 0)

  return (
    <div className="space-y-4">
      <ConnectedKpiBar
        items={[
          {
            id: "total",
            label: "Stations",
            icon: Server,
            value: rows.length,
            delta: `${rows.filter((s) => s.paired).length} paired`,
            deltaTone: "neutral",
          },
          {
            id: "ready",
            label: "Ready",
            icon: CheckCircle2,
            value: `${readyCount}/${rows.length}`,
            delta: busyCount ? `${busyCount} busy` : "All idle",
            deltaTone: "positive",
          },
          {
            id: "cash",
            label: "In Boxes",
            icon: Coins,
            value: money(expectedBoxCents),
            delta: "Uncollected",
            deltaTone: expectedBoxCents > 0 ? "positive" : "neutral",
          },
          {
            id: "collected",
            label: "Collected",
            icon: Wallet,
            value: money(collectedCents),
            delta: `${totalSales} sales`,
            deltaTone: "positive",
          },
        ]}
      />

      <SectionCard title="Controls">
        <ToggleRow
          id="vx-station-lock"
          title="Lock station while active or paused"
          checked={locked}
          disabled={busy}
          onCheckedChange={async (value) => {
            lock(true)
            try {
              await write("controls", { action: "switching", locked: value })
              toast.success("Switching policy saved")
            } catch (err) {
              toast.error((err as Error).message)
            } finally {
              lock(false)
            }
          }}
        />
        <form className="flex gap-2 flex-wrap" onSubmit={create}>
          <Input
            className="flex-1 min-w-52"
            aria-label="Station name"
            placeholder="Station name…"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            maxLength={32}
          />
          <Button size="sm" className="h-9" disabled={busy || rows.length >= 16}>
            <Plus />
            Add station
          </Button>
        </form>
      </SectionCard>

      <div className="grid @3xl/main:grid-cols-2 gap-4 items-start">
        {rows.map((s) => {
          const status = !s.enabled
            ? "Disabled"
            : s.offline
              ? "Offline"
              : s.busy
                ? "Reserved"
                : "Ready"
          return (
            <Card key={s.id} className="gap-4 py-5 shadow-xs">
              <CardHeader className="px-5">
                <div className="flex items-center gap-2 min-w-0">
                  <Server className="size-4 text-primary shrink-0" />
                  <CardTitle className="text-base truncate">
                    #{s.id} {s.name}
                  </CardTitle>
                </div>
                <CardDescription className="tabular-nums">
                  ₱{(s.cents / 100).toFixed(2)} settled · {s.sales} sales · ₱
                  {(s.pending / 100).toFixed(2)} saved
                </CardDescription>
                <CardAction>
                  <span
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium",
                      status === "Ready"
                        ? "bg-teal-500/10 text-teal-600 dark:text-[#009689]"
                        : status === "Reserved"
                          ? "bg-orange-500/10 text-orange-600 dark:text-orange-400"
                          : status === "Offline"
                            ? "bg-destructive/10 text-destructive"
                            : "bg-muted text-muted-foreground"
                    )}
                  >
                    <span
                      className={cn(
                        "size-1.5 rounded-full shrink-0 bg-current",
                        status === "Reserved" && "animate-pulse"
                      )}
                    />
                    {status}
                  </span>
                </CardAction>
              </CardHeader>

              <CardContent className="px-5 space-y-4">
                {s.hardware && (
                  <div className="rounded-lg border bg-muted/25 px-3 py-2 text-xs space-y-0.5">
                    <p className="font-medium">
                      {s.hardware.board} · {s.hardware.interface} · fw{" "}
                      {s.hardware.firmware}
                    </p>
                    <p className="text-muted-foreground tabular-nums">
                      Uptime {Math.floor(s.hardware.uptime / 3600)}h{" "}
                      {Math.floor(s.hardware.uptime / 60) % 60}m · seen{" "}
                      {new Date(s.hardware.observed).toLocaleTimeString()}
                    </p>
                  </div>
                )}

                {s.id === 1 ? (
                  <div className="flex items-center gap-2 rounded-lg border border-dashed px-3 py-2 text-xs text-muted-foreground">
                    <Radio className="size-3.5" />
                    Main station pulses are managed in the Reader section.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-3 gap-2">
                      {[1, 5, 10].map((pulses) => (
                        <Button
                          key={pulses}
                          size="sm"
                          variant={s.lease ? "default" : "outline"}
                          disabled={
                            busy ||
                            held ||
                            !s.lease ||
                            s.paired ||
                            (!!s.faces && !s.faces[pulses])
                          }
                          onClick={() =>
                            change(
                              {
                                action: "pulse",
                                station: s.id,
                                lease: s.lease,
                                event: crypto.randomUUID(),
                                pulses,
                              },
                              `Injected ₱${s.faces?.[pulses] ?? pulses} to ${s.name}`
                            )
                          }
                        >
                          {s.faces && !s.faces[pulses]
                            ? "Off"
                            : "₱" + (s.faces?.[pulses] ?? pulses)}
                        </Button>
                      ))}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="xs"
                        variant="outline"
                        disabled={busy || s.busy || s.pending > 0}
                        onClick={() =>
                          change(
                            {
                              action: "toggle",
                              station: s.id,
                              enabled: !s.enabled,
                            },
                            s.enabled ? "Station disabled" : "Station enabled"
                          )
                        }
                      >
                        {s.enabled ? "Disable station" : "Enable station"}
                      </Button>
                      {!s.enabled && !s.paired && (
                        <Button
                          size="xs"
                          variant="outline"
                          className="text-destructive hover:text-destructive"
                          disabled={busy || !!s.register?.cash}
                          onClick={async () => {
                            if (
                              await dialogs.confirm({
                                title: `Retire ${s.name}?`,
                                description:
                                  "The station will be retired while keeping all financial history intact.",
                                confirmLabel: "Retire station",
                                destructive: true,
                              })
                            ) {
                              void change(
                                { action: "retire", station: s.id },
                                "Station retired"
                              )
                            }
                          }}
                        >
                          <Trash2 />
                          Retire
                        </Button>
                      )}
                    </div>
                  </div>
                )}

                {(s.register || s.rate_revision !== undefined || s.details) && (
                  <Tabs
                    defaultValue={
                      s.register
                        ? "register"
                        : s.rate_revision !== undefined
                          ? "rates"
                          : "details"
                    }
                    className="pt-1"
                  >
                    <TabsList className="w-full">
                      {s.register && (
                        <TabsTrigger value="register">Register</TabsTrigger>
                      )}
                      {s.rate_revision !== undefined && (
                        <TabsTrigger value="rates">Local Rates</TabsTrigger>
                      )}
                      {s.details && (
                        <TabsTrigger value="details">Details</TabsTrigger>
                      )}
                    </TabsList>
                    {s.register && (
                      <TabsContent value="register" className="pt-2">
                        <Register
                          s={s}
                          box={s.register}
                          change={change}
                          busy={busy}
                        />
                      </TabsContent>
                    )}
                    {s.rate_revision !== undefined && (
                      <TabsContent value="rates" className="pt-2">
                        <LocalRates
                          key={s.rate_revision}
                          rows={rows}
                          s={s}
                          change={change}
                          busy={busy}
                        />
                      </TabsContent>
                    )}
                    {s.details && (
                      <TabsContent value="details" className="pt-2">
                        <StationDetails
                          station={s}
                          details={s.details}
                          key={"details" + s.details.revision}
                          busy={busy}
                          change={change}
                        />
                      </TabsContent>
                    )}
                  </Tabs>
                )}
              </CardContent>
            </Card>
          )
        })}
      </div>
    </div>
  )
}
