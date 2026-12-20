import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { PRIORITY_LABELS } from "@/lib/format";
import type { Priority } from "@/types";

const PRIORITY_COLORS: Record<Priority, string> = {
  low: "var(--chart-2)",
  medium: "var(--chart-1)",
  high: "var(--chart-3)",
  critical: "var(--chart-4)",
};

const axis = { fontSize: 12, fill: "var(--muted-foreground)" };
const tooltipStyle = {
  borderRadius: 12,
  border: "1px solid var(--border)",
  background: "var(--card)",
  fontSize: 12,
};

/** Created vs resolved tickets over time. */
export function TrendChart({
  data,
}: {
  data: { label: string; created: number; resolved: number }[];
}) {
  return (
    <ResponsiveContainer width="100%" height={260}>
      <AreaChart data={data} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
        <defs>
          <linearGradient id="createdFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.25} />
            <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0} />
          </linearGradient>
          <linearGradient id="resolvedFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--chart-2)" stopOpacity={0.25} />
            <stop offset="100%" stopColor="var(--chart-2)" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid stroke="var(--border)" vertical={false} />
        <XAxis dataKey="label" tick={axis} tickLine={false} axisLine={false} />
        <YAxis allowDecimals={false} tick={axis} tickLine={false} axisLine={false} />
        <Tooltip contentStyle={tooltipStyle} />
        <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
        <Area
          name="Created"
          dataKey="created"
          type="monotone"
          isAnimationActive={false}
          stroke="var(--chart-1)"
          strokeWidth={2.5}
          fill="url(#createdFill)"
          dot={{ r: 3, fill: "var(--chart-1)" }}
        />
        <Area
          name="Resolved"
          dataKey="resolved"
          type="monotone"
          isAnimationActive={false}
          stroke="var(--chart-2)"
          strokeWidth={2.5}
          fill="url(#resolvedFill)"
          dot={{ r: 3, fill: "var(--chart-2)" }}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}

/** Donut of tickets per priority with a legend showing percentages. */
export function PriorityChart({ data }: { data: { priority: Priority; count: number }[] }) {
  const total = data.reduce((sum, item) => sum + item.count, 0);

  return (
    <div className="flex flex-col items-center gap-6 sm:flex-row sm:justify-center">
      <div className="relative size-48 shrink-0">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={data}
              dataKey="count"
              nameKey="priority"
              innerRadius={58}
              outerRadius={90}
              paddingAngle={2}
              stroke="none"
              isAnimationActive={false}
            >
              {data.map((item) => (
                <Cell key={item.priority} fill={PRIORITY_COLORS[item.priority]} />
              ))}
            </Pie>
            <Tooltip contentStyle={tooltipStyle} />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-2xl font-bold">{total}</span>
          <span className="text-xs text-muted-foreground">Total</span>
        </div>
      </div>
      <ul className="w-full max-w-48 space-y-3 text-sm">
        {data.map((item) => (
          <li key={item.priority} className="flex items-center gap-2">
            <span
              className="size-2.5 rounded-full"
              style={{ background: PRIORITY_COLORS[item.priority] }}
            />
            <span className="flex-1">{PRIORITY_LABELS[item.priority]}</span>
            <span className="font-semibold">
              {total === 0 ? 0 : Math.round((item.count / total) * 100)}%
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Simple bar chart with one or two series. */
export function BarsChart({
  data,
  bars,
}: {
  data: Record<string, string | number>[];
  bars: { key: string; name: string; color: string }[];
}) {
  return (
    <ResponsiveContainer width="100%" height={260}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
        <CartesianGrid stroke="var(--border)" vertical={false} />
        <XAxis dataKey="label" tick={axis} tickLine={false} axisLine={false} />
        <YAxis tick={axis} tickLine={false} axisLine={false} />
        <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "var(--muted)" }} />
        <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
        {bars.map((bar) => (
          <Bar key={bar.key} dataKey={bar.key} name={bar.name} fill={bar.color} isAnimationActive={false} radius={[6, 6, 0, 0]} />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}
