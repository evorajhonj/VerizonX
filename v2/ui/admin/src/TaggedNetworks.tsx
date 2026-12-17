import { useState } from "react"
import { toast } from "sonner"
import { AlertTriangle, Plus, RotateCcw, Trash2 } from "lucide-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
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
import { EmptyState, SectionCard } from "@/components/saas-primitives"
import { Network } from "lucide-react"

type Segment = {
  tag: number
  role: string
  subnet: string
  first: number
  last: number
}
export type VlanPlan = { version: number; segments: Segment[] }

export function TaggedNetworks({
  saved,
  send,
}: {
  saved: VlanPlan
  send: (v: VlanPlan) => Promise<void>
}) {
  const [plan, set] = useState(saved)
  const [busy, lock] = useState(false)
  const rows = plan.segments
  const change = (segments: Segment[]) => set({ ...plan, segments })
  const patch = (index: number, v: Partial<Segment>) =>
    change(rows.map((r, i) => (i === index ? { ...r, ...v } : r)))
  const stale = saved.version !== plan.version

  return (
    <SectionCard
      title="VLANs"
      action={
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy || stale || rows.length >= 8}
          onClick={() => {
            let tag = 101
            while (
              rows.some(
                (r) => r.tag === tag || r.subnet === "10.2." + tag + ".0/24"
              )
            )
              tag++
            change([
              ...rows,
              { role: "lan", tag, subnet: "10.2." + tag + ".0/24", first: 20, last: 99 },
            ])
          }}
        >
          <Plus />
          Add VLAN
        </Button>
      }
    >
      {stale && (
        <Alert variant="warning">
          <AlertTriangle />
          <AlertDescription>
            VLAN profile changed externally. Reload saved networks before staging.
          </AlertDescription>
        </Alert>
      )}
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault()
          if (stale || busy) return
          if (
            new Set(rows.map((r) => r.tag)).size !== rows.length ||
            new Set(rows.map((r) => r.subnet)).size !== rows.length ||
            rows.filter((r) => r.role === "wan").length > 1 ||
            rows.some(
              (r) =>
                r.tag === 15 ||
                r.first > r.last ||
                r.subnet === "10.15.0.0/24"
            )
          ) {
            toast.error(
              "Check tags, subnets and pool order. Only one tagged WAN is allowed."
            )
            return
          }
          lock(true)
          try {
            await send(plan)
            set({ ...plan, version: plan.version + 1 })
            toast.success("Tagged networks staged for next VM boot")
          } catch (err) {
            toast.error(
              err instanceof Error ? err.message : "Could not stage networks."
            )
          } finally {
            lock(false)
          }
        }}
      >
        {!rows.length ? (
          <EmptyState
            icon={Network}
            title="No tagged VLANs configured"
            description="Click Add VLAN to create isolated 802.1Q segments for next boot."
          />
        ) : (
          <div className="space-y-3">
            {rows.map((row, i) => (
              <fieldset
                key={i}
                disabled={busy || stale}
                className="grid grid-cols-2 items-end gap-3 rounded-lg border bg-muted/20 p-3.5 md:grid-cols-6"
              >
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">
                    VLAN ID
                  </Label>
                  <Input
                    required
                    type="number"
                    min={1}
                    max={4094}
                    value={row.tag || ""}
                    onChange={(e) => patch(i, { tag: +e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">Role</Label>
                  <Select
                    disabled={busy || stale}
                    value={row.role}
                    onValueChange={(v) => patch(i, { role: v })}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="lan">LAN</SelectItem>
                      <SelectItem value="bridge">Bridge</SelectItem>
                      <SelectItem value="wan">WAN</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5 col-span-2">
                  <Label className="text-xs text-muted-foreground">
                    Subnet
                  </Label>
                  <Input
                    required
                    placeholder="10.2.0.0/24"
                    value={row.subnet}
                    onChange={(e) => patch(i, { subnet: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">
                    {row.role === "wan" ? "Accept from" : "DHCP start"}
                  </Label>
                  <Input
                    required
                    type="number"
                    min={2}
                    max={254}
                    value={row.first || ""}
                    onChange={(e) => patch(i, { first: +e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">
                    {row.role === "wan" ? "Accept to" : "DHCP end"}
                  </Label>
                  <div className="flex gap-1.5">
                    <Input
                      required
                      type="number"
                      min={2}
                      max={254}
                      value={row.last || ""}
                      onChange={(e) => patch(i, { last: +e.target.value })}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label="Remove VLAN"
                      onClick={() => change(rows.filter((_, j) => i !== j))}
                    >
                      <Trash2 className="size-4 text-destructive" />
                    </Button>
                  </div>
                </div>
              </fieldset>
            ))}
          </div>
        )}

        <div className="flex flex-wrap gap-2 pt-2 border-t">
          <Button
            size="sm"
            disabled={
              busy || stale || JSON.stringify(plan) === JSON.stringify(saved)
            }
          >
            Stage networks
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => set(saved)}
          >
            <RotateCcw />
            Reload saved
          </Button>
        </div>
      </form>
    </SectionCard>
  )
}
