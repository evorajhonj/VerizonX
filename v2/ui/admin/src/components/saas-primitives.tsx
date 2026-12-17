import * as React from "react"
import { Check, Copy, type LucideIcon } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Switch } from "@/components/ui/switch"
import { cn } from "@/lib/utils"

export function StatCard({
  label,
  value,
  sublabel,
  badge,
  icon: Icon,
  accent,
  onClick,
  className,
}: {
  label: string
  value: React.ReactNode
  sublabel?: React.ReactNode
  badge?: React.ReactNode
  icon?: LucideIcon
  accent?: boolean
  onClick?: () => void
  className?: string
}) {
  return (
    <Card
      onClick={onClick}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault()
                onClick()
              }
            }
          : undefined
      }
      className={cn(
        "@container/card gap-1.5 py-5 shadow-none transition-colors",
        accent && "border-border",
        onClick &&
          "cursor-pointer hover:border-foreground/25 hover:bg-muted/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className
      )}
    >
      <CardHeader className="flex flex-row items-center justify-between space-y-0 px-5 pb-1">
        <CardTitle className="text-sm font-medium text-foreground">
          {label}
        </CardTitle>
        {badge ?? (Icon ? <Icon className="size-4 text-muted-foreground" /> : null)}
      </CardHeader>
      <CardContent className="px-5">
        <div className="text-2xl font-bold tracking-tight tabular-nums">
          {value}
        </div>
        {sublabel && (
          <p className="mt-1 text-xs text-muted-foreground">{sublabel}</p>
        )}
      </CardContent>
    </Card>
  )
}

export function ToggleRow({
  title,
  description,
  checked,
  onCheckedChange,
  disabled,
  id,
}: {
  title: string
  description?: string
  checked: boolean
  onCheckedChange: (checked: boolean) => void
  disabled?: boolean
  id?: string
}) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-lg border bg-card/50 px-3.5 py-3">
      <div className="space-y-0.5 min-w-0">
        <label
          htmlFor={id}
          className="text-sm font-medium leading-none cursor-pointer"
        >
          {title}
        </label>
        {description && (
          <p className="text-xs text-muted-foreground leading-relaxed">
            {description}
          </p>
        )}
      </div>
      <Switch
        id={id}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onCheckedChange}
      />
    </div>
  )
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon: LucideIcon
  title: string
  description?: string
  action?: React.ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-lg border border-dashed px-4 py-6 text-center",
        className
      )}
    >
      <Icon className="size-5 text-muted-foreground mb-2" />
      <p className="text-sm font-medium">{title}</p>
      {description && (
        <p className="mt-0.5 max-w-xs text-xs text-muted-foreground">
          {description}
        </p>
      )}
      {action && <div className="mt-3">{action}</div>}
    </div>
  )
}

export function CopyButton({
  value,
  label = "Copied to clipboard",
  size = "icon-xs",
  className,
}: {
  value: string
  label?: string
  size?: "xs" | "sm" | "icon-xs" | "icon-sm"
  className?: string
}) {
  const [copied, setCopied] = React.useState(false)

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      toast.success(label)
      setTimeout(() => setCopied(false), 1600)
    } catch {
      toast.error("Could not copy to clipboard")
    }
  }

  return (
    <Button
      type="button"
      variant="ghost"
      size={size}
      className={className}
      onClick={() => void handleCopy()}
      aria-label="Copy"
    >
      {copied ? (
        <Check className="size-3.5 text-emerald-600 dark:text-emerald-400" />
      ) : (
        <Copy className="size-3.5" />
      )}
    </Button>
  )
}

export function SectionCard({
  title,
  description,
  icon: Icon,
  action,
  children,
  className,
}: {
  title: string
  description?: string
  icon?: LucideIcon
  action?: React.ReactNode
  children: React.ReactNode
  className?: string
}) {
  return (
    <Card className={cn("gap-0 py-0 shadow-none min-w-0 overflow-hidden", className)}>
      <CardHeader className="flex flex-row items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div className="min-w-0">
          <CardTitle className="flex items-center gap-2 text-sm font-semibold tracking-tight">
            {Icon && <Icon className="size-4 text-muted-foreground shrink-0" />}
            <span className="truncate">{title}</span>
          </CardTitle>
          {description && (
            <CardDescription className="text-xs mt-0.5">{description}</CardDescription>
          )}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </CardHeader>
      <CardContent className="p-4 space-y-3.5">{children}</CardContent>
    </Card>
  )
}
