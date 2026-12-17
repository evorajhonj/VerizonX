import type * as React from "react"
import type { LucideIcon } from "lucide-react"
import { cn } from "@/lib/utils"

/* Monochrome 7-bar sparkline matching shadcndashboard.dev KPI cells */
export function MiniBars({
  values,
  className,
}: {
  values: number[]
  className?: string
}) {
  const safe = values.length ? values.slice(-7) : [18, 32, 24, 58, 42, 36, 50]
  const max = Math.max(1, ...safe)
  const peakIdx = safe.reduce(
    (best, v, idx, arr) => (v >= arr[best] ? idx : best),
    0
  )

  return (
    <div
      aria-hidden="true"
      className={cn("flex h-12 w-20 items-end justify-end gap-1.5 shrink-0", className)}
    >
      {safe.map((v, i) => {
        const pct = Math.max(18, Math.round((v / max) * 100))
        const isPeak = i === peakIdx && v > 0
        return (
          <span
            key={i}
            style={{ height: `${pct}%` }}
            className={cn(
              "w-[3px] rounded-full transition-all",
              isPeak ? "bg-foreground" : "bg-foreground/25"
            )}
          />
        )
      })}
    </div>
  )
}

/* Monochrome smooth curve sparkline matching shadcndashboard.dev KPI cells */
export function MiniLine({
  values,
  className,
}: {
  values: number[]
  className?: string
}) {
  const safe =
    values.length >= 2 ? values.slice(-8) : [25, 38, 30, 52, 44, 62, 54, 68]
  const min = Math.min(...safe)
  const max = Math.max(...safe)
  const span = Math.max(1, max - min)
  const w = 78
  const h = 42
  const padY = 6
  const pts = safe.map((v, i) => {
    const x = (i / (safe.length - 1)) * (w - 4) + 2
    const y = h - padY - ((v - min) / span) * (h - padY * 2)
    return [x, y] as const
  })

  let d = `M ${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1]
    const [x1, y1] = pts[i]
    const cx = ((x0 + x1) / 2).toFixed(1)
    d += ` C ${cx} ${y0.toFixed(1)}, ${cx} ${y1.toFixed(1)}, ${x1.toFixed(1)} ${y1.toFixed(1)}`
  }

  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 ${w} ${h}`}
      className={cn("h-12 w-20 shrink-0 overflow-visible", className)}
      fill="none"
    >
      <path
        d={d}
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="text-foreground/85"
      />
    </svg>
  )
}

/* Monochrome circular progress ring matching shadcndashboard.dev Attendance KPI */
export function MiniDonut({
  percent,
  className,
}: {
  percent: number
  className?: string
}) {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)))
  const r = 18
  const c = 2 * Math.PI * r
  const offset = c - (clamped / 100) * c

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 46 46"
      className={cn("size-12 shrink-0 -rotate-90", className)}
    >
      <circle
        cx="23"
        cy="23"
        r={r}
        fill="none"
        stroke="currentColor"
        strokeWidth="3.5"
        className="text-foreground/15"
      />
      <circle
        cx="23"
        cy="23"
        r={r}
        fill="none"
        stroke="currentColor"
        strokeWidth="3.5"
        strokeDasharray={c}
        strokeDashoffset={offset}
        strokeLinecap="round"
        className="text-foreground transition-all duration-500"
      />
    </svg>
  )
}

export interface KpiBarItem {
  id: string
  label: string
  icon: LucideIcon
  value: React.ReactNode
  delta?: string
  deltaTone?: "positive" | "negative" | "neutral"
  caption?: string
  visual?: React.ReactNode
  onClick?: () => void
}

