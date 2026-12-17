import { useState, type FormEvent } from "react"
import { toast } from "sonner"
import {
  ArrowDown,
  ArrowUp,
  Cable,
  Globe2,
  Network,
  Search,
  SlidersHorizontal,
  WifiOff,
} from "lucide-react"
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { ConnectedKpiBar } from "@/components/kpi-bar"
import { EmptyState, SectionCard } from "@/components/saas-primitives"

type Customer = {
  station?: number
  stored?: number
  deposits?: { event: string; cents: number; station: number; at: number }[]
  pass_down?: number
  pass_up?: number
  exempt?: boolean
  effective_down?: number
  effective_up?: number
  hostname?: string | null
  client: number
  seen: number
  created: number
  pauses: number
  alias: string
  revision: number
  version: number
  down: number
  up: number
  ip: string | null
  points?: number
  topup?: "strict" | "latest" | "extend"
  kind?: "member" | "subscriber" | "guest"
  cap?: number
  expiry?: number
  ap?: boolean
  mac?: string
  last_ip?: string
  changed?: number
  ban?: string
  remaining: number
  paused: boolean
}

export type NetworkState = {
  neighbors?: {
    ip: string
    name?: string | null
    mac?: string | null
    bound: boolean
  }[]
  neighbor_cache?: boolean
  recipients?: [number, number][]
  gateway?: string
  transitions?: { at: number; state: string }[]
  lab: boolean
  held: boolean
  wan: boolean
  dns: boolean
  applied: boolean
  leases: string[]
  clients: Customer[]
}

type Write = (path: string, body: object) => Promise<void>

