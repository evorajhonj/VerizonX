import { useState } from "react"
import {
  AlertTriangle,
  ArrowLeftRight,
  Cable,
  Check,
  HardDrive,
  RefreshCw,
  Usb,
} from "lucide-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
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
import { cn } from "@/lib/utils"

type Roles = { wan: string; lan: string; version: number }
type Port = {
  name: string
  mac: string
  usb: boolean
  driver: string
  link: boolean
}
export type Locale = {
  revision: number
  hostname: string
  zone: string
  currency: string
  language: string
}
export type Inventory = {
  locale?: Locale
  ports: Port[]
  readers: string[]
  storage: { free: number; total: number } | null
  previous?: Roles | null
  saved: Roles | null
  suggested: Roles | null
  missing: boolean
  pending: boolean
  vm: boolean
  demo: boolean
}
type Props = {
  data: Inventory
  save: (value: Roles, prefs?: Locale) => Promise<void>
  rescan: () => Promise<void>
}

const NONE = "__none__"

function size(n: number) {
  return n >= 1024 ? (n / 1024).toFixed(1) + " GiB" : n + " MiB"
}

export function Setup({ data: d, save, rescan }: Props) {
  const [prefs, setPrefs] = useState(d.locale)
  const [pair, choose] = useState(
    d.saved ?? d.suggested ?? { wan: "", lan: "", version: 0 }
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const { wan, lan } = pair
  const unique = (mac: string) =>
    d.ports.filter((p) => p.mac === mac).length === 1
  const valid = wan !== lan && unique(wan) && unique(lan)
  const port = (mac: string) => d.ports.find((p) => p.mac === mac)
  const mode = d.demo ? "Demo adapters" : d.vm ? "Gateway" : "Local preview"

  async function perform(fn: () => Promise<void>) {
    setBusy(true)
    setError("")
    try {
      await fn()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  function picker(key: "wan" | "lan", label: string, hint: string) {
    const current = port(pair[key])
    return (
      <div className="rounded-lg border bg-muted/25 p-4 min-w-0 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Cable className="text-primary size-4" />
            <span className="font-semibold text-sm">{label}</span>
          </div>
          {current && (
            <Badge variant={current.link ? "default" : "secondary"}>
              {current.link ? "Link up" : "No link"}
            </Badge>
          )}
        </div>
        <p className="text-muted-foreground text-xs">{hint}</p>
        <Select
          value={pair[key] || NONE}
          onValueChange={(v) => choose({ ...pair, [key]: v === NONE ? "" : v })}
        >
          <SelectTrigger aria-label={label}>
            <SelectValue placeholder="Choose port" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>Choose port</SelectItem>
            {pair[key] && !current && (
              <SelectItem disabled value={pair[key]}>
                Missing adapter
              </SelectItem>
            )}
            {d.ports.map((p) => (
              <SelectItem
                key={p.name}
                disabled={!unique(p.mac)}
                value={p.mac}
              >
                {p.name} · {p.usb ? "USB" : "Internal"} ·{" "}
                {p.driver || "Ethernet"}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <code className="block text-[11px] text-muted-foreground font-mono">
          {pair[key] || "No MAC selected"}
        </code>
      </div>
    )
  }

  const storagePct =
    d.storage && d.storage.total > 0
      ? ((d.storage.total - d.storage.free) / d.storage.total) * 100
      : 0

  return (
    <section aria-label="Network and hardware">
      <Card className="gap-5 py-6 shadow-sm">
        <CardHeader className="px-6 space-y-4">
          <div className="flex items-center flex-wrap gap-2 justify-between">
            <Badge variant="secondary">{mode}</Badge>
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => perform(rescan)}
            >
              <RefreshCw className={busy ? "animate-spin" : ""} />
              Rescan
            </Button>
          </div>
          <CardTitle>Network &amp; Hardware</CardTitle>
          <CardDescription>
            {d.missing ? "A saved adapter is missing. Reconnect it or select a replacement." :
              d.saved ? "Using saved WAN and LAN assignments." :
              d.suggested ? "Automatic port selection. Save only to pin or override these ports." :
              "Connect both adapters to assign network ports."}
          </CardDescription>
        </CardHeader>
        <CardContent className="px-6 space-y-5">
              {prefs && (
                <fieldset className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="space-y-1.5">
                    <Label htmlFor="vx-host">Site hostname</Label>
                    <Input
                      id="vx-host"
                      value={prefs.hostname}
                      maxLength={48}
                      onChange={(e) =>
                        setPrefs({
                          ...prefs,
                          hostname: e.target.value.toLowerCase(),
                        })
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Portal language</Label>
                    <Select
                      value={prefs.language}
                      onValueChange={(v) => setPrefs({ ...prefs, language: v })}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="en">English</SelectItem>
                        <SelectItem value="fil">Filipino</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Currency display</Label>
                    <Select
                      value={prefs.currency}
                      onValueChange={(v) => setPrefs({ ...prefs, currency: v })}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="PHP">₱</SelectItem>
                        <SelectItem value="PHP-code">PHP</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Sales timezone</Label>
                    <Select
                      value={prefs.zone}
                      onValueChange={(v) => setPrefs({ ...prefs, zone: v })}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Asia/Manila">Asia/Manila</SelectItem>
                        <SelectItem value="UTC">UTC</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </fieldset>
              )}

              <div className="grid sm:grid-cols-2 gap-3">
                {picker("wan", "WAN", "ISP modem uplink")}
                {picker("lan", "Hotspot LAN", "Access point or PoE injector")}
              </div>

              <div className="flex gap-2 flex-wrap">
                <Button
                  size="sm"
                  disabled={!valid}
                  variant="outline"
                  onClick={() => choose({ ...pair, wan: lan, lan: wan })}
                >
                  <ArrowLeftRight />
                  Swap ports
                </Button>
                {d.previous && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      choose({ ...d.previous!, version: d.saved?.version ?? 0 })
                    }
                  >
                    Restore previous ports
                  </Button>
                )}
                {d.suggested && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => choose(d.suggested!)}
                  >
                    Use suggestion
                  </Button>
                )}
              </div>

              {!valid && (
                <Alert variant="warning">
                  <AlertTriangle />
                  <AlertDescription>
                    Two distinct permanent MAC addresses are required.
                  </AlertDescription>
                </Alert>
              )}
            <div className="grid gap-3">
              <section className="rounded-lg border bg-muted/25 p-4 space-y-1.5">
                <h2 className="font-semibold text-sm flex items-center gap-2">
                  <Usb className="size-4 text-primary" />
                  USB-TTL coin reader
                </h2>
                <p className="text-sm">
                  {d.readers.length === 1
                    ? "Detected " + d.readers[0]
                    : d.readers.length
                      ? "Multiple adapters — no automatic selection"
                      : "No CP2102, CH340, PL2303 or FTDI detected"}
                </p>
                <p className="text-xs text-muted-foreground">
                  Detection does not enable billing. Check pulse counts in Reader.
                </p>
              </section>

              <section className="rounded-lg border bg-muted/25 p-4 space-y-2.5">
                <h2 className="font-semibold text-sm flex items-center gap-2">
                  <HardDrive className="size-4 text-primary" />
                  Data storage
                </h2>
                {d.storage ? (
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="font-medium">
                        {size(d.storage.free)} free
                      </span>
                      <span className="text-muted-foreground">
                        {size(d.storage.total)} total
                      </span>
                    </div>
                    <Progress value={storagePct} />
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Storage metrics unavailable
                  </p>
                )}
                <p className="text-xs text-muted-foreground">
                  {d.vm
                    ? "Storage detected on this gateway."
                    : "Local preview · no disks will be resized."}
                </p>
              </section>
            </div>
              {d.vm && (
                <Alert variant="warning">
                  <AlertTriangle />
                  <AlertDescription>
                    After swapping ports, sign in as owner over management HTTPS
                    within five minutes of restart to keep the change.
                  </AlertDescription>
                </Alert>
              )}
              <p className="text-xs text-muted-foreground">
                {d.vm
                  ? "Saved roles apply on the next boot. Check your cabling before restarting."
                  : "This saves a local profile only. Host networking stays unchanged."}
              </p>
          {error && (
            <Alert variant="destructive">
              <AlertTriangle />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
        </CardContent>
        <CardFooter className="flex flex-wrap gap-3 justify-between border-t pt-4">
          <Button disabled={busy} variant="outline" onClick={() => {choose(d.saved ?? d.suggested ?? {wan:"",lan:"",version:0});setPrefs(d.locale);setError("")}}>Reset changes</Button>
          <Button disabled={busy || !valid || (!!prefs && !/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(prefs.hostname))}
            onClick={() => perform(() => save({wan,lan,version:d.saved?.version ?? 0}, prefs))}>
            <Check /> Save network settings
          </Button>
        </CardFooter>
      </Card>
    </section>
  )
}
