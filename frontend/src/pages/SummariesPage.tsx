import { useId, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import {
  Award,
  Banknote,
  Calendar,
  ChevronLeft,
  ChevronRight,
  ChevronRight as DrillIcon,
  Clock,
  Printer,
  Receipt,
  Scale,
  Star,
  TrendingDown,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react'
import { api } from '../lib/api'
import {
  businessTodayISO,
  formatDateRange,
  formatDisplayDate,
  formatMonthLabel,
  formatShortDate,
  shiftIsoDays,
  shiftMonthKey,
} from '../lib/dates'
import { formatNGN } from '../lib/money'
import { queryKeys } from '../lib/queryKeys'
import type { PeriodKey, SummaryResponse } from '../types/api'
import { useAuth } from '../context/AuthContext'
import { PeriodSelector } from '../components/PeriodSelector'
import { MetricCard } from '../components/MetricCard'
import { SalesTrendChart } from '../components/SalesTrendChart'
import { DeltaBadge } from '../components/StatusBadges'
import { ErrorBanner } from '../components/ErrorBanner'

function SummaryReportView({ summary, title }: { summary: SummaryResponse; title: string }) {
  const prodCaptionId = useId()
  const cmpCaptionId = useId()

  const rows: {
    label: string
    cur: string
    prev: string
    change: string | null
    invert?: boolean
    note?: string
  }[] = [
    { label: 'Total Sales', cur: summary.current.total_sales, prev: summary.previous.total_sales, change: summary.changes.total_sales },
    { label: 'Total Expenses', cur: summary.current.total_expenses, prev: summary.previous.total_expenses, change: summary.changes.total_expenses, invert: true },
    { label: 'Amount Received', cur: summary.current.amount_received, prev: summary.previous.amount_received, change: summary.changes.amount_received },
    { label: 'Outstanding Sales', cur: summary.current.outstanding_sales, prev: summary.previous.outstanding_sales, change: summary.changes.outstanding_sales, invert: true },
    {
      label: 'Sales Less Recorded Expenses',
      cur: summary.current.sales_less_expenses,
      prev: summary.previous.sales_less_expenses,
      change: summary.changes.sales_less_expenses,
      note: 'Not net profit (COGS not tracked)',
    },
    {
      label: 'Recorded Cash Movement',
      cur: summary.current.recorded_cash_movement,
      prev: summary.previous.recorded_cash_movement,
      change: null,
      note: 'Known customer payments minus expenses with a payment method',
    },
  ]

  return (
    <div className="space-y-5">
      <div className="sf-card flex flex-wrap items-center justify-between gap-3 p-5">
        <div className="min-w-0">
          <h2 className="font-display text-xl text-[var(--text-primary)]">{title}</h2>
          <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
            {formatDateRange(summary.period.start, summary.period.end)} · vs{' '}
            {formatDateRange(summary.period.previous_start, summary.period.previous_end)}
          </p>
        </div>
        <button type="button" onClick={() => window.print()} className="no-print sf-btn-secondary text-sm">
          <Printer className="h-4 w-4" aria-hidden="true" />
          Print
        </button>
      </div>

      {/* Highlights */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4 print-break-avoid">
        <div className="sf-card p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-secondary)]">
            <TrendingUp className="h-4 w-4 text-[var(--status-success)]" aria-hidden="true" />
            Best Sales Day
          </div>
          {summary.best_sales_day ? (
            <>
              <p className="mt-2 text-xl font-bold text-[var(--text-primary)] tabular-nums">
                {formatNGN(summary.best_sales_day.amount, { hideZeroDecimals: true })}
              </p>
              <p className="mt-0.5 text-sm text-[var(--text-muted)]">{formatShortDate(summary.best_sales_day.date)}</p>
            </>
          ) : (
            <p className="mt-2 text-sm text-[var(--text-muted)]">No sales recorded</p>
          )}
        </div>

        <div className="sf-card p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-secondary)]">
            <TrendingDown className="h-4 w-4 text-[var(--status-error)]" aria-hidden="true" />
            Highest Expense Day
          </div>
          {summary.highest_expense_day ? (
            <>
              <p className="mt-2 text-xl font-bold text-[#f39a91] tabular-nums">
                {formatNGN(summary.highest_expense_day.amount, { hideZeroDecimals: true })}
              </p>
              <p className="mt-0.5 text-sm text-[var(--text-muted)]">
                {formatShortDate(summary.highest_expense_day.date)}
              </p>
            </>
          ) : (
            <p className="mt-2 text-sm text-[var(--text-muted)]">No expenses recorded</p>
          )}
        </div>

        <div className="sf-card p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-secondary)]">
            <Award className="h-4 w-4 text-[var(--accent-secondary)]" aria-hidden="true" />
            Top Category
          </div>
          {summary.top_category ? (
            <>
              <p className="mt-2 text-lg font-bold text-[var(--text-primary)]">
                {summary.top_category.category_name}
              </p>
              <p className="mt-0.5 text-sm text-[var(--text-muted)] tabular-nums">
                {formatNGN(summary.top_category.revenue, { hideZeroDecimals: true })} ({summary.top_category.percentage}%)
              </p>
            </>
          ) : (
            <p className="mt-2 text-sm text-[var(--text-muted)]">No category sales</p>
          )}
        </div>

        <div className="sf-card p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-secondary)]">
            <Star className="h-4 w-4 text-[var(--accent-secondary)]" aria-hidden="true" />
            Top Product
          </div>
          {summary.top_product ? (
            <>
              <p className="mt-2 text-lg font-bold text-[var(--text-primary)]">
                {summary.top_product.product_name}
              </p>
              <p className="mt-0.5 text-sm text-[var(--text-muted)] tabular-nums">
                {formatNGN(summary.top_product.revenue, { hideZeroDecimals: true })} · {summary.top_product.units} units
              </p>
            </>
          ) : (
            <p className="mt-2 text-sm text-[var(--text-muted)]">No product sales</p>
          )}
        </div>
      </div>

      {/* Period Comparison */}
      <section className="sf-card p-5 print-break-avoid">
        <h3 className="mb-3.5 text-base font-bold text-[var(--text-primary)]">Period Comparison</h3>
        <div tabIndex={0} role="region" aria-labelledby={cmpCaptionId} className="table-wrapper">
          <table className="sf-table sf-stackable">
            <caption id={cmpCaptionId} className="visually-hidden">
              Selected period versus previous period financial totals
            </caption>
            <thead>
              <tr>
                <th scope="col">Metric</th>
                <th scope="col" className="text-right">This Period</th>
                <th scope="col" className="text-right">Previous</th>
                <th scope="col" className="text-right">Change</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.label}>
                  <th scope="row">
                    <span className="block">{r.label}</span>
                    {r.note && <span className="block text-xs font-normal text-[var(--text-muted)]">{r.note}</span>}
                  </th>
                  <td data-label="This Period" className="text-right font-bold tabular-nums">
                    {formatNGN(r.cur, { hideZeroDecimals: true })}
                  </td>
                  <td data-label="Previous" className="text-right text-[var(--text-secondary)] tabular-nums">
                    {formatNGN(r.prev, { hideZeroDecimals: true })}
                  </td>
                  <td data-label="Change" className="text-right">
                    <DeltaBadge value={r.change} invertColors={r.invert} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Daily Trend */}
      <section className="sf-card p-5 print-break-avoid">
        <h3 className="mb-3.5 text-base font-bold text-[var(--text-primary)]">Daily Sales vs Expenses</h3>
        <SalesTrendChart points={summary.trend} height={240} />
      </section>

      {/* Category Revenue & Expense Breakdown */}
      <div className="grid gap-5 lg:grid-cols-2 print-break-avoid">
        <section className="sf-card p-5">
          <h3 className="mb-4 text-base font-bold text-[var(--text-primary)]">Revenue by Category</h3>
          <div className="space-y-4">
            {summary.category_revenue.map((c) => {
              const pct = Math.min(100, Math.max(0, Number(c.percentage)))
              return (
                <div key={c.category_id}>
                  <div className="flex items-baseline justify-between gap-2 text-sm">
                    <span className="font-semibold text-[var(--text-primary)]">{c.category_name}</span>
                    <div className="flex items-center gap-2 tabular-nums">
                      <span className="font-bold text-[var(--text-primary)]">
                        {formatNGN(c.revenue, { hideZeroDecimals: true })}
                      </span>
                      <span className="text-xs text-[var(--text-muted)]">{c.percentage}%</span>
                      <DeltaBadge value={c.change_pct} />
                    </div>
                  </div>
                  <div className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--bg-surface-2)]">
                    <div className="h-full rounded-full bg-[var(--accent-primary)]" style={{ width: `${pct}%` }} />
                  </div>
                  <p className="mt-1 text-xs text-[var(--text-muted)]">{c.units} units sold</p>
                </div>
              )
            })}
          </div>
        </section>

        <section className="sf-card p-5">
          <h3 className="mb-4 text-base font-bold text-[var(--text-primary)]">Expenses by Category</h3>
          <div className="space-y-4">
            {summary.expense_breakdown.map((e) => {
              const pct = Math.min(100, Math.max(0, Number(e.percentage)))
              return (
                <div key={e.category_id}>
                  <div className="flex items-baseline justify-between gap-2 text-sm">
                    <span className="font-semibold text-[var(--text-primary)]">{e.category_name}</span>
                    <div className="flex items-center gap-2 tabular-nums">
                      <span className="font-bold text-[var(--text-primary)]">
                        {formatNGN(e.amount, { hideZeroDecimals: true })}
                      </span>
                      <span className="text-xs text-[var(--text-muted)]">{e.percentage}%</span>
                      <DeltaBadge value={e.change_pct} invertColors />
                    </div>
                  </div>
                  <div className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--bg-surface-2)]">
                    <div className="h-full rounded-full bg-[var(--status-error)]" style={{ width: `${pct}%` }} />
                  </div>
                  <p className="mt-1 text-xs text-[var(--text-muted)]">
                    {e.count} {e.count === 1 ? 'entry' : 'entries'}
                  </p>
                </div>
              )
            })}
          </div>
        </section>
      </div>

      {/* Product Breakdown */}
      {summary.products.length > 0 && (
        <section className="sf-card p-5 print-break-avoid">
          <h3 className="mb-3.5 text-base font-bold text-[var(--text-primary)]">Product Performance</h3>
          <div tabIndex={0} role="region" aria-labelledby={prodCaptionId} className="table-wrapper">
            <table className="sf-table sf-stackable">
              <caption id={prodCaptionId} className="visually-hidden">
                Product revenue breakdown
              </caption>
              <thead>
                <tr>
                  <th scope="col">Product</th>
                  <th scope="col">Category</th>
                  <th scope="col" className="text-right">Units</th>
                  <th scope="col" className="text-right">Revenue</th>
                  <th scope="col" className="text-right">Share</th>
                </tr>
              </thead>
              <tbody>
                {summary.products.map((p) => (
                  <tr key={p.product_id}>
                    <th scope="row">{p.product_name}</th>
                    <td data-label="Category" className="text-[var(--text-secondary)]">{p.category_name}</td>
                    <td data-label="Units" className="text-right tabular-nums">{p.units}</td>
                    <td data-label="Revenue" className="text-right font-bold tabular-nums">
                      {formatNGN(p.revenue, { hideZeroDecimals: true })}
                    </td>
                    <td data-label="Share" className="text-right text-[var(--text-secondary)] tabular-nums">
                      {p.pct_of_total}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  )
}

export function SummariesPage() {
  const { user } = useAuth()
  const tz = user?.business.timezone ?? 'Africa/Lagos'
  const today = businessTodayISO(tz)
  const [searchParams, setSearchParams] = useSearchParams()
  const perfCaptionId = useId()

  const rawTab = searchParams.get('tab')
  const tab: 'overview' | 'weekly' | 'monthly' =
    rawTab === 'weekly' || rawTab === 'monthly' ? rawTab : 'overview'

  // Overview tab state
  const [period, setPeriod] = useState<PeriodKey>('this_month')
  const [customStart, setCustomStart] = useState(today.slice(0, 8) + '01')
  const [customEnd, setCustomEnd] = useState(today)
  const [granularity, setGranularity] = useState<'day' | 'week'>('day')
  const [drillCategoryId, setDrillCategoryId] = useState<number | null>(() => {
    const c = searchParams.get('category')
    return c ? Number(c) : null
  })
  const [prodSort, setProdSort] = useState<'revenue_desc' | 'revenue_asc' | 'units_desc' | 'units_asc'>('revenue_desc')

  // Weekly & Monthly tab state
  const [weekOf, setWeekOf] = useState(today)
  const [month, setMonth] = useState(today.slice(0, 7))

  const periodParams =
    period === 'custom' ? { period, start: customStart, end: customEnd } : { period }

  const overviewQ = useQuery({
    queryKey: queryKeys.overview(periodParams),
    queryFn: () => api.overview(periodParams),
    enabled: tab === 'overview',
  })

  const trendQ = useQuery({
    queryKey: queryKeys.salesTrend({ ...periodParams, granularity }),
    queryFn: () => api.salesTrend({ ...periodParams, granularity }),
    enabled: tab === 'overview',
  })

  const catRevQ = useQuery({
    queryKey: queryKeys.revenueByCategory(periodParams),
    queryFn: () => api.revenueByCategory(periodParams),
    enabled: tab === 'overview',
  })

  const prodRevQ = useQuery({
    queryKey: queryKeys.revenueByProduct({
      ...periodParams,
      category_id: drillCategoryId ?? undefined,
      sort: prodSort,
    }),
    queryFn: () =>
      api.revenueByProduct({
        ...periodParams,
        category_id: drillCategoryId ?? undefined,
        sort: prodSort,
      }),
    enabled: tab === 'overview',
  })

  const expCatQ = useQuery({
    queryKey: queryKeys.expensesByCategory(periodParams),
    queryFn: () => api.expensesByCategory(periodParams),
    enabled: tab === 'overview',
  })

  const weeklyQ = useQuery({
    queryKey: queryKeys.weeklySummary(weekOf),
    queryFn: () => api.weeklySummary(weekOf),
    enabled: tab === 'weekly',
  })

  const monthlyQ = useQuery({
    queryKey: queryKeys.monthlySummary(month),
    queryFn: () => api.monthlySummary(month),
    enabled: tab === 'monthly',
  })

  const setTab = (next: 'overview' | 'weekly' | 'monthly') => {
    setSearchParams(next === 'overview' ? {} : { tab: next })
  }

  const ov = overviewQ.data

  return (
    <div className="space-y-6">
      <div className="no-print">
        <h1 className="font-display text-3xl text-[var(--text-primary)]">Reports</h1>
        <p className="mt-1 text-[15px] text-[var(--text-secondary)]">
          Sales, expenses, category revenue, and weekly or monthly performance.
        </p>
      </div>

      {/* Primary Report Tabs */}
      <div className="no-print grid grid-cols-3 gap-1.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5">
        {(
          [
            ['overview', 'Overview'],
            ['weekly', 'Weekly'],
            ['monthly', 'Monthly'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            aria-pressed={tab === k}
            className={`min-h-[44px] rounded-xl px-3 text-sm font-bold transition ${
              tab === k
                ? 'bg-[var(--accent-primary)] text-[#fff9f2]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-primary)]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* ================================ OVERVIEW TAB ================================ */}
      {tab === 'overview' && (
        <div className="space-y-6">
          <div className="space-y-2">
            <PeriodSelector
              period={period}
              start={customStart}
              end={customEnd}
              timezone={tz}
              onPeriodChange={setPeriod}
              onRangeChange={(s, e) => {
                setCustomStart(s)
                setCustomEnd(e)
              }}
            />
            {ov && (
              <p className="text-xs text-[var(--text-muted)]">
                {formatDateRange(ov.period.start, ov.period.end)} · compared against{' '}
                {formatDateRange(ov.period.previous_start, ov.period.previous_end)}
              </p>
            )}
          </div>

          <ErrorBanner error={overviewQ.error} />

          {/* 6 KPI Metric Cards */}
          {overviewQ.isLoading ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <div key={n} className="h-28 animate-pulse rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]" />
              ))}
            </div>
          ) : ov ? (
            <section aria-label="Financial overview metrics" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <MetricCard
                label="Total Sales"
                amount={ov.current.total_sales}
                changePct={ov.changes.total_sales}
                caption={`${ov.current.sales_count} active ${ov.current.sales_count === 1 ? 'sale' : 'sales'}`}
                accent="brand"
                icon={<TrendingUp className="h-4.5 w-4.5" aria-hidden="true" />}
              />
              <MetricCard
                label="Total Expenses"
                amount={ov.current.total_expenses}
                changePct={ov.changes.total_expenses}
                invertDelta
                caption={`${ov.current.expense_count} active ${ov.current.expense_count === 1 ? 'expense' : 'expenses'}`}
                accent="danger"
                icon={<Receipt className="h-4.5 w-4.5" aria-hidden="true" />}
              />
              <MetricCard
                label="Amount Received"
                amount={ov.current.amount_received}
                changePct={ov.changes.amount_received}
                caption="Customer payments received inside this period"
                accent="positive"
                icon={<Banknote className="h-4.5 w-4.5" aria-hidden="true" />}
              />
              <MetricCard
                label="Outstanding Sales"
                amount={ov.current.outstanding_sales}
                changePct={ov.changes.outstanding_sales}
                invertDelta
                caption="Remaining balance owed on sales from this period"
                accent="warning"
                icon={<Clock className="h-4.5 w-4.5" aria-hidden="true" />}
              />
              <MetricCard
                label="Sales Less Recorded Expenses"
                amount={ov.current.sales_less_expenses}
                changePct={ov.changes.sales_less_expenses}
                caption="Not net profit (COGS not tracked)"
                icon={<Scale className="h-4.5 w-4.5" aria-hidden="true" />}
              />
              <MetricCard
                label="Recorded Cash Movement"
                amount={ov.current.recorded_cash_movement}
                caption="Known customer payments minus expenses with payment method"
                icon={<Wallet className="h-4.5 w-4.5" aria-hidden="true" />}
              />
            </section>
          ) : null}

          {/* Sales vs Expenses Trend Chart */}
          <section className="sf-card p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[var(--text-primary)]">Sales vs Expenses</h2>
                <p className="text-xs text-[var(--text-muted)]">Active sales compared with recorded expenses</p>
              </div>
              <div className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] p-1 text-xs">
                <button
                  type="button"
                  onClick={() => setGranularity('day')}
                  aria-pressed={granularity === 'day'}
                  className={`min-h-[34px] rounded-lg px-3 font-semibold transition ${
                    granularity === 'day'
                      ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                      : 'text-[var(--text-muted)]'
                  }`}
                >
                  Daily
                </button>
                <button
                  type="button"
                  onClick={() => setGranularity('week')}
                  aria-pressed={granularity === 'week'}
                  className={`min-h-[34px] rounded-lg px-3 font-semibold transition ${
                    granularity === 'week'
                      ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                      : 'text-[var(--text-muted)]'
                  }`}
                >
                  Weekly
                </button>
              </div>
            </div>
            <SalesTrendChart points={trendQ.data?.points ?? []} />
          </section>

          {/* Revenue by Product Category (all 5 categories — tap to drill into products!) & Expenses by Category */}
          <div className="grid gap-5 lg:grid-cols-2">
            <section className="sf-card p-5">
              <div className="mb-4">
                <h2 className="text-base font-bold text-[var(--text-primary)]">Revenue by Category</h2>
                <p className="mt-0.5 text-sm text-[var(--text-secondary)] tabular-nums">
                  Total: <strong className="text-[var(--text-primary)]">{formatNGN(catRevQ.data?.total_revenue, { hideZeroDecimals: true })}</strong> ·{' '}
                  {catRevQ.data?.total_units ?? 0} units · tap a category to view its products
                </p>
              </div>
              <div className="space-y-2">
                {(catRevQ.data?.rows ?? []).map((row) => {
                  const pct = Math.min(100, Math.max(0, Number(row.percentage)))
                  const selected = drillCategoryId === row.category_id
                  return (
                    <button
                      key={row.category_id}
                      type="button"
                      onClick={() => setDrillCategoryId(selected ? null : row.category_id)}
                      aria-pressed={selected}
                      className={`block w-full rounded-2xl border p-3.5 text-left transition ${
                        selected
                          ? 'border-[var(--accent-secondary)] bg-[var(--accent-soft)]'
                          : 'border-transparent bg-[var(--bg-surface-2)]/70 hover:border-[var(--border-subtle)] hover:bg-[var(--bg-surface-2)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-sm">
                        <span className="flex items-center gap-1.5 font-bold text-[var(--text-primary)]">
                          {row.category_name}
                          <DrillIcon className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
                        </span>
                        <div className="flex items-center gap-2 tabular-nums">
                          <span className="font-bold text-[var(--text-primary)]">
                            {formatNGN(row.revenue, { hideZeroDecimals: true })}
                          </span>
                          <span className="text-xs text-[var(--text-muted)]">{row.percentage}%</span>
                          <DeltaBadge value={row.change_pct} />
                        </div>
                      </div>
                      <div className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--bg-app)]">
                        <div className="h-full rounded-full bg-[var(--accent-primary)]" style={{ width: `${pct}%` }} />
                      </div>
                      <p className="mt-1.5 text-xs text-[var(--text-muted)]">{row.units} units sold</p>
                    </button>
                  )
                })}
              </div>
            </section>

            <section className="sf-card p-5">
              <div className="mb-4">
                <h2 className="text-base font-bold text-[var(--text-primary)]">Expenses by Category</h2>
                <p className="mt-0.5 text-sm text-[var(--text-secondary)] tabular-nums">
                  Total:{' '}
                  <strong className="text-[var(--text-primary)]">
                    {formatNGN(expCatQ.data?.total_expenses, { hideZeroDecimals: true })}
                  </strong>
                </p>
              </div>
              <div className="space-y-4">
                {(expCatQ.data?.rows ?? []).map((row) => {
                  const pct = Math.min(100, Math.max(0, Number(row.percentage)))
                  return (
                    <div key={row.category_id} className="rounded-2xl bg-[var(--bg-surface-2)]/70 p-3.5">
                      <div className="flex items-baseline justify-between gap-2 text-sm">
                        <span className="font-bold text-[var(--text-primary)]">{row.category_name}</span>
                        <div className="flex items-center gap-2 tabular-nums">
                          <span className="font-bold text-[var(--text-primary)]">
                            {formatNGN(row.amount, { hideZeroDecimals: true })}
                          </span>
                          <span className="text-xs text-[var(--text-muted)]">{row.percentage}%</span>
                          <DeltaBadge value={row.change_pct} invertColors />
                        </div>
                      </div>
                      <div className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--bg-app)]">
                        <div className="h-full rounded-full bg-[var(--status-error)]" style={{ width: `${pct}%` }} />
                      </div>
                      <p className="mt-1.5 text-xs text-[var(--text-muted)]">
                        {row.count} {row.count === 1 ? 'entry' : 'entries'}
                      </p>
                    </div>
                  )
                })}
              </div>
            </section>
          </div>

          {/* Product Performance (Filtered by selected category when tapped above) */}
          <section className="sf-card p-5">
            <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-bold text-[var(--text-primary)]">
                    {prodRevQ.data?.category_name
                      ? `${prodRevQ.data.category_name} — Product Performance`
                      : 'Product Performance'}
                  </h2>
                  {drillCategoryId !== null && (
                    <button
                      type="button"
                      onClick={() => setDrillCategoryId(null)}
                      className="inline-flex min-h-[32px] items-center gap-1 rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2.5 text-xs font-semibold text-[var(--accent-secondary)]"
                    >
                      Show all categories
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                  Individual product revenue and units sold in the selected period
                </p>
              </div>
              <select
                value={prodSort}
                onChange={(e) => setProdSort(e.target.value as typeof prodSort)}
                aria-label="Sort products"
                className="sf-input sm:w-52"
              >
                <option value="revenue_desc">Revenue: High to Low</option>
                <option value="revenue_asc">Revenue: Low to High</option>
                <option value="units_desc">Units: Most Sold</option>
                <option value="units_asc">Units: Fewest Sold</option>
              </select>
            </div>

            {prodRevQ.data && prodRevQ.data.rows.length > 0 ? (
              <div tabIndex={0} role="region" aria-labelledby={perfCaptionId} className="table-wrapper">
                <table className="sf-table sf-stackable">
                  <caption id={perfCaptionId} className="visually-hidden">
                    Product sales performance
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Product</th>
                      <th scope="col">Category</th>
                      <th scope="col" className="text-right">Units</th>
                      <th scope="col" className="text-right">Revenue</th>
                      <th scope="col" className="text-right">% of Category</th>
                      <th scope="col" className="text-right">% of Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {prodRevQ.data.rows.map((r) => (
                      <tr key={`${r.product_id}-${r.category_id}`}>
                        <th scope="row">{r.product_name}</th>
                        <td data-label="Category" className="text-[var(--text-secondary)]">{r.category_name}</td>
                        <td data-label="Units" className="text-right tabular-nums">{r.units}</td>
                        <td data-label="Revenue" className="text-right font-bold tabular-nums">
                          {formatNGN(r.revenue, { hideZeroDecimals: true })}
                        </td>
                        <td data-label="% of Category" className="text-right text-[var(--text-secondary)] tabular-nums">
                          {r.pct_of_category}%
                        </td>
                        <td data-label="% of Total" className="text-right text-[var(--text-secondary)] tabular-nums">
                          {r.pct_of_total}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="rounded-2xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-4 py-8 text-center text-sm text-[var(--text-muted)]">
                No product sales recorded{prodRevQ.data?.category_name ? ` in ${prodRevQ.data.category_name}` : ''} for this period.
              </p>
            )}
          </section>
        </div>
      )}

      {/* ================================ WEEKLY TAB ================================ */}
      {tab === 'weekly' && (
        <div className="space-y-5">
          <div className="no-print flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setWeekOf((w) => shiftIsoDays(w, -7))}
              aria-label="Previous week"
              className="sf-btn-secondary h-11 w-11 p-0"
            >
              <ChevronLeft className="h-5 w-5" aria-hidden="true" />
            </button>
            <label className="sf-card flex min-w-0 flex-1 flex-wrap items-center justify-between gap-2 px-3.5 py-2 text-sm font-semibold text-[var(--text-secondary)] sm:flex-none">
              <span className="inline-flex items-center gap-1.5">
                <Calendar className="h-4 w-4 text-[var(--accent-secondary)]" aria-hidden="true" />
                Week of
              </span>
              <input
                type="date"
                value={weekOf}
                max={today}
                onChange={(e) => setWeekOf(e.target.value)}
                className="min-w-0 max-w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-2.5 py-1 text-sm text-[var(--text-primary)]"
              />
            </label>
            <button
              type="button"
              disabled={shiftIsoDays(weekOf, 7) > today}
              onClick={() => setWeekOf((w) => shiftIsoDays(w, 7))}
              aria-label="Next week"
              className="sf-btn-secondary h-11 w-11 p-0"
            >
              <ChevronRight className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
          <ErrorBanner error={weeklyQ.error} />
          {weeklyQ.data && (
            <SummaryReportView
              summary={weeklyQ.data}
              title={`Weekly Summary (${formatDisplayDate(weeklyQ.data.period.start)} – ${formatDisplayDate(
                weeklyQ.data.period.end,
              )})`}
            />
          )}
        </div>
      )}

      {/* ================================ MONTHLY TAB ================================ */}
      {tab === 'monthly' && (
        <div className="space-y-5">
          <div className="no-print flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setMonth((m) => shiftMonthKey(m, -1))}
              aria-label="Previous month"
              className="sf-btn-secondary h-11 w-11 p-0"
            >
              <ChevronLeft className="h-5 w-5" aria-hidden="true" />
            </button>
            <label className="sf-card flex min-w-0 flex-1 flex-wrap items-center justify-between gap-2 px-3.5 py-2 text-sm font-semibold text-[var(--text-secondary)] sm:flex-none">
              <span className="inline-flex items-center gap-1.5">
                <Calendar className="h-4 w-4 text-[var(--accent-secondary)]" aria-hidden="true" />
                Month
              </span>
              <input
                type="month"
                value={month}
                max={today.slice(0, 7)}
                onChange={(e) => setMonth(e.target.value)}
                className="min-w-0 max-w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-2.5 py-1 text-sm text-[var(--text-primary)]"
              />
            </label>
            <button
              type="button"
              disabled={shiftMonthKey(month, 1) > today.slice(0, 7)}
              onClick={() => setMonth((m) => shiftMonthKey(m, 1))}
              aria-label="Next month"
              className="sf-btn-secondary h-11 w-11 p-0"
            >
              <ChevronRight className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
          <ErrorBanner error={monthlyQ.error} />
          {monthlyQ.data && (
            <SummaryReportView summary={monthlyQ.data} title={`Monthly Summary — ${formatMonthLabel(month)}`} />
          )}
        </div>
      )}
    </div>
  )
}
