import { useId } from "react"
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"

export interface OverviewPoint {
  axis: string
  revenue: number
}

export function Overview({
  data,
  mode = "area",
}: {
  data: OverviewPoint[]
  mode?: "area" | "bar"
}) {
  const uid = useId().replace(/:/g, "")
  const gradId = `vx-rev-${uid}`
  const hasValue = data.some((d) => d.revenue > 0)
  const plotData = data.length
    ? data
    : [
        { axis: "Mon", revenue: 0 },
        { axis: "Tue", revenue: 0 },
        { axis: "Wed", revenue: 0 },
        { axis: "Thu", revenue: 0 },
        { axis: "Fri", revenue: 0 },
      ]

  const commonTooltip = (
    <Tooltip
      cursor={
        mode === "bar"
          ? { fill: "var(--muted)", opacity: 0.35 }
          : { stroke: "var(--border)", strokeWidth: 1 }
      }
      contentStyle={{
        background: "var(--popover)",
        color: "var(--popover-foreground)",
        border: "1px solid var(--border)",
        borderRadius: 10,
        fontSize: 12,
      }}
      formatter={(amount) => [`₱${Number(amount).toFixed(2)}`, "Settled"]}
    />
  )

  return (
    <ResponsiveContainer width="100%" height={290}>
      {mode === "bar" ? (
        <BarChart
          data={plotData}
          margin={{ top: 10, right: 12, left: 0, bottom: 0 }}
        >
          <CartesianGrid
            vertical={false}
            stroke="var(--border)"
            strokeDasharray="3 3"
            strokeOpacity={0.75}
          />
          <XAxis
            dataKey="axis"
            stroke="var(--muted-foreground)"
            fontSize={12}
            tickLine={false}
            axisLine={false}
            tickMargin={10}
          />
          <YAxis
            direction="ltr"
            width={52}
            stroke="var(--muted-foreground)"
            fontSize={12}
            tickLine={false}
            axisLine={false}
            domain={hasValue ? [0, "auto"] : [0, 100]}
            tickFormatter={(value) => `₱${value}`}
          />
          {commonTooltip}
          <Bar
            dataKey="revenue"
            fill="var(--chart-1)"
            radius={[4, 4, 0, 0]}
            maxBarSize={36}
            isAnimationActive={false}
          />
        </BarChart>
      ) : (
        <AreaChart
          data={plotData}
          margin={{ top: 10, right: 12, left: 0, bottom: 0 }}
        >
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="var(--chart-1)" stopOpacity={0.28} />
              <stop offset="95%" stopColor="var(--chart-1)" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid
            vertical={false}
            stroke="var(--border)"
            strokeDasharray="3 3"
            strokeOpacity={0.75}
          />
          <XAxis
            dataKey="axis"
            stroke="var(--muted-foreground)"
            fontSize={12}
            tickLine={false}
            axisLine={false}
            tickMargin={10}
          />
          <YAxis
            direction="ltr"
            width={52}
            stroke="var(--muted-foreground)"
            fontSize={12}
            tickLine={false}
            axisLine={false}
            domain={hasValue ? [0, "auto"] : [0, 100]}
            tickFormatter={(value) => `₱${value}`}
          />
          {commonTooltip}
          <Area
            type="monotone"
            dataKey="revenue"
            stroke={hasValue ? "var(--chart-1)" : "var(--muted-foreground)"}
            strokeOpacity={hasValue ? 1 : 0.45}
            strokeWidth={2}
            fill={`url(#${gradId})`}
            dot={false}
            activeDot={{
              r: 4,
              fill: "var(--chart-1)",
              stroke: "var(--background)",
              strokeWidth: 2,
            }}
            isAnimationActive={false}
          />
        </AreaChart>
      )}
    </ResponsiveContainer>
  )
}
