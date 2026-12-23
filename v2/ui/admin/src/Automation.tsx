import { useState } from "react"
import { toast } from "sonner"
import { AlertTriangle, RotateCcw } from "lucide-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { useDialogs } from "@/components/confirm-dialog"
import { SectionCard, ToggleRow } from "@/components/saas-primitives"

type SetLine = "off" | "dtr" | "txd"
export type SerialConfig = {
  port: string
  promax?: boolean
  baud: number
  version: number
  billing?: boolean
  output?: SetLine
  invert?: boolean
}

export function SerialPort({
  saved,
  ports,
  active,
  send,
  adapters = {},
  managed,
  gate,
  fault,
}: {
  managed?: boolean
  gate?: boolean | null
  fault?: string
  adapters?: Record<string, string>
  saved: SerialConfig
  ports: string[]
  active?: string
  send: (v: SerialConfig) => Promise<void>
}) {
  const [busy, lock] = useState(false)
  const [port, setPort] = useState(saved.port)
  const [promax, setPromax] = useState(!!saved.promax)
  const [baud, setBaud] = useState(String(saved.baud))
  const [billing, setBilling] = useState(!!managed && !!saved.billing)
  const [line, setLine] = useState<SetLine>(saved.output ?? "off")
  const [invert, setInvert] = useState(Boolean(saved.invert))
  const output = billing && port !== "auto" ? line : "off"

  return (
    <SectionCard
      title="Serial Reader"
      action={
        <Badge variant={active && !fault ? "default" : "secondary"}>
          {fault
            ? "Fault"
            : active
              ? "Connected · " + active
              : "No active reader"}
        </Badge>
      }
    >
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault()
          if (busy) return
          lock(true)
          try {
            await send({
              version: saved.version,
              port,
              baud: promax ? 9600 : Number(baud), promax,
              ...(managed
                ? { billing, output, invert: output !== "off" && invert }
                : {}),
            })
            toast.success("Serial reader settings saved")
          } catch (error) {
            toast.error((error as Error).message)
          } finally {
            lock(false)
          }
        }}
      >
        <div className="grid gap-3.5 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">
              USB-TTL port
            </Label>
            <Select
              value={port}
              onValueChange={(v) => {
                setPort(v)
                setLine("off")
              }}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="auto">Auto · single reader</SelectItem>
                {saved.port !== "auto" && !ports.includes(saved.port) && (
                  <SelectItem disabled value={saved.port}>
                    {saved.port} · missing
                  </SelectItem>
                )}
                {ports.map((p) => (
                  <SelectItem value={p} key={p}>
                    {adapters[p] ? adapters[p] + " · " : ""}
                    {p}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">Baud rate</Label>
            <Select disabled={promax} value={promax ? "9600" : baud} onValueChange={setBaud}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[300, 600, 1200, 2400, 4800, 9600].map((n) => (
                  <SelectItem key={n} value={String(n)}>
                    {n} bps
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" checked={promax} onChange={e => setPromax(e.target.checked)} />
            <span>Allan 1239 PROMAX / CP2102 · 9600 8N1
              <span className="block text-xs text-muted-foreground">Zero bytes only · 40 ms debounce · 350 ms gap. With standard mapping and faces, ₱20 earns twice the ₱10 rate.</span>
            </span>
          </label>
          {managed && (
            <>
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">
                  RXD mode
                </Label>
                <Select
                  value={billing ? "billing" : "bench"}
                  onValueChange={(v) => {
                    setBilling(v === "billing")
                    setLine("off")
                  }}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="bench">
                      Calibration · no credit
                    </SelectItem>
                    <SelectItem value="billing">
                      Main slot · credit pulses
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">
                  SET control
                </Label>
                <Select
                  disabled={!billing || port === "auto"}
                  value={output}
                  onValueChange={(v) => setLine(v as SetLine)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="off">Off · RXD only</SelectItem>
                    <SelectItem value="dtr">DTR · asserted</SelectItem>
                    <SelectItem value="txd">TXD · break</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </>
          )}
        </div>

        {managed && output !== "off" && (
          <ToggleRow
            id="vx-invert-set"
            title="Invert SET logic"
            description="Flip DTR/TXD polarity"
            checked={invert}
            onCheckedChange={setInvert}
          />
        )}

        <p className="text-xs text-muted-foreground" role="status">
          {fault ||
            (active
              ? "Connected on " + active
              : port === "auto" && ports.length > 1
                ? "Multiple adapters detected — select a specific port"
                : "Waiting for USB-TTL adapter")}
          {gate != null &&
            !fault &&
            (gate ? " · SET accepting" : " · SET locked")}
        </p>

        <Button size="sm" disabled={busy}>
          Apply serial settings
        </Button>
      </form>
    </SectionCard>
  )
}

export type Access = {
  resolvers?: string
  version: number
  hosts: string
  blocked: string
  free: string
  reservations: string
}
export type Calendar = {
  outage?: { days: number; start: number; duration: number } | null
  version: number
  task: "disabled" | "verify" | "backup" | "reboot"
  days: number
  minute: number
  offset: number
  last: number | null
}

const rules = [
  [
    "resolvers",
    "Upstream DNS servers",
    "198.51.100.2",
    "Up to three IPv4 addresses outside the hotspot. Blank keeps firmware defaults.",
  ],
  [
    "hosts",
    "Local DNS records",
    "offers.test 198.51.100.2",
    "Hostname and IPv4 address",
  ],
  [
    "blocked",
    "Blocked destinations",
    "ads.test\n198.51.100.3",
    "Domain via local DNS, or IPv4 via firewall",
  ],
  [
    "free",
    "Walled garden (before payment)",
    "198.51.100.2 tcp 80",
    "Destination IPv4, tcp or udp, and port",
  ],
  [
    "reservations",
    "DHCP reservations",
    "02:00:00:00:00:04 24",
    "MAC and pool host number; first two are reserved",
  ],
] as const

export function AccessPanel({
  saved,
  send,
}: {
  saved: Access
  send: (v: Access) => Promise<{ version: number }>
}) {
  const dialogs = useDialogs()
  const [state, set] = useState(saved)
  const [busy, lock] = useState(false)

  return (
    <SectionCard
      title="Firewall, DNS & Walled Garden"
      description="1 entry/line · max 32 · applies next boot"
    >
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault()
          if (busy) return
          const ok = await dialogs.confirm({
            title: "Stage network rules for next boot?",
            description:
              "Walled-garden destinations will be reachable without a paid session.",
            confirmLabel: "Stage rules",
          })
          if (!ok) return
          lock(true)
          try {
            const result = await send(state)
            set({ ...state, version: result.version })
            toast.success("Network rules staged for next boot")
          } catch (err) {
            toast.error(
              err instanceof Error ? err.message : "Rules not saved"
            )
          } finally {
            lock(false)
          }
        }}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {rules.map(([k, title, hint, help]) => (
            <div className="space-y-1.5 min-w-0" key={k}>
              <Label className="text-xs font-medium">{title}</Label>
              <Textarea
                name={k}
                rows={3}
                autoCapitalize="off"
                spellCheck={false}
                maxLength={2048}
                placeholder={hint}
                className="font-mono text-xs"
                disabled={busy}
                value={state[k] ?? ""}
                onChange={(e) => set({ ...state, [k]: e.target.value })}
              />
              <p className="text-[11px] text-muted-foreground">{help}</p>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap gap-2 pt-2 border-t">
          <Button size="sm" disabled={busy}>
            Stage network rules
          </Button>
          <Button
            size="sm"
            variant="ghost"
            type="button"
            disabled={busy}
            onClick={() => set(saved)}
          >
            <RotateCcw />
            Reload staged
          </Button>
        </div>
      </form>
    </SectionCard>
  )
}

const local = (ms: number) =>
  new Date(ms + 28800000).toISOString().slice(0, 16)

export function Maintenance({
  saved,
  now,
  power,
  send,
  apply,
}: {
  apply: (v: number) => Promise<void>
  saved: Calendar
  now: number
  power: boolean
  send: (v: object) => Promise<Calendar>
}) {
  const dialogs = useDialogs()
  const [plan, set] = useState(saved)
  const [source, choose] = useState("keep")
  const [busy, lock] = useState(false)
  const [manual, type] = useState(local(now + saved.offset))
  const names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]

  return (
    <SectionCard
      title="Maintenance & Clock"
      description={`${local(now + saved.offset).replace("T", " ")} PHT`}
    >
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault()
          const confirmVal =
            new FormData(e.currentTarget).get("confirmation") ?? ""
          const clock =
            source === "keep" || source === "ntp"
              ? null
              : source === "system"
                ? 0
                : source === "browser"
                  ? Date.now()
                  : Date.parse(manual + "+08:00")
          if (source === "ntp" && plan.task === "reboot") {
            toast.error("Disable scheduled reboot before NTP sync.")
            return
          }
          if (plan.outage && !plan.outage.days) {
            toast.error("Choose at least one outage day.")
            return
          }
          if (plan.task !== "disabled" && !plan.days) {
            toast.error("Choose at least one maintenance day.")
            return
          }
          if (
            clock !== null &&
            (!Number.isFinite(clock) ||
              (clock !== 0 && Math.abs(clock - now) > 86400000))
          ) {
            toast.error("Clock correction must be within one day.")
            return
          }
          lock(true)
          try {
            const next = await send({
              version: plan.version,
              days: plan.days,
              task: plan.task,
              minute: plan.minute,
              clock,
              ntp: source === "ntp",
              confirm: confirmVal,
              outage: plan.outage ?? null,
            })
            set(next)
            choose("keep")
            toast.success("Maintenance calendar saved")
          } catch (err) {
            toast.error(
              err instanceof Error ? err.message : "Schedule not saved"
            )
          } finally {
            lock(false)
          }
        }}
      >
        <fieldset disabled={busy} className="space-y-4">
          <div className="grid gap-3.5 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">
                Scheduled task
              </Label>
              <Select
                disabled={busy}
                value={plan.task}
                onValueChange={(v) =>
                  set({ ...plan, task: v as Calendar["task"] })
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="disabled">Disabled</SelectItem>
                  <SelectItem value="verify">Check database</SelectItem>
                  <SelectItem value="backup">
                    Create retained snapshot
                  </SelectItem>
                  {power && (
                    <SelectItem value="reboot">Reboot idle VM</SelectItem>
                  )}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">
                Local time (Manila)
              </Label>
              <Input
                type="time"
                required
                value={
                  String(Math.floor(plan.minute / 60)).padStart(2, "0") +
                  ":" +
                  String(plan.minute % 60).padStart(2, "0")
                }
                onChange={(e) => {
                  if (e.target.value)
                    set({ ...plan, minute: e.target.valueAsNumber / 60000 })
                }}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">Active days</Label>
            <div className="flex gap-1.5 flex-wrap">
              {names.map((day, i) => (
                <Button
                  key={day}
                  type="button"
                  size="xs"
                  aria-pressed={!!(plan.days & (1 << i))}
                  variant={plan.days & (1 << i) ? "default" : "outline"}
                  onClick={() => set({ ...plan, days: plan.days ^ (1 << i) })}
                >
                  {day}
                </Button>
              ))}
            </div>
          </div>

          <div className="rounded-lg border p-3.5 space-y-3">
            <ToggleRow
              id="vx-outage-win"
              title="Manual resume after WAN outage"
              checked={!!plan.outage}
              onCheckedChange={(checked) =>
                set({
                  ...plan,
                  outage: checked
                    ? { days: 127, start: 0, duration: 1440 }
                    : null,
                })
              }
            />
            {plan.outage && (
              <>
                <div className="flex flex-wrap gap-1.5">
                  {names.map((day, i) => (
                    <Button
                      type="button"
                      size="xs"
                      key={day}
                      aria-label={"Outage " + day}
                      aria-pressed={!!(plan.outage!.days & (1 << i))}
                      variant={
                        plan.outage!.days & (1 << i) ? "default" : "outline"
                      }
                      onClick={() =>
                        set({
                          ...plan,
                          outage: {
                            ...plan.outage!,
                            days: plan.outage!.days ^ (1 << i),
                          },
                        })
                      }
                    >
                      {day}
                    </Button>
                  ))}
                </div>
                <div className="grid sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">
                      Start · Manila
                    </Label>
                    <Input
                      type="time"
                      required
                      value={
                        String(Math.floor(plan.outage.start / 60)).padStart(
                          2,
                          "0"
                        ) +
                        ":" +
                        String(plan.outage.start % 60).padStart(2, "0")
                      }
                      onChange={(e) => {
                        if (e.target.value)
                          set({
                            ...plan,
                            outage: {
                              ...plan.outage!,
                              start: e.target.valueAsNumber / 60000,
                            },
                          })
                      }}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">
                      Duration (minutes)
                    </Label>
                    <Input
                      type="number"
                      required
                      min={1}
                      max={1440}
                      value={plan.outage.duration || ""}
                      onChange={(e) =>
                        set({
                          ...plan,
                          outage: {
                            ...plan.outage!,
                            duration: Number(e.target.value),
                          },
                        })
                      }
                    />
                  </div>
                </div>
              </>
            )}
          </div>

          <div className="grid sm:grid-cols-2 gap-3.5">
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">
                Scheduler clock source
              </Label>
              <Select value={source} onValueChange={choose}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="keep">Keep correction</SelectItem>
                  <SelectItem value="system">Gateway time</SelectItem>
                  <SelectItem value="browser">Sync from browser</SelectItem>
                  <SelectItem value="manual">Set manually</SelectItem>
                  <SelectItem value="ntp" disabled={plan.task === "reboot"}>
                    Sync from local NTP relay
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
            {source === "manual" && (
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">
                  Manila date &amp; time
                </Label>
                <Input
                  type="datetime-local"
                  required
                  value={manual}
                  onChange={(e) => type(e.target.value)}
                />
              </div>
            )}
            {plan.task === "reboot" && (
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">
                  Type REBOOT to schedule
                </Label>
                <Input name="confirmation" required pattern="REBOOT" />
              </div>
            )}
          </div>

          {source === "ntp" && (
            <p className="text-xs text-muted-foreground">
              One-time sync from loopback NTP relay (UDP 123). No change if
              unreachable.
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            Clock adjustments affect maintenance only. Billing and session
            timers stay monotonic.
          </p>

          <div className="flex flex-wrap gap-2 pt-2 border-t">
            <Button size="sm" disabled={busy}>
              Save calendar
            </Button>
            {power && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={
                  busy ||
                  source !== "keep" ||
                  plan.task === "reboot" ||
                  Math.abs(saved.offset) > 300000 ||
                  saved.version !== plan.version
                }
                onClick={async () => {
                  const ok = await dialogs.confirm({
                    title: "Apply maintenance time to idle VM?",
                    description:
                      "Maximum adjustment is 5 minutes. Requires zero outstanding passes or active balances.",
                    confirmLabel: "Apply to VM clock",
                  })
                  if (!ok) return
                  lock(true)
                  try {
                    await apply(saved.version)
                    toast.success(
                      "Guest clock updated. Billing time is unchanged."
                    )
                  } catch {
                    toast.error(
                      "Clock unchanged. Check saved time, active credit and unused vouchers."
                    )
                  } finally {
                    lock(false)
                  }
                }}
              >
                Apply to VM clock
              </Button>
            )}
          </div>
        </fieldset>
      </form>
    </SectionCard>
  )
}

export type CoinPolicy = {
  version: number
  first: number
  extend: number
  attempts: number
  window: number
  cooldown: number
  auto: number
  low: number
  inactive: number
  redeemed: number
}
const settings = [
  ["first", "Initial countdown (sec)", 5, 60],
  ["extend", "After a coin (sec)", 10, 90],
  ["attempts", "Empty attempt limit", 1, 20],
  ["window", "Attempt window (sec)", 10, 3600],
  ["cooldown", "Cooldown (sec)", 1, 3600],
  ["auto", "Auto-claim delay (sec)", 0, 85],
  ["low", "Min time to pause (sec)", 0, 3600],
  ["inactive", "Inactive profile privacy (days)", 0, 3650],
  ["redeemed", "Used voucher privacy (days)", 0, 3650],
] as const

export function CoinSettings({
  saved,
  send,
}: {
  saved: CoinPolicy
  send: (v: CoinPolicy) => Promise<CoinPolicy>
}) {
  const dialogs = useDialogs()
  const [policy, set] = useState(saved)
  const [busy, lock] = useState(false)

  return (
    <SectionCard
      title="Coin Slot & Privacy"
      description="0 = disabled"
    >
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault()
          if (policy.cooldown > policy.window) {
            toast.error("Cooldown cannot exceed the attempt window.")
            return
          }
          if (
            policy.auto &&
            (policy.auto < 5 || policy.auto > policy.extend - 5)
          ) {
            toast.error(
              "Auto-claim delay must be 0 or between 5s and (timeout − 5s)."
            )
            return
          }
          if ([policy.inactive, policy.redeemed].some((v) => v > 0 && v < 7)) {
            toast.error("Privacy retention must be 0 or at least 7 days.")
            return
          }
          if (policy.inactive || policy.redeemed) {
            const ok = await dialogs.confirm({
              title: "Enable permanent removal of old identity links?",
              description:
                "Receipts and customer credit remain intact, while old aliases and device links are pruned.",
              confirmLabel: "Save policies",
            })
            if (!ok) return
          }
          lock(true)
          try {
            set(await send(policy))
            toast.success("Coin policies saved")
          } catch (err) {
            toast.error(err instanceof Error ? err.message : "Not saved")
          } finally {
            lock(false)
          }
        }}
      >
        <fieldset disabled={busy} className="space-y-4">
          <div className="grid gap-3.5 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
            {settings.map(([k, label, min, max]) => (
              <div key={k} className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">{label}</Label>
                <Input
                  required
                  type="number"
                  min={min}
                  max={max}
                  name={"coin-" + k}
                  value={Number.isNaN(policy[k]) ? "" : policy[k]}
                  onChange={(e) =>
                    set({ ...policy, [k]: e.target.valueAsNumber })
                  }
                />
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-2 pt-2 border-t">
            <Button size="sm" disabled={busy}>
              Save coin policies
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => set(saved)}
            >
              <RotateCcw />
              Discard changes
            </Button>
          </div>
        </fieldset>
      </form>
    </SectionCard>
  )
}

export type QueuePlan = {
  version: number
  enabled: boolean
  overhead: number
  atm: boolean
  rules: string
}

export function QueuePanel({
  saved,
  send,
}: {
  saved: QueuePlan
  send: (plan: QueuePlan) => Promise<{ version: number }>
}) {
  const dialogs = useDialogs()
  const [p, set] = useState(saved)
  const [busy, lock] = useState(false)
  const services: Record<string, string[]> = {
    "Web browsing": ["tcp 80", "tcp 443", "udp 443"],
    DNS: ["udp 53", "tcp 53"],
    "Realtime calls": ["udp 3478", "udp 3479", "udp 5349"],
    "Game sessions": ["udp 3074", "tcp 3074"],
    "Mail sync": ["tcp 993", "tcp 587"],
    "File transfer": ["tcp 20", "tcp 21"],
  }
  const [service, selectService] = useState("Web browsing")
  const [tier, selectTier] = useState("normal")

  function addService() {
    const ports = services[service]
    const other = p.rules
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l && !ports.includes(l.split(/\s+/).slice(0, 2).join(" ")))
    const nextRules = [...other, ...ports.map((port) => port + " " + tier)]
    if (nextRules.length > 32) {
      toast.error("Keep at most 32 rules.")
      return
    }
    set({ ...p, enabled: true, rules: nextRules.join("\n") })
    toast.success(`${service} added to draft rules`)
  }

  const presets = {
    Gaming: "udp 3074 priority\nudp 3478 priority\nudp 3479 priority",
    Browsing: "tcp 80 normal\ntcp 443 normal\nudp 443 normal\ntcp 20 bulk",
  }

  return (
    <SectionCard
      title="CAKE QoS"
      description="Applies next boot"
    >
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault()
          if (busy) return
          const keys = new Set<string>()
          for (const line of p.rules.split("\n").filter((s) => s.trim())) {
            const [proto, num, cls, extra] = line.trim().split(/\s+/)
            if (proto === "app") {
              const [name, address, ...rest] = (num ?? "").split("@")
              const octets = (address ?? "").split(".")
              if (
                extra ||
                rest.length ||
                !/^[-a-z0-9_]{1,32}$/i.test(name) ||
                octets.length !== 4 ||
                octets.some(
                  (v) => !/^(0|[1-9][0-9]{0,2})$/.test(v) || +v > 255
                ) ||
                !["priority", "normal", "video", "bulk"].includes(cls) ||
                keys.has(address) ||
                keys.size >= 32
              ) {
                toast.error(
                  "Use app NAME@IPv4 CLASS with one rule per address."
                )
                return
              }
              keys.add(address)
              continue
            }
            const key = proto + ":" + Number(num)
            if (
              !["tcp", "udp"].includes(proto) ||
              !/^\d+$/.test(num) ||
              Number(num) < 1 ||
              Number(num) > 65535 ||
              !["priority", "normal", "video", "bulk"].includes(cls) ||
              extra ||
              keys.has(key) ||
              keys.size >= 32
            ) {
              toast.error(
                "Use up to 32 unique protocol/port pairs with a traffic class."
              )
              return
            }
            keys.add(key)
          }
          const ok = await dialogs.confirm({
            title: "Stage CAKE queue profile for next boot?",
            description:
              "Applies on reboot. Requires dev.31+ VM firmware (dev.57+ for app@IP rules).",
            confirmLabel: "Stage queue profile",
          })
          if (!ok) return
          lock(true)
          try {
            const result = await send(p)
            set({ ...p, version: result.version })
            toast.success("Queue profile staged for next boot")
          } catch (err) {
            toast.error((err as Error).message)
          } finally {
            lock(false)
          }
        }}
      >
        <ToggleRow
          id="vx-cake"
          title="Enable CAKE queuing"
          checked={p.enabled}
          onCheckedChange={(v) => set({ ...p, enabled: v })}
        />

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">Link layer</Label>
            <Select
              value={p.atm ? "atm" : "ethernet"}
              onValueChange={(v) => set({ ...p, atm: v === "atm" })}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ethernet">Ethernet</SelectItem>
                <SelectItem value="atm">ATM</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">
              Overhead (bytes)
            </Label>
            <Input
              type="number"
              min="0"
              max="64"
              required
              value={p.overhead}
              onChange={(e) => set({ ...p, overhead: Number(e.target.value) })}
            />
          </div>
        </div>

        <div className="flex gap-2 flex-wrap">
          {Object.entries(presets).map(([k, v]) => (
            <Button
              variant="outline"
              size="xs"
              type="button"
              key={k}
              onClick={async () => {
                if (
                  !p.rules.trim() ||
                  (await dialogs.confirm({
                    title: `Apply ${k} preset?`,
                    description: "This replaces your current draft port rules.",
                    confirmLabel: "Apply preset",
                  }))
                ) {
                  set({ ...p, rules: v, enabled: true })
                }
              }}
            >
              {k} preset
            </Button>
          ))}
        </div>

        <div className="grid gap-3 items-end sm:grid-cols-3 rounded-lg border bg-muted/20 p-3">
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">
              Application profile
            </Label>
            <Select value={service} onValueChange={selectService}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.keys(services).map((k) => (
                  <SelectItem key={k} value={k}>
                    {k}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">
              Traffic class
            </Label>
            <Select value={tier} onValueChange={selectTier}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {["normal", "priority", "video", "bulk"].map((k) => (
                  <SelectItem key={k} value={k}>
                    {k}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button
            type="button"
            size="sm"
            className="h-9"
            variant="outline"
            onClick={addService}
          >
            Add to draft
          </Button>
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs text-muted-foreground">
            Port &amp; endpoint rules
          </Label>
          <Textarea
            className="font-mono text-xs"
            name="queueRules"
            rows={4}
            maxLength={1024}
            placeholder="udp 3074 priority"
            value={p.rules}
            onChange={(e) => set({ ...p, rules: e.target.value })}
          />
          <p className="text-[11px] text-muted-foreground">
            Format: <code>tcp|udp PORT CLASS</code> or{" "}
            <code>app NAME@IPv4 CLASS</code> (priority, normal, video, bulk).
          </p>
        </div>

        <Button size="sm" disabled={busy}>
          Stage queue profile
        </Button>
      </form>
    </SectionCard>
  )
}

export type Presence = {
  version: number
  absent: number
  idle: number
  resume: boolean
}

export function ConnectionRules({
  saved,
  send,
}: {
  saved: Presence
  send: (p: Presence) => Promise<void>
}) {
  const [draft, set] = useState(saved)
  const [busy, lock] = useState(false)

  return (
    <SectionCard
      title="Auto-Pause Rules"
      description="0 = disabled"
    >
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault()
          if (
            [draft.absent, draft.idle].some(
              (n) => n !== 0 && (n < 30 || n > 86400)
            )
          ) {
            toast.error("Enter 0 or 30–86,400 seconds.")
            return
          }
          lock(true)
          try {
            await send(draft)
            set({ ...draft, version: draft.version + 1 })
            toast.success("Auto-pause rules saved")
          } catch (err) {
            toast.error((err as Error).message)
          } finally {
            lock(false)
          }
        }}
      >
        <fieldset disabled={busy} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3.5">
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">
                Lease loss grace (seconds)
              </Label>
              <Input
                name="departure"
                type="number"
                required
                min={0}
                max={86400}
                value={Number.isNaN(draft.absent) ? "" : draft.absent}
                onChange={(e) =>
                  set({
                    ...draft,
                    absent: e.target.valueAsNumber,
                    resume: !!e.target.valueAsNumber && draft.resume,
                  })
                }
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">
                No metered traffic (seconds)
              </Label>
              <Input
                name="trafficIdle"
                type="number"
                required
                min={0}
                max={86400}
                value={Number.isNaN(draft.idle) ? "" : draft.idle}
                onChange={(e) =>
                  set({ ...draft, idle: e.target.valueAsNumber })
                }
              />
            </div>
          </div>

          <ToggleRow
            id="vx-auto-resume"
            title="Resume on lease return"
            checked={draft.resume}
            disabled={!draft.absent}
            onCheckedChange={(v) => set({ ...draft, resume: v })}
          />

          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={busy}>
              Save pause rules
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => set(saved)}
            >
              <RotateCcw />
              Reload rules
            </Button>
          </div>
        </fieldset>
      </form>
    </SectionCard>
  )
}

export type PulseMap = { version: number; counts: number[] }

export function PulseEditor({
  saved,
  send,
  last,
  faces,
}: {
  faces?: Record<number, number>
  saved: PulseMap
  send: (v: PulseMap) => Promise<void>
  last: number
}) {
  const dialogs = useDialogs()
  const [draft, set] = useState(saved)
  const [busy, lock] = useState(false)
  const [trial, simulate] = useState("")
  const enabled = draft.counts.filter((n) => n > 0)
  const valid =
    enabled.length > 0 &&
    new Set(enabled).size === enabled.length &&
    draft.counts.every((n) => Number.isInteger(n) && n >= 0 && n <= 32)
  const pesos = [1, 5, 10].map((p) => (faces ? faces[p] : p))
  const decoded = (n: number) =>
    valid && n > 0 ? pesos[draft.counts.indexOf(n)] : undefined

  return (
    <SectionCard
      title="Pulse Mapping"
      description="0 = reject denomination"
    >
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!valid) return
          const ok = await dialogs.confirm({
            title: "Apply serial pulse mapping?",
            description:
              "Updates the main serial coin reader decoding table. Saved deposits are unaffected.",
            confirmLabel: "Apply mapping",
          })
          if (!ok) return
          lock(true)
          try {
            await send(draft)
            set({ ...draft, version: draft.version + 1 })
            toast.success("Serial pulse mapping saved")
          } catch (err) {
            toast.error((err as Error).message)
          } finally {
            lock(false)
          }
        }}
      >
        <fieldset disabled={busy} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            {pesos.map((peso, i) => (
              <div key={i} className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">
                  {peso ? "₱" + peso : "Retired"} · pulses
                </Label>
                <Input
                  type="number"
                  min={0}
                  max={32}
                  required
                  name={"pulses-" + peso}
                  value={Number.isNaN(draft.counts[i]) ? "" : draft.counts[i]}
                  onChange={(e) =>
                    set({
                      ...draft,
                      counts: draft.counts.map((v, j) =>
                        i === j ? e.target.valueAsNumber : v
                      ),
                    })
                  }
                />
              </div>
            ))}
          </div>

          {!valid && (
            <Alert variant="destructive">
              <AlertTriangle />
              <AlertDescription>
                Use distinct counts from 1 to 32 for at least one enabled coin.
              </AlertDescription>
            </Alert>
          )}

          <div className="grid gap-3 sm:grid-cols-3 items-end rounded-lg border bg-muted/25 p-3">
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">
                Test pulse count
              </Label>
              <Input
                name="test-count"
                inputMode="numeric"
                type="text"
                maxLength={2}
                placeholder="e.g. 5"
                value={trial}
                onChange={(e) => simulate(e.target.value.replace(/[^0-9]/g, ""))}
              />
            </div>
            <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 pb-1 text-xs">
              <span className="text-muted-foreground">
                Last reader burst: <strong className="text-foreground">{last || "—"}</strong>
              </span>
              <Badge variant={trial && decoded(+trial) ? "default" : "outline"}>
                {trial
                  ? decoded(+trial)
                    ? "Preview: ₱" + decoded(+trial)
                    : "Preview: rejected"
                  : "Preview only · no credit"}
              </Badge>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={!valid || busy}>
              Save pulse mapping
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                set(saved)
                simulate("")
              }}
            >
              <RotateCcw />
              Discard
            </Button>
          </div>
        </fieldset>
      </form>
    </SectionCard>
  )
}
