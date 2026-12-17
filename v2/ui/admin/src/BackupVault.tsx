import { useState } from "react"
import { toast } from "sonner"
import { Lock, ShieldAlert, Upload } from "lucide-react"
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
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useDialogs } from "@/components/confirm-dialog"
import { SectionCard } from "@/components/saas-primitives"

const limit = 64 * 1024 * 1024
const magic = new TextEncoder().encode("VXBACK01")
const headerSize = magic.length + 16 + 12

async function derive(pass: string, header: Uint8Array<ArrayBuffer>) {
  const secret = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(pass),
    "PBKDF2",
    false,
    ["deriveKey"]
  )
  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: header.slice(8, 24),
      hash: "SHA-256",
      iterations: 600000,
    },
    secret,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  )
}

async function hash(data: ArrayBuffer) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", data))
  return Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("")
}

function format(header: Uint8Array<ArrayBuffer>) {
  return {
    name: "AES-GCM",
    iv: header.slice(24),
    additionalData: header,
    tagLength: 128,
  }
}

type Props = { copies: [string, string][]; restore: boolean }

export function BackupVault({ copies, restore }: Props) {
  const dialogs = useDialogs()
  const [busy, lock] = useState(false)
  const [mode, select] = useState<"save" | "open">("save")
  const [snapshotName, setSnapshotName] = useState(copies[0]?.[0] ?? "")
  const save = mode === "save"

  if (!window.isSecureContext || !crypto.subtle) {
    return (
      <Alert variant="warning">
        <ShieldAlert />
        <AlertDescription>
          Use HTTPS or localhost (WebCrypto secure context) for client-side
          AES-256-GCM encrypted backup export and recovery.
        </AlertDescription>
      </Alert>
    )
  }

  return (
    <SectionCard
      title="Encrypted Vault (.vxb)"
      action={
        <Tabs
          value={mode}
          onValueChange={(v) => select(v as "save" | "open")}
        >
          <TabsList>
            <TabsTrigger value="save" disabled={busy}>
              Export
            </TabsTrigger>
            {restore && (
              <TabsTrigger value="open" disabled={busy}>
                Recover
              </TabsTrigger>
            )}
          </TabsList>
        </Tabs>
      }
    >
      {save && !copies.length ? (
        <p className="text-sm text-muted-foreground">
          Create a verified database backup first to export an encrypted archive.
        </p>
      ) : (
        <form
          className="space-y-4"
          key={mode}
          onSubmit={async (e) => {
            e.preventDefault()
            const form = e.currentTarget
            if (busy) return
            const values = new FormData(form)
            const pass = String(values.get("password"))
            if (save && pass !== values.get("repeat")) {
              toast.error("Passphrases do not match.")
              return
            }
            lock(true)
            try {
              if (save) {
                const file = snapshotName || copies[0]?.[0] || ""
                const expected = copies.find(([name]) => name === file)?.[1]
                if (!expected) throw Error()
                const response = await fetch(
                  "/api/v2/backups/" + encodeURIComponent(file),
                  { cache: "no-store", redirect: "error" }
                )
                if (
                  !response.ok ||
                  Number(response.headers.get("content-length")) > limit
                )
                  throw Error()
                const data = await response.arrayBuffer()
                if (data.byteLength > limit || (await hash(data)) !== expected)
                  throw Error()
                const header = crypto.getRandomValues(
                  new Uint8Array(headerSize)
                )
                header.set(magic)
                const ciphertext = await crypto.subtle.encrypt(
                  format(header),
                  await derive(pass, header),
                  data
                )
                const url = URL.createObjectURL(
                  new Blob([header, ciphertext], {
                    type: "application/octet-stream",
                  })
                )
                const a = document.createElement("a")
                a.href = url
                a.download = file + ".vxb"
                a.click()
                setTimeout(() => URL.revokeObjectURL(url), 30000)
                toast.success("Encrypted .vxb download started")
              } else {
                const file = values.get("archive")
                if (
                  !restore ||
                  !(file instanceof File) ||
                  file.size > limit + headerSize + 16 ||
                  file.size <= headerSize + 16
                )
                  throw Error()
                const bytes = new Uint8Array(await file.arrayBuffer())
                if (!magic.every((b, i) => bytes[i] === b)) throw Error()
                const header = bytes.slice(0, headerSize)
                const data = await crypto.subtle.decrypt(
                  format(header),
                  await derive(pass, header),
                  bytes.subarray(headerSize)
                )
                if (
                  new TextDecoder().decode(data.slice(0, 16)) !==
                  "SQLite format 3\0"
                )
                  throw Error()
                const ok = await dialogs.confirm({
                  title: "Stage decrypted database for offline recovery?",
                  description:
                    "Replaces any currently staged restore archive on the gateway.",
                  confirmLabel: "Stage snapshot",
                  destructive: true,
                })
                if (!ok) return
                const response = await fetch("/api/v2/uploads/restore", {
                  method: "POST",
                  redirect: "error",
                  headers: { "x-vx2": "local", "x-confirm": await hash(data) },
                  body: data,
                })
                if (response.ok) {
                  toast.success(
                    "Snapshot staged. Apply in offline recovery mode."
                  )
                } else {
                  toast.error("Gateway rejected the snapshot.")
                }
              }
              form.reset()
            } catch {
              toast.error(
                save
                  ? "Cannot export. Verify the snapshot and connection."
                  : "Cannot open backup. Check passphrase, file, and connection."
              )
            } finally {
              lock(false)
            }
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            {save ? (
              <div className="space-y-1.5 sm:col-span-2">
                <Label className="text-xs text-muted-foreground">
                  Verified snapshot
                </Label>
                <Select
                  value={snapshotName || copies[0]?.[0] || ""}
                  onValueChange={setSnapshotName}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Choose snapshot" />
                  </SelectTrigger>
                  <SelectContent>
                    {copies.map(([name]) => (
                      <SelectItem key={name} value={name}>
                        {name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : (
              <div className="space-y-1.5 sm:col-span-2">
                <Label className="text-xs text-muted-foreground">
                  Encrypted archive (.vxb)
                </Label>
                <Input type="file" name="archive" required accept=".vxb" />
              </div>
            )}
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">
                Passphrase (15+ chars)
              </Label>
              <Input
                name="password"
                type="password"
                autoComplete="new-password"
                required
                minLength={15}
                maxLength={256}
              />
            </div>
            {save && (
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">
                  Repeat passphrase
                </Label>
                <Input
                  name="repeat"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={15}
                  maxLength={256}
                />
              </div>
            )}
          </div>
          <Button size="sm" disabled={busy}>
            {save ? <Lock /> : <Upload />}
            {busy
              ? "Working…"
              : save
                ? "Download encrypted copy"
                : "Decrypt and stage"}
          </Button>
        </form>
      )}
    </SectionCard>
  )
}
