import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { formatNGN } from '../lib/money'
import type { TrendPoint } from '../types/api'

interface SalesTrendChartProps {
  points: TrendPoint[]
  height?: number
}

export function SalesTrendChart({ points, height = 260 }: SalesTrendChartProps) {
  const data = points.map((p) => ({
    label: p.label,
    date: p.date,
    salesNum: Number(p.sales),
    expensesNum: Number(p.expenses),
    salesRaw: p.sales,
    expensesRaw: p.expenses,
  }))

  const hasNonZero = data.some((d) => d.salesNum > 0 || d.expensesNum > 0)

  if (!hasNonZero) {
    return (
      <div
        className="flex items-center justify-center rounded-2xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-4 text-center text-sm text-[var(--text-muted)]"
        style={{ height }}
      >
        No sales or expenses recorded in this period yet.
      </div>
    )
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-4 text-xs font-medium text-[var(--text-secondary)]">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-[#c66b20]" />
          Sales
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-[#d76c62]" />
          Expenses
        </span>
      </div>
      <div style={{ width: '100%', height }} aria-label="Sales and expenses trend chart">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 4 }} barGap={3}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#332b23" />
            <XAxis
              dataKey="label"
              tick={{ fill: '#b9aa9b', fontSize: 12 }}
              axisLine={{ stroke: '#40362c' }}
              tickLine={false}
              interval="preserveStartEnd"
            />
            <YAxis
              tick={{ fill: '#b9aa9b', fontSize: 12 }}
              axisLine={false}
              tickLine={false}
              width={58}
              tickFormatter={(v: number) => formatNGN(String(v), { compact: true })}
            />
            <Tooltip
              cursor={{ fill: 'rgba(222, 145, 69, 0.08)' }}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null
                const row = payload[0].payload as (typeof data)[number]
                return (
                  <div className="rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-sm shadow-xl">
                    <p className="mb-1.5 font-semibold text-[var(--text-primary)]">{row.label}</p>
                    <div className="space-y-1 tabular-nums">
                      <div className="flex items-center justify-between gap-4">
                        <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                          <span className="h-2 w-2 rounded-full bg-[#c66b20]" />
                          Sales
                        </span>
                        <span className="font-semibold text-[var(--text-primary)]">
                          {formatNGN(row.salesRaw, { hideZeroDecimals: true })}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-4">
                        <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                          <span className="h-2 w-2 rounded-full bg-[#d76c62]" />
                          Expenses
                        </span>
                        <span className="font-semibold text-[var(--text-primary)]">
                          {formatNGN(row.expensesRaw, { hideZeroDecimals: true })}
                        </span>
                      </div>
                    </div>
                  </div>
                )
              }}
            />
            <Bar dataKey="salesNum" name="Sales" fill="#c66b20" radius={[6, 6, 0, 0]} maxBarSize={28} />
            <Bar dataKey="expensesNum" name="Expenses" fill="#d76c62" radius={[6, 6, 0, 0]} maxBarSize={28} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}
