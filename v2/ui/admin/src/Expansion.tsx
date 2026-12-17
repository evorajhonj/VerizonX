import { useState } from "react"
import { toast } from "sonner"
import { Cpu, Gauge, Upload } from "lucide-react"
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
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
import { Separator } from "@/components/ui/separator"
import { useDialogs } from "@/components/confirm-dialog"
import {
  EmptyState,
  SectionCard,
  ToggleRow,
} from "@/components/saas-primitives"
import type { Station } from "./Stations"

export type Fabric = {
  version: number
  bridge: boolean
  secondary: boolean
  gaming: boolean
  browsing: boolean
  tether: boolean
  ads: boolean
  modem_nat: boolean
  targets: string[]
  radio: boolean
  ssid: string
  hidden: boolean
  country: string
  channel: number
  encryption: string
  wireless_uplink: boolean
}
export type Result = { tcp_ms: number; mbps: number; bytes: number }
type Profile = {
  board: string
  link: string
  mode: string
  edge: string
  bias: string
  relay_low: boolean
  delay: number
  led: boolean
  quick: boolean
  debounce: number
  notes: boolean
  note_gap: number
  note_counts: number[]
}
export type Equipment = {
  station: number
  version: number
  profile: Profile
  release?: string | null
}
type Save = (body: object) => Promise<void>
const error = (e: unknown) =>
  e instanceof Error ? e.message : "Request failed"

const FABRIC_SWITCHES: { key: keyof Fabric; label: string }[] = [
  { key: "bridge", label: "Bridge extra LAN" },
  { key: "secondary", label: "Secondary WAN" },
  { key: "gaming", label: "Games via secondary" },
  { key: "browsing", label: "Web via secondary" },
  { key: "tether", label: "Limit routed sharing" },
  { key: "ads", label: "Filter ad domains" },
  { key: "modem_nat", label: "Modem NAT" },
  { key: "radio", label: "Enable radio profile" },
  { key: "hidden", label: "Hide SSID" },
  { key: "wireless_uplink", label: "Wireless uplink" },
]