function LimitRow({
  user,
  write,
  held,
}: {
  user: Customer
  write: Write
  held: boolean
}) {
  const [draft, setDraft] = useState<Customer | null>(null)
  const [exempt, setExempt] = useState(Boolean(user.exempt))
  const [saving, setSaving] = useState(false)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!draft) return
    const values = new FormData(e.currentTarget)
    setSaving(true)
    try {
      await write("limits", {
        client: user.client,
        version: draft.version,
        exempt,
        down: Number(values.get("down")),
        up: Number(values.get("up")),
      })
      setDraft(null)
      toast.success(`Saved bandwidth limits for Client #${user.client}`)
    } catch (error) {
      toast.error((error as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const state = !user.remaining
    ? "Idle"
    : user.paused
      ? "Paused"
      : held
        ? "Protected"
        : "Active"
  const seconds = Math.ceil(user.remaining / 1000)

  return (
    <>
      <TableRow>
        <TableCell>
          <div className="font-semibold">
            Client #{user.client}
            {user.alias ? ` · ${user.alias}` : ""}
          </div>
          <div className="text-xs text-muted-foreground">
            {user.ip ?? "Browser session"}
          </div>
        </TableCell>
        <TableCell>
          <span
            className={
              "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium " +
              (state === "Active"
                ? "bg-teal-500/10 text-teal-600 dark:text-[#009689]"
                : state === "Paused" || state === "Protected"
                  ? "bg-orange-500/10 text-orange-600 dark:text-orange-400"
                  : "bg-muted text-muted-foreground")
            }
          >
            <span className="size-1.5 rounded-full shrink-0 bg-current" />
            {state}
          </span>
          {seconds > 0 && (
            <div className="text-xs text-muted-foreground mt-0.5 tabular-nums">
              {Math.floor(seconds / 60)}m {seconds % 60}s
            </div>
          )}
        </TableCell>
        <TableCell className="text-xs tabular-nums">
          <div className="flex items-center gap-1">
            <ArrowDown size={13} className="text-primary" />
            {user.effective_down ?? user.down} kbit/s
          </div>
          <div className="flex items-center gap-1 text-muted-foreground">
            <ArrowUp size={13} className="text-teal-600 dark:text-teal-400" />
            {user.effective_up ?? user.up} kbit/s
          </div>
        </TableCell>
        <TableCell className="text-right">
          <Button
            size="xs"
            disabled={saving}
            variant={draft ? "secondary" : "outline"}
            onClick={() => {
              if (draft) {
                setDraft(null)
              } else {
                setExempt(Boolean(user.exempt))
                setDraft(user)
              }
            }}
            aria-expanded={!!draft}
          >
            <SlidersHorizontal />
            {draft ? "Close" : "Limits"}
          </Button>
        </TableCell>
      </TableRow>
      {draft && (
        <TableRow className="bg-muted/25 hover:bg-muted/25">
          <TableCell colSpan={4} className="p-4 whitespace-normal">
            <form
              onSubmit={submit}
              className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] items-end"
            >
              {(["down", "up"] as const).map((field) => (
                <div key={field} className="space-y-1.5 min-w-0">
                  <Label className="text-xs">
                    {field === "down" ? "Download" : "Upload"} (kbit/s)
                  </Label>
                  <Input
                    name={field}
                    type="number"
                    min={128}
                    max={100000}
                    required
                    defaultValue={draft[field]}
                    className="bg-background"
                  />
                </div>
              ))}
              <Button
                size="sm"
                disabled={saving || draft.version !== user.version}
                className="h-9"
              >
                Save limits
              </Button>
              <label className="sm:col-span-3 flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
                <Checkbox
                  checked={exempt}
                  onCheckedChange={(v) => setExempt(v === true)}
                />
                Exclude from shared pool · device and pass caps still apply
              </label>
              {draft.version !== user.version && (
                <span className="sm:col-span-3 text-xs text-amber-600 dark:text-amber-400">
                  Limits changed elsewhere. Reopen to edit.
                </span>
              )}
            </form>
          </TableCell>
        </TableRow>
      )}
    </>
  )
}

export function NetworkPanel({
  network: n,
  write,
}: {
  network: NetworkState
  write: Write
}) {
  const [query, setQuery] = useState("")
  const [changing, setChanging] = useState(false)
  const filtered = n.clients.filter((c) =>
    ("client " + c.client + " " + c.alias + " " + (c.ip ?? "browser"))
      .toLowerCase()
      .includes(query.toLowerCase().trim())
  )

  async function simulate() {
    setChanging(true)
    try {
      await write("lab/outage", { offline: !n.held })
      toast.success(n.held ? "Test WAN restored" : "Simulated WAN outage active")
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setChanging(false)
    }
  }

  return (
    <div className="space-y-4">
      <ConnectedKpiBar
        items={[
          {
            id: "wan",
            label: "WAN",
            icon: Globe2,
            value: n.lab
              ? n.wan
                ? "Up"
                : "Down"
              : n.held
                ? "Sim Off"
                : "Sim Up",
            delta: n.lab ? (n.gateway ?? "—") : "Lab mode",
            deltaTone: n.wan && !n.held ? "positive" : "negative",
          },
          {
            id: "dhcp",
            label: "DHCP",
            icon: Cable,
            value: n.lab ? String(n.leases.length) : "0",
            delta: n.lab ? "Active leases" : "Not attached",
            deltaTone: "neutral",
          },
          {
            id: "dns",
            label: "DNS",
            icon: Network,
            value: n.lab ? (n.dns ? "OK" : "Down") : "Sim",
            delta: n.applied ? "Rules applied" : "Pending",
            deltaTone: n.dns ? "positive" : "neutral",
          },
          {
            id: "clients",
            label: "Clients",
            icon: SlidersHorizontal,
            value: n.clients.length,
            delta: n.held ? "Time held" : "Billing on",
            deltaTone: n.held ? "negative" : "positive",
          },
        ]}
      />

      <SectionCard
        title="Failover & WAN Log"
        action={
          !n.lab ? (
            <Button
              size="xs"
              variant={n.held ? "default" : "outline"}
              onClick={simulate}
              disabled={changing}
            >
              <WifiOff />
              {n.held ? "Restore WAN" : "Simulate Outage"}
            </Button>
          ) : (
            <Badge variant="secondary">LAN</Badge>
          )
        }
      >
        <Accordion type="single" collapsible>
          <AccordionItem value="wan-history" className="border-b-0">
            <AccordionTrigger className="py-2 text-xs text-muted-foreground hover:text-foreground hover:no-underline">
              WAN service history ({n.transitions?.length ?? 0} events)
            </AccordionTrigger>
            <AccordionContent>
              {n.transitions && n.transitions.length > 0 ? (
                <div className="divide-y rounded-lg border text-xs">
                  {n.transitions.map((t, i) => (
                    <div
                      key={i}
                      className="flex justify-between px-3 py-2 tabular-nums"
                    >
                      <span className="text-muted-foreground">
                        {new Date(t.at).toLocaleString("en-PH", {
                          timeZone: "Asia/Manila",
                        })}
                      </span>
                      <Badge variant="outline">{t.state}</Badge>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  No WAN state transitions recorded yet.
                </p>
              )}
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      </SectionCard>

      <SectionCard title="Client Bandwidth">
        <div className="relative">
          <Search
            size={15}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="search"
            placeholder="Find client, alias, or IP…"
            aria-label="Find client or IP"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="pl-9"
          />
        </div>
        {n.clients.length >= 128 && (
          <p className="text-xs text-muted-foreground">
            Showing recent clients, paid sessions and blocked devices.
          </p>
        )}
        {filtered.length ? (
          <div className="rounded-lg border overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/35 hover:bg-muted/35">
                  <TableHead>Client</TableHead>
                  <TableHead>Session</TableHead>
                  <TableHead>Effective Speed</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((c) => (
                  <LimitRow
                    key={c.client}
                    user={c}
                    write={write}
                    held={n.held}
                  />
                ))}
              </TableBody>
            </Table>
          </div>
        ) : (
          <EmptyState
            icon={Network}
            title={
              n.clients.length ? "No matching clients" : "No clients registered"
            }
            description="Open the customer portal to register a test browser."
          />
        )}
      </SectionCard>
    </div>
  )
}
