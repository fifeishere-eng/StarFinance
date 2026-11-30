import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  ClipboardPlus,
  Clock,
} from 'lucide-react'
import { api } from '../lib/api'
import { businessTodayISO, formatDisplayDate } from '../lib/dates'
import { formatNGN } from '../lib/money'
import { invalidateFinancialData, queryKeys } from '../lib/queryKeys'
import { useAuth } from '../context/AuthContext'
import { MetricCard } from '../components/MetricCard'
import { ConfirmModal } from '../components/ConfirmModal'
import { ErrorBanner } from '../components/ErrorBanner'
import { useToast } from '../components/ToastProvider'

export function DashboardPage() {
  const { user } = useAuth()
  const qc = useQueryClient()
  const { notify } = useToast()
  const tz = user?.business.timezone ?? 'Africa/Lagos'
  const today = businessTodayISO(tz)
  const [noActivityModal, setNoActivityModal] = useState(false)

  const todayOverviewQ = useQuery({
    queryKey: queryKeys.overview({ period: 'today' }),
    queryFn: () => api.overview({ period: 'today' }),
  })

  const dailyQ = useQuery({
    queryKey: queryKeys.dailyActivity(today),
    queryFn: () => api.getDailyActivity(today),
  })

  const productsQ = useQuery({
    queryKey: queryKeys.products({ status: 'active' }),
    queryFn: () => api.listProducts({ status: 'active' }),
  })

  const confirmNoActivityMut = useMutation({
    mutationFn: () => api.confirmNoActivity(today),
    onSuccess: async () => {
      await invalidateFinancialData(qc)
      setNoActivityModal(false)
      notify(`Confirmed no sales or expenses for ${formatDisplayDate(today)}.`)
    },
  })

  const unconfirmedCount = productsQ.data?.filter((p) => p.is_placeholder_price).length ?? 0
  const todayTotals = todayOverviewQ.data?.current
  const daily = dailyQ.data

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      {/* Warm Greeting */}
      <header className="pt-1">
        <p className="text-sm font-semibold tracking-wide text-[var(--accent-secondary)]">
          {user?.business.name ?? 'Star Treats'} · {formatDisplayDate(today)}
        </p>
        <h1 className="font-display mt-1 text-3xl text-[var(--text-primary)] sm:text-4xl">
          Good morning!
        </h1>
      </header>

      {/* Compact Setup Notice — ONLY shown while starter product prices remain unconfirmed */}
      {unconfirmedCount > 0 && (
        <section
          aria-label="Product price confirmation notice"
          className="flex flex-col gap-3 rounded-2xl border border-[var(--status-warning-border)] bg-[var(--status-warning-soft)] p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[var(--status-warning)]" aria-hidden="true" />
            <div>
              <p className="text-[15px] font-semibold text-[#f8d7a4]">
                Your product prices need confirmation.
              </p>
              <p className="mt-0.5 text-sm text-[#e0c49a]">
                {unconfirmedCount} {unconfirmedCount === 1 ? 'product still has' : 'products still have'} a starter price.
              </p>
            </div>
          </div>
          <Link
            to="/products?filter=unconfirmed"
            className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-xl border border-[var(--status-warning-border)] bg-[var(--bg-surface)] px-4 py-2 text-sm font-semibold text-[#f8d7a4] transition hover:bg-[var(--bg-elevated)]"
          >
            Review Product Prices
          </Link>
        </section>
      )}

      {/* Primary Conversational Recording Card */}
      <section className="sf-card p-6 sm:p-7">
        <h2 className="text-xl font-bold leading-snug text-[var(--text-primary)] sm:text-2xl">
          Would you like to record today&apos;s transactions?
        </h2>
        <p className="mt-2 text-[15px] leading-relaxed text-[var(--text-secondary)]">
          Record today&apos;s sales and any expenses in just a few steps.
        </p>

        <div className="mt-6">
          <Link to="/daily" className="sf-btn-primary w-full text-base">
            <ClipboardPlus className="h-5 w-5" aria-hidden="true" />
            Record Today&apos;s Activity
            <ArrowRight className="h-5 w-5" aria-hidden="true" />
          </Link>
        </div>

        {/* Daily Activity Status */}
        <div className="mt-5 border-t border-[var(--border-subtle)] pt-4">
          {!daily ? (
            <p className="text-sm text-[var(--text-muted)]">Checking today&apos;s status…</p>
          ) : daily.status === 'pending' ? (
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="inline-flex items-center gap-2 text-[var(--text-secondary)]">
                <Clock className="h-4 w-4 shrink-0 text-[var(--status-warning)]" aria-hidden="true" />
                Today&apos;s activity hasn&apos;t been recorded yet.
              </span>
              <button
                type="button"
                onClick={() => setNoActivityModal(true)}
                className="min-h-[36px] text-sm font-semibold text-[var(--accent-secondary)] hover:underline"
              >
                No activity today?
              </button>
            </div>
          ) : daily.status === 'submitted' ? (
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="inline-flex items-center gap-2 font-medium text-[#7bd3ac]">
                <CheckCircle2 className="h-4.5 w-4.5 shrink-0" aria-hidden="true" />
                Recorded today: {daily.sales_count} {daily.sales_count === 1 ? 'sale' : 'sales'}
                {daily.expense_count > 0
                  ? `, ${daily.expense_count} ${daily.expense_count === 1 ? 'expense' : 'expenses'}`
                  : ''}
              </span>
              <Link to="/transactions" className="text-sm font-semibold text-[var(--accent-secondary)] hover:underline">
                View ledger
              </Link>
            </div>
          ) : (
            <p className="inline-flex items-center gap-2 text-sm text-[var(--text-secondary)]">
              <CheckCircle2 className="h-4.5 w-4.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
              Confirmed no sales or expenses for today.
            </p>
          )}
        </div>
      </section>

      <ErrorBanner error={todayOverviewQ.error} />

      {/* Compact Today's Overview */}
      <section aria-label="Today's financial overview" className="space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-bold text-[var(--text-primary)]">Today&apos;s Overview</h2>
          <Link
            to="/summaries"
            className="inline-flex min-h-[36px] items-center gap-1.5 text-sm font-semibold text-[var(--accent-secondary)] hover:underline"
          >
            <BarChart3 className="h-4 w-4" aria-hidden="true" />
            Full Reports
          </Link>
        </div>

        {todayOverviewQ.isLoading ? (
          <div className="grid grid-cols-2 gap-3" aria-busy="true">
            {[1, 2, 3, 4].map((n) => (
              <div
                key={n}
                className="h-24 animate-pulse rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
              />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2">
            <MetricCard
              label="Today's Sales"
              amount={todayTotals?.total_sales ?? '0.00'}
              accent="brand"
              compact
            />
            <MetricCard
              label="Today's Expenses"
              amount={todayTotals?.total_expenses ?? '0.00'}
              accent="danger"
              compact
            />
            <MetricCard
              label="Amount Received"
              amount={todayTotals?.amount_received ?? '0.00'}
              accent="positive"
              compact
            />
            <MetricCard
              label="Outstanding Sales"
              amount={todayTotals?.outstanding_sales ?? '0.00'}
              accent="warning"
              compact
            />
          </div>
        )}

        {todayTotals && (todayTotals.sales_count > 0 || todayTotals.expense_count > 0) && (
          <div className="flex items-center justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3.5 text-sm">
            <div>
              <span className="font-semibold text-[var(--text-secondary)]">Sales Less Recorded Expenses</span>
              <span className="block text-xs text-[var(--text-muted)]">Today · excludes COGS</span>
            </div>
            <span className="text-base font-bold text-[var(--text-primary)] tabular-nums">
              {formatNGN(todayTotals.sales_less_expenses, { hideZeroDecimals: true })}
            </span>
          </div>
        )}
      </section>

      <ConfirmModal
        open={noActivityModal}
        onClose={() => setNoActivityModal(false)}
        onConfirm={async () => {
          await confirmNoActivityMut.mutateAsync()
        }}
        title="Confirm No Activity Today?"
        message={
          <>
            This marks <strong className="text-[var(--text-primary)]">{formatDisplayDate(today)}</strong> as a quiet
            day with no sales or expenses. You can still record activity later if anything comes in.
          </>
        }
        confirmLabel="Confirm No Activity"
        tone="brand"
        loading={confirmNoActivityMut.isPending}
      />
    </div>
  )
}
