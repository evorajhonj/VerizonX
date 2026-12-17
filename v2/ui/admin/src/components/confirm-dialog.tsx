import * as React from "react"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

type ConfirmOptions = {
  title: string
  description: string
  confirmLabel?: string
  cancelLabel?: string
  destructive?: boolean
}

type PromptOptions = {
  title: string
  description?: string
  label?: string
  placeholder?: string
  defaultValue?: string
  maxLength?: number
  confirmLabel?: string
}

type DialogContextValue = {
  confirm: (opts: ConfirmOptions) => Promise<boolean>
  prompt: (opts: PromptOptions) => Promise<string | null>
}

const DialogContext = React.createContext<DialogContextValue | null>(null)

export function useDialogs() {
  const ctx = React.useContext(DialogContext)
  if (!ctx) throw new Error("useDialogs must be used inside DialogHostProvider")
  return ctx
}

export function DialogHostProvider({
  children,
}: {
  children: React.ReactNode
}) {
  const [confirmState, setConfirmState] = React.useState<{
    opts: ConfirmOptions
    resolve: (v: boolean) => void
  } | null>(null)

  const [promptState, setPromptState] = React.useState<{
    opts: PromptOptions
    value: string
    resolve: (v: string | null) => void
  } | null>(null)

  const confirm = React.useCallback((opts: ConfirmOptions) => {
    return new Promise<boolean>((resolve) => {
      setConfirmState({ opts, resolve })
    })
  }, [])

  const prompt = React.useCallback((opts: PromptOptions) => {
    return new Promise<string | null>((resolve) => {
      setPromptState({ opts, value: opts.defaultValue ?? "", resolve })
    })
  }, [])

  const value = React.useMemo(() => ({ confirm, prompt }), [confirm, prompt])

  return (
    <DialogContext.Provider value={value}>
      {children}

      <AlertDialog
        open={!!confirmState}
        onOpenChange={(open) => {
          if (!open && confirmState) {
            confirmState.resolve(false)
            setConfirmState(null)
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirmState?.opts.title}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirmState?.opts.description}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              onClick={() => {
                confirmState?.resolve(false)
                setConfirmState(null)
              }}
            >
              {confirmState?.opts.cancelLabel ?? "Cancel"}
            </AlertDialogCancel>
            <AlertDialogAction
              variant={confirmState?.opts.destructive ? "destructive" : "default"}
              onClick={() => {
                confirmState?.resolve(true)
                setConfirmState(null)
              }}
            >
              {confirmState?.opts.confirmLabel ?? "Continue"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog
        open={!!promptState}
        onOpenChange={(open) => {
          if (!open && promptState) {
            promptState.resolve(null)
            setPromptState(null)
          }
        }}
      >
        <DialogContent>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (!promptState) return
              promptState.resolve(promptState.value)
              setPromptState(null)
            }}
            className="space-y-4"
          >
            <DialogHeader>
              <DialogTitle>{promptState?.opts.title}</DialogTitle>
              {promptState?.opts.description && (
                <DialogDescription>
                  {promptState.opts.description}
                </DialogDescription>
              )}
            </DialogHeader>
            <div className="space-y-1.5">
              {promptState?.opts.label && (
                <Label htmlFor="vx-prompt-input">
                  {promptState.opts.label}
                </Label>
              )}
              <Input
                id="vx-prompt-input"
                autoFocus
                value={promptState?.value ?? ""}
                maxLength={promptState?.opts.maxLength}
                placeholder={promptState?.opts.placeholder}
                onChange={(e) =>
                  setPromptState((prev) =>
                    prev ? { ...prev, value: e.target.value } : null
                  )
                }
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  promptState?.resolve(null)
                  setPromptState(null)
                }}
              >
                Cancel
              </Button>
              <Button type="submit">
                {promptState?.opts.confirmLabel ?? "Confirm"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </DialogContext.Provider>
  )
}
