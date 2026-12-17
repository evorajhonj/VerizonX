import { useState, type FormEvent } from "react"
import { toast } from "sonner"
import { KeyRound, ShieldCheck, Trash2 } from "lucide-react"
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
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
import { CopyButton, SectionCard } from "@/components/saas-primitives"

export type Owner = {
  limits?: { failures: number; seconds: number; revision: number }
  retention: number
  name: string
  enabled: boolean
  left: number
  history: { at: number; detail: string }[]
}

const options = {
  credentials: "Change credentials",
  limits: "Sign-in rate limits",
  recovery: "Replace offline recovery key",
  prepare: "Generate one-time sign-in codes",
  disable: "Disable sign-in codes",
  revoke: "Sign out other owner sessions",
  activate: "Activate saved codes",
}
type Action = keyof typeof options

export function Account({
  profile,
  send,
  refresh,
}: {
  profile: Owner
  send: (v: object) => Promise<{ key?: string; codes?: string[] }>
  refresh: () => Promise<unknown>
}) {
  const dialogs = useDialogs()
  const [action, choose] = useState<Action>("credentials")
  const [key, display] = useState("")
  const [codes, show] = useState<string[]>([])
  const [busy, lock] = useState(false)

  function reset() {
    show([])
    choose("credentials")
  }

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const fields = new FormData(form)
    if (
      action === "credentials" &&
      fields.get("password") !== fields.get("repeat")
    ) {
      toast.error("Passwords do not match.")
      return
    }
    if (action === "disable") {
      const ok = await dialogs.confirm({
        title: "Disable one-time sign-in codes?",
        description:
          "Removes the secondary sign-in challenge and invalidates all unused codes.",
        confirmLabel: "Disable codes",
        destructive: true,
      })
      if (!ok) return
    }
    fields.delete("repeat")
    display("")
    lock(true)
    try {
      const result = await send(
        action === "limits"
          ? {
              action,
              current: fields.get("current"),
              limits: {
                revision: profile.limits?.revision ?? 0,
                failures: Number(fields.get("failures")),
                seconds: Number(fields.get("seconds")),
              },
            }
          : { action, ...Object.fromEntries(fields) }
      )
      form.reset()
      if (result.key) display(result.key)
      if (result.codes) {
        show(result.codes)
        choose("activate")
        toast.info("Save the 20 codes below and confirm the first code")
      } else {
        reset()
        toast.success("Owner security settings updated")
        await refresh()
      }
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      lock(false)
    }
  }

  return (
    <SectionCard
      title={`Owner · ${profile.name}`}
      action={
        <Badge variant={profile.enabled ? "default" : "secondary"}>
          <ShieldCheck className="size-3" />
          {profile.enabled ? `${profile.left} codes` : "2FA off"}
        </Badge>
      }
    >
      {key && (
        <Alert>
          <KeyRound />
          <AlertTitle>Save offline recovery key now</AlertTitle>
          <AlertDescription className="w-full space-y-2 mt-1">
            <p className="text-xs">
              Password changes invalidate this key. Store it outside this
              gateway.
            </p>
            <div className="flex items-center gap-2 rounded-md border bg-background px-3 py-2 w-full">
              <code className="font-mono text-xs break-all flex-1 select-all">
                {key}
              </code>
              <CopyButton value={key} label="Recovery key copied" />
            </div>
            <Button size="xs" variant="outline" onClick={() => display("")}>
              Hide key
            </Button>
          </AlertDescription>
        </Alert>
      )}

      <form key={action} onSubmit={save} className="space-y-4">
        <fieldset className="space-y-3.5" disabled={busy}>
          {action !== "activate" && (
            <div className="space-y-1.5 max-w-md">
              <Label className="text-xs text-muted-foreground">
                Account action
              </Label>
              <Select
                disabled={busy}
                value={action}
                onValueChange={(v) => choose(v as Action)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(options) as Action[])
                    .filter(
                      (k) =>
                        k !== "activate" && (k !== "disable" || profile.enabled)
                    )
                    .map((k) => (
                      <SelectItem key={k} value={k}>
                        {options[k]}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {action === "limits" && (
            <div className="grid sm:grid-cols-2 gap-3 max-w-xl">
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">
                  Failed attempts (3–5)
                </Label>
                <Input
                  type="number"
                  min={3}
                  max={5}
                  name="failures"
                  defaultValue={profile.limits?.failures ?? 5}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">
                  Rolling window (seconds)
                </Label>
                <Input
                  type="number"
                  min={60}
                  max={900}
                  name="seconds"
                  defaultValue={profile.limits?.seconds ?? 60}
                  required
                />
              </div>
            </div>
          )}

          {action === "credentials" && (
            <div className="grid sm:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">
                  Owner username
                </Label>
                <Input
                  required
                  defaultValue={profile.name}
                  name="username"
                  autoComplete="username"
                  maxLength={48}
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">
                  New password (15+ chars)
                </Label>
                <Input
                  required
                  type="password"
                  autoComplete="new-password"
                  minLength={15}
                  name="password"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">
                  Confirm new password
                </Label>
                <Input
                  required
                  type="password"
                  autoComplete="new-password"
                  minLength={15}
                  name="repeat"
                />
              </div>
            </div>
          )}

          {action === "activate" && (
            <div className="space-y-3 rounded-lg border bg-muted/25 p-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-muted-foreground">
                  Save privately. Enter the first code within 10 minutes to
                  activate the remaining 20.
                </p>
                <CopyButton value={codes.join("\n")} label="All codes copied" />
              </div>
              <Textarea
                aria-label="Private code list"
                className="font-mono text-xs"
                readOnly
                rows={7}
                value={codes.join("\n")}
                onFocus={(e) => e.target.select()}
              />
              <div className="grid sm:grid-cols-[1fr_auto] gap-2.5 items-end">
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">
                    First saved code
                  </Label>
                  <Input
                    required
                    type="password"
                    autoComplete="off"
                    name="confirm"
                    pattern={codes[0]}
                  />
                </div>
                <Button
                  type="button"
                  size="sm"
                  className="h-9"
                  variant="outline"
                  onClick={reset}
                >
                  Discard list
                </Button>
              </div>
            </div>
          )}

          <div className="space-y-1.5 max-w-md">
            <Label className="text-xs text-muted-foreground">
              Current owner password
            </Label>
            <Input
              required
              type="password"
              autoComplete="current-password"
              name="current"
            />
          </div>

          {action !== "prepare" && (
            <p className="text-xs text-muted-foreground">
              Other active owner sessions will be signed out upon saving.
            </p>
          )}

          <Button size="sm" disabled={busy}>
            {options[action]}
          </Button>
        </fieldset>
      </form>

      <Accordion type="single" collapsible className="border-t pt-1">
        <AccordionItem value="signins" className="border-b-0">
          <AccordionTrigger className="py-2.5 text-xs text-muted-foreground hover:text-foreground hover:no-underline">
            Recent owner sign-ins ({profile.history.length})
          </AccordionTrigger>
          <AccordionContent>
            {profile.history.length ? (
              <div className="rounded-lg border overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/35 hover:bg-muted/35">
                      <TableHead>Timestamp (PHT)</TableHead>
                      <TableHead>Event</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {profile.history.map((r, i) => (
                      <TableRow key={i}>
                        <TableCell className="text-xs text-muted-foreground tabular-nums">
                          {new Date(r.at).toLocaleString("en-PH", {
                            timeZone: "Asia/Manila",
                          })}
                        </TableCell>
                        <TableCell className="text-sm">{r.detail}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                No sign-in history recorded.
              </p>
            )}
          </AccordionContent>
        </AccordionItem>
      </Accordion>
    </SectionCard>
  )
}

type Preview = { count: number; preview?: string }

export function Cleanup({
  retention,
  send,
  refresh,
}: {
  retention?: number
  send: (body: object) => Promise<Preview>
  refresh: () => void
}) {
  const dialogs = useDialogs()
  const audit = retention !== undefined
  const [days, set] = useState(retention ?? 30)
  const [busy, lock] = useState(false)

  async function apply(e: FormEvent) {
    e.preventDefault()
    lock(true)
    try {
      if (audit) {
        if (days !== 0 && days < 7) {
          toast.error("Choose 0 or at least 7 days.")
          return
        }
        if (days) {
          const ok = await dialogs.confirm({
            title: `Prune audit logs older than ${days} days?`,
            description:
              "Older audit records will be permanently removed at the next scheduled cleanup. The latest 100 entries are always retained.",
            confirmLabel: "Save retention",
            destructive: true,
          })
          if (!ok) return
        }
        await send({ action: "retention", days, previous: retention })
        toast.success("Activity retention saved")
      } else {
        const { count, preview } = await send({ action: "cleanup", days })
        if (!count || !preview) {
          toast.info("No eligible inactive devices found")
          return
        }
        const ok = await dialogs.confirm({
          title: `Clear ${count} finished guest profiles?`,
          description: `Profiles inactive for ${days} days will have their device links and aliases removed. Balances, bans, and members stay protected.`,
          confirmLabel: `Clear ${count} profiles`,
          destructive: true,
        })
        if (!ok) return
        const cleared = await send({
          action: "cleanup",
          days,
          confirm: preview,
        })
        toast.success(`Cleared ${cleared.count} finished profiles`)
      }
      refresh()
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      lock(false)
    }
  }

  return (
    <SectionCard
      title={audit ? "Audit log retention" : "Inactive guest cleanup"}
      description={
        audit
          ? "0 keeps all logs forever. Daily cleanup retains at least the latest 100 entries. Sales records are kept separately."
          : "Prunes up to 500 zero-time guest profiles. Connected devices, stored credit, points, bans, and members are protected."
      }
    >
      <form
        className="grid gap-3 sm:grid-cols-[1fr_auto] items-end max-w-lg"
        onSubmit={apply}
      >
        <div className="space-y-1.5">
          <Label className="text-xs text-muted-foreground">
            {audit
              ? "Retention period (days)"
              : "Finished device inactivity (days)"}
          </Label>
          <Input
            required
            type="number"
            value={Number.isNaN(days) ? "" : days}
            min={audit ? 0 : 1}
            max={3650}
            onChange={(e) => set(e.target.valueAsNumber)}
          />
        </div>
        <Button
          size="sm"
          className="h-9"
          variant={audit ? "default" : "outline"}
          disabled={busy || days === retention}
        >
          {!audit && <Trash2 />}
          {audit ? "Save retention" : "Preview cleanup"}
        </Button>
      </form>
    </SectionCard>
  )
}