/* 4-column joined hairline KPI strip (shadcndashboard.dev School Management pattern) */
export function ConnectedKpiBar({
  items,
  className,
}: {
  items: KpiBarItem[]
  className?: string
}) {
  return (
    <div
      className={cn(
        "rounded-xl border border-border bg-card overflow-hidden grid grid-cols-1 @lg/main:grid-cols-2 @4xl/main:grid-cols-4 divide-y @lg/main:divide-y-0 @4xl/main:divide-x divide-border",
        className
      )}
    >
      {items.map((item, idx) => {
        const Icon = item.icon
        const interactive = Boolean(item.onClick)
        return (
          <div
            key={item.id}
            onClick={item.onClick}
            role={interactive ? "button" : undefined}
            tabIndex={interactive ? 0 : undefined}
            onKeyDown={
              item.onClick
                ? (e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault()
                      item.onClick?.()
                    }
                  }
                : undefined
            }
            className={cn(
              "flex flex-col min-w-0 transition-colors",
              idx % 2 === 1 && "@lg/main:border-l @4xl/main:border-l-0 border-border",
              idx >= 2 && "@lg/main:border-t @4xl/main:border-t-0 border-border",
              interactive &&
                "cursor-pointer hover:bg-muted/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            )}
          >
            <div className="flex items-center gap-2 border-b border-border px-4 py-2.5">
              <Icon className="size-3.5 text-muted-foreground shrink-0" />
              <span className="text-xs font-medium text-muted-foreground truncate">
                {item.label}
              </span>
            </div>
            <div className="flex items-end justify-between gap-3 px-4 py-4 flex-1">
              <div className="min-w-0 space-y-1">
                <div className="text-2xl font-semibold tracking-tight tabular-nums leading-none">
                  {item.value}
                </div>
                {item.delta && (
                  <p
                    className={cn(
                      "text-xs font-medium tabular-nums pt-0.5 truncate",
                      item.deltaTone === "negative"
                        ? "text-destructive"
                        : item.deltaTone === "neutral"
                          ? "text-muted-foreground"
                          : "text-teal-600 dark:text-[#009689]"
                    )}
                  >
                    {item.delta}
                  </p>
                )}
                {item.caption && (
                  <p className="text-xs text-muted-foreground truncate">
                    {item.caption}
                  </p>
                )}
              </div>
              {item.visual}
            </div>
          </div>
        )
      })}
    </div>
  )
}

export interface DonutSegment {
  label: string
  value: number
  formatted?: string
  opacityClass: string
  strokeOpacity: number
}

/* Segmented monochrome radial donut card (shadcndashboard.dev Grade Distribution pattern) */
export function RadialBreakdownCard({
  title,
  icon: Icon,
  totalLabel,
  totalValue,
  totalSublabel,
  segments,
  action,
  className,
}: {
  title: string
  icon: LucideIcon
  totalLabel: string
  totalValue: string | number
  totalSublabel: string
  segments: DonutSegment[]
  action?: React.ReactNode
  className?: string
}) {
  const sum = segments.reduce((acc, s) => acc + Math.max(0, s.value), 0)
  const r = 68
  const c = 2 * Math.PI * r
  const gap = 4
  const activeSegs =
    sum > 0
      ? segments
      : segments.map((s) => ({ ...s, value: 1 }))
  const effectiveSum = activeSegs.reduce((acc, s) => acc + Math.max(0, s.value), 0)

  let cursor = 0
  const arcs = activeSegs.map((seg) => {
    const share = effectiveSum > 0 ? Math.max(0, seg.value) / effectiveSum : 0
    const len = Math.max(0, share * c - (share > 0 ? gap : 0))
    const offset = -cursor
    cursor += share * c
    return { seg, len, offset, pct: sum > 0 ? Math.round((seg.value / sum) * 100) : 0 }
  })

  return (
    <div
      className={cn(
        "rounded-xl border border-border bg-card flex flex-col min-w-0",
        className
      )}
    >
      <div className="flex items-center justify-between gap-2 border-b border-border px-5 py-3.5">
        <div className="flex items-center gap-2 min-w-0">
          <Icon className="size-4 text-muted-foreground shrink-0" />
          <h3 className="text-sm font-semibold tracking-tight truncate">
            {title}
          </h3>
        </div>
        {action}
      </div>

      <div className="flex flex-1 flex-col justify-between p-5 gap-5">
        <div className="relative mx-auto flex items-center justify-center size-44">
          <svg
            viewBox="0 0 168 168"
            className="size-full -rotate-90"
            aria-label={title}
          >
            <circle
              cx="84"
              cy="84"
              r={r}
              fill="none"
              stroke="currentColor"
              strokeWidth="14"
              className="text-foreground/10"
            />
            {arcs.map(({ seg, len, offset }) =>
              len > 0 ? (
                <circle
                  key={seg.label}
                  cx="84"
                  cy="84"
                  r={r}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="14"
                  strokeDasharray={`${len} ${c}`}
                  strokeDashoffset={offset}
                  strokeOpacity={sum > 0 ? seg.strokeOpacity : seg.strokeOpacity * 0.45}
                  className="text-foreground transition-all duration-500"
                />
              ) : null
            )}
          </svg>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
              {totalLabel}
            </span>
            <span className="text-2xl font-bold tracking-tight tabular-nums mt-0.5">
              {totalValue}
            </span>
            <span className="text-xs text-muted-foreground">
              {totalSublabel}
            </span>
          </div>
        </div>

        <div className="space-y-2.5">
          {segments.map((seg, i) => {
            const pct = arcs[i]?.pct ?? 0
            return (
              <div
                key={seg.label}
                className="flex items-center justify-between gap-3 text-xs"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={cn(
                      "h-3.5 w-1.5 rounded-full shrink-0",
                      seg.opacityClass
                    )}
                  />
                  <span className="text-muted-foreground truncate">
                    {seg.label}
                  </span>
                </div>
                <div className="flex items-center gap-2.5 shrink-0 tabular-nums">
                  <span className="font-semibold text-foreground">
                    {seg.formatted ?? seg.value}
                  </span>
                  <span className="w-9 text-right text-muted-foreground">
                    {pct}%
                  </span>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