export function NetworkTools({
  saved,
  save,
  probe,
}: {
  saved: Fabric
  save: Save
  probe: (server: string) => Promise<Result>
}) {
  const [busy, lock] = useState(false)
  const [draft, setDraft] = useState<Fabric>(saved)
  const [server, pick] = useState("primary")
  const [result, report] = useState("")

  return (
    <div className="space-y-4">
      <SectionCard
        title="Appliance Network"
        description="Applies next boot"
      >
        <form
          className="space-y-5"
          onSubmit={async (e) => {
            e.preventDefault()
            lock(true)
            try {
              await save({ action: "fabric", plan: { ...draft, version: saved.version } })
              toast.success("VM network profile saved")
            } catch (err) {
              toast.error(error(err))
            } finally {
              lock(false)
            }
          }}
        >
          <fieldset disabled={busy} className="space-y-5">
            <div className="grid gap-2.5 sm:grid-cols-2">
              {FABRIC_SWITCHES.map(({ key, label }) => (
                <ToggleRow
                  key={key}
                  id={`fab-${key}`}
                  title={label}
                  checked={Boolean(draft[key])}
                  disabled={busy}
                  onCheckedChange={(v) => setDraft({ ...draft, [key]: v })}
                />
              ))}
            </div>

            <Separator />

            <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
              {["198.51.100", "203.0.113"].map((ip, i) => (
                <div key={ip} className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">
                    {i ? "Backup" : "Primary"} health target
                  </Label>
                  <Select
                    disabled={busy}
                    value={draft.targets[i] ?? `${ip}.2`}
                    onValueChange={(val) => {
                      const next = [...draft.targets]
                      next[i] = val
                      setDraft({ ...draft, targets: next })
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {[2, 3].map((n) => (
                        <SelectItem key={n} value={`${ip}.${n}`}>
                          {ip}.{n}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ))}

              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">
                  Radio SSID
                </Label>
                <Input
                  required
                  maxLength={32}
                  value={draft.ssid}
                  onChange={(e) => setDraft({ ...draft, ssid: e.target.value })}
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">Country</Label>
                <Select
                  disabled={busy}
                  value={draft.country}
                  onValueChange={(v) => setDraft({ ...draft, country: v })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {["PH", "US", "JP"].map((c) => (
                      <SelectItem key={c} value={c}>
                        {c}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">Channel</Label>
                <Input
                  type="number"
                  required
                  min={1}
                  max={11}
                  value={draft.channel}
                  onChange={(e) =>
                    setDraft({ ...draft, channel: Number(e.target.value) })
                  }
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">
                  Encryption
                </Label>
                <Select
                  disabled={busy}
                  value={draft.encryption}
                  onValueChange={(v) => setDraft({ ...draft, encryption: v })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="wpa2">WPA2</SelectItem>
                    <SelectItem value="wpa3">WPA3</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <Button size="sm" disabled={busy}>
              Save VM network
            </Button>
          </fieldset>
        </form>
      </SectionCard>

      <SectionCard
        title="Uplink Speed Probe"
        description="1 MiB TCP throughput & latency"
      >
        <div className="grid gap-3 sm:grid-cols-[1fr_auto] items-end">
          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">
              Speed test server
            </Label>
            <Select
              value={server}
              onValueChange={(v) => {
                pick(v)
                report("")
              }}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="primary">Primary origin</SelectItem>
                <SelectItem value="backup">Backup origin</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Button
            size="sm"
            className="h-9"
            variant="outline"
            disabled={busy}
            onClick={async () => {
              lock(true)
              report("Testing…")
              try {
                const r = await probe(server)
                const msg = `TCP ping ${r.tcp_ms.toFixed(2)} ms · ${r.mbps.toFixed(2)} Mbps · 1 MiB`
                report(msg)
                toast.success(msg)
              } catch {
                report("Test server unavailable")
                toast.error("Test server unavailable")
              } finally {
                lock(false)
              }
            }}
          >
            <Gauge />
            Run speed test
          </Button>
        </div>
        {result && (
          <p
            role="status"
            className="rounded-md border bg-muted/40 px-3 py-2 font-mono text-xs"
          >
            {result}
          </p>
        )}
      </SectionCard>
    </div>
  )
}

const defaults: Profile = {
  board: "ESP32",
  link: "lan",
  mode: "gpio",
  edge: "falling",
  bias: "up",
  relay_low: true,
  delay: 100,
  led: true,
  quick: true,
  debounce: 25,
  notes: false,
  note_gap: 60,
  note_counts: [1, 5, 10],
}

export function ReaderTools({
  rows,
  stations,
  save,
}: {
  rows: Equipment[]
  stations: Station[]
  save: Save
}) {
  const dialogs = useDialogs()
  const paired = stations.filter((s) => s.paired && s.id > 1)
  const [busy, lock] = useState(false)
  const [id, pick] = useState(0)
  const [rolloutIds, setRolloutIds] = useState<number[]>([])
  const station = paired.find((s) => s.id === id) ?? paired[0]
  const row = rows.find((r) => r.station === station?.id)
  const initialProfile = row?.profile ?? defaults
  const [p, setP] = useState<Profile>(initialProfile)
  const [loadedKey, setLoadedKey] = useState(
    `${station?.id ?? 0}:${row?.version ?? 0}`
  )

  const currentKey = `${station?.id ?? 0}:${row?.version ?? 0}`
  if (currentKey !== loadedKey) {
    setLoadedKey(currentKey)
    setP(initialProfile)
  }

  const submit = async (body: object, msg = "Station settings saved") => {
    lock(true)
    try {
      await save(body)
      toast.success(msg)
    } catch (e) {
      toast.error(error(e))
    } finally {
      lock(false)
    }
  }

  if (!station) {
    return (
      <EmptyState
        icon={Cpu}
        title="No paired hardware readers"
        description="Pair a remote station under Stations to configure hardware profiles."
      />
    )
  }

  return (
    <SectionCard
      title="Reader Profiles"
      description="GPIO/serial timings and ESP32 OTA"
    >
      <div className="space-y-1.5 max-w-sm">
        <Label className="text-xs text-muted-foreground">Paired station</Label>
        <Select
          value={String(station.id)}
          onValueChange={(v) => pick(Number(v))}
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {paired.map((s) => (
              <SelectItem key={s.id} value={String(s.id)}>
                #{s.id} {s.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          void submit({
            action: "equipment",
            station: station.id,
            version: row?.version ?? 0,
            profile: p,
          })
        }}
      >
        <fieldset disabled={busy || station.busy} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {(
              [
                ["board", "Board", ["ESP32", "VX-USB"]],
                ["link", "Transport", ["lan", "wifi"]],
                ["mode", "Signal", ["gpio", "serial"]],
                ["edge", "Edge", ["falling", "rising"]],
                ["bias", "Bias", ["up", "down", "none"]],
              ] as const
            ).map(([k, label, options]) => (
              <div key={k} className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">{label}</Label>
                <Select
                  disabled={busy || station.busy}
                  value={String(p[k])}
                  onValueChange={(v) => setP({ ...p, [k]: v })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {options.map((o) => (
                      <SelectItem key={o} value={o}>
                        {o}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ))}

            {(
              [
                ["delay", "Relay delay (ms)", 0, 3000],
                ["debounce", "Coin debounce (ms)", 5, 250],
                ["note_gap", "Note debounce (ms)", 5, 500],
              ] as const
            ).map(([k, label, min, max]) => (
              <div key={k} className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">{label}</Label>
                <Input
                  required
                  type="number"
                  min={min}
                  max={max}
                  value={p[k]}
                  onChange={(e) =>
                    setP({ ...p, [k]: Number(e.target.value) })
                  }
                />
              </div>
            ))}
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2">
            {(
              [
                ["relay_low", "Active-low relay"],
                ["led", "Status LED"],
                ["quick", "Quick rejection"],
                ["notes", "Banknote input"],
              ] as const
            ).map(([k, label]) => (
              <ToggleRow
                key={k}
                id={`rt-${k}`}
                title={label}
                checked={p[k]}
                disabled={busy || station.busy}
                onCheckedChange={(v) => setP({ ...p, [k]: v })}
              />
            ))}
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            {p.note_counts.map((v, i) => (
              <div key={i} className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">
                  Note pulses · tier {i + 1}
                </Label>
                <Input
                  required
                  type="number"
                  min={1}
                  max={100}
                  value={v}
                  onChange={(e) =>
                    setP({
                      ...p,
                      note_counts: p.note_counts.map((old, idx) =>
                        idx === i ? Number(e.target.value) : old
                      ),
                    })
                  }
                />
              </div>
            ))}
          </div>

          <Button size="sm" disabled={busy || station.busy}>
            Save reader profile
          </Button>
        </fieldset>
      </form>

      <Accordion type="single" collapsible className="border-t pt-2">
        <AccordionItem value="fw" className="border-b-0">
          <AccordionTrigger className="text-sm font-semibold hover:no-underline">
            Station firmware rollout
          </AccordionTrigger>
          <AccordionContent className="space-y-4">
            {p.board === "ESP32" && (
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">
                  Upload signed ESP32 package (.vxs)
                </Label>
                <Input
                  type="file"
                  accept=".vxs"
                  disabled={busy}
                  onChange={async (e) => {
                    const file = e.target.files?.[0]
                    e.target.value = ""
                    if (!file) return
                    const form = document.getElementById(
                      "vx-rollout-form"
                    ) as HTMLFormElement | null
                    if (file.size > 1966188 || !form) {
                      toast.error("Invalid package size")
                      return
                    }
                    lock(true)
                    try {
                      const r = await fetch("/api/v2/reader-package", {
                        method: "POST",
                        headers: {
                          "X-VX2": "local",
                          "Content-Type": "application/octet-stream",
                        },
                        body: file,
                      })
                      if (!r.ok) throw Error("Reader package rejected")
                      const release = await r.json()
                      ;(
                        form.elements.namedItem("digest") as HTMLInputElement
                      ).value = release.digest
                      ;(
                        form.elements.namedItem("sequence") as HTMLInputElement
                      ).value = release.sequence
                      toast.success(
                        "Package verified. Select the target readers below."
                      )
                    } catch (err) {
                      toast.error(error(err))
                    } finally {
                      lock(false)
                    }
                  }}
                />
              </div>
            )}

            <form
              id="vx-rollout-form"
              className="space-y-3"
              onSubmit={async (e) => {
                e.preventDefault()
                const d = new FormData(e.currentTarget)
                if (!rolloutIds.length) {
                  toast.error("Select at least one reader")
                  return
                }
                const ok = await dialogs.confirm({
                  title: `Stage firmware for ${rolloutIds.length} reader(s)?`,
                  description:
                    "Selected stations will download and verify this signed image.",
                  confirmLabel: "Stage rollout",
                })
                if (ok) {
                  void submit(
                    {
                      action: "rollout",
                      stations: rolloutIds,
                      board: p.board,
                      sequence: Number(d.get("sequence")),
                      digest: d.get("digest"),
                    },
                    "Firmware rollout staged"
                  )
                }
              }}
            >
              <div className="space-y-2">
                {rows
                  .filter((r) => r.profile.board === p.board)
                  .map((r) => {
                    const checked = rolloutIds.includes(r.station)
                    return (
                      <label
                        key={r.station}
                        className="flex items-center gap-2.5 rounded-md border p-2.5 text-xs cursor-pointer"
                      >
                        <Checkbox
                          checked={checked}
                          onCheckedChange={(v) =>
                            setRolloutIds(
                              v === true
                                ? [...rolloutIds, r.station]
                                : rolloutIds.filter((x) => x !== r.station)
                            )
                          }
                        />
                        <span className="font-medium">
                          #{r.station} · {p.board}
                        </span>
                        <Badge variant="outline" className="text-[11px]">
                          fw:{" "}
                          {paired.find((s) => s.id === r.station)?.hardware
                            ?.firmware ?? "unknown"}
                        </Badge>
                        <span className="text-muted-foreground ml-auto">
                          staged: {r.release?.split(":")[0] ?? "none"}
                        </span>
                      </label>
                    )
                  })}
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">
                    Release sequence
                  </Label>
                  <Input required type="number" name="sequence" min={1} />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">
                    Package SHA-256
                  </Label>
                  <Input required name="digest" pattern="[0-9a-f]{64}" />
                </div>
              </div>
              <Button size="sm" disabled={busy}>
                <Upload />
                Stage selected readers
              </Button>
            </form>
          </AccordionContent>
        </AccordionItem>
      </Accordion>
    </SectionCard>
  )
}
