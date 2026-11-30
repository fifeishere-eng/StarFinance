import { formatChangePct, PAYMENT_METHOD_LABELS, PAYMENT_STATUS_LABELS } from '../lib/money'
import type { DailyStatusValue, PaymentStatus, RecordStatus } from '../types/api'

export function PaymentStatusBadge({ status }: { status: PaymentStatus }) {
  const styles: Record<PaymentStatus, string> = {
    paid: 'bg-[var(--status-success-soft)] text-[#7bd3ac] border-[var(--status-success-border)]',
    partial: 'bg-[var(--status-warning-soft)] text-[#f0be74] border-[var(--status-warning-border)]',
    unpaid: 'bg-[var(--status-error-soft)] text-[#f39a91] border-[var(--status-error-border)]',
    unrecorded: 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-[var(--border-subtle)]',
  }
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${styles[status]}`}>
      {PAYMENT_STATUS_LABELS[status] ?? status}
    </span>
  )
}

export function RecordStatusBadge({ status }: { status: RecordStatus }) {
  if (status === 'voided') {
    return (
      <span className="inline-flex items-center rounded-full border border-[var(--status-error-border)] bg-[var(--status-error-soft)] px-2.5 py-0.5 text-xs font-semibold text-[#f39a91]">
        Reversed
      </span>
    )
  }
  return (
    <span className="inline-flex items-center rounded-full border border-[var(--status-success-border)] bg-[var(--status-success-soft)] px-2.5 py-0.5 text-xs font-semibold text-[#7bd3ac]">
      Active
    </span>
  )
}

export function DailyStatusBadge({ status }: { status: DailyStatusValue }) {
  const map: Record<DailyStatusValue, { label: string; cls: string }> = {
    submitted: {
      label: 'Activity Recorded',
      cls: 'bg-[var(--status-success-soft)] text-[#7bd3ac] border-[var(--status-success-border)]',
    },
    no_activity: {
      label: 'No Activity Confirmed',
      cls: 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-[var(--border-subtle)]',
    },
    pending: {
      label: 'Not Recorded Yet',
      cls: 'bg-[var(--status-warning-soft)] text-[#f0be74] border-[var(--status-warning-border)]',
    },
  }
  const cfg = map[status]
  return (
    <span className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold ${cfg.cls}`}>
      {cfg.label}
    </span>
  )
}

export function PaymentMethodPill({ method }: { method: string | null }) {
  if (!method) {
    return <span className="text-xs text-[var(--text-muted)]">Not specified</span>
  }
  return (
    <span className="inline-flex items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-2.5 py-0.5 text-xs font-medium text-[var(--text-secondary)]">
      {PAYMENT_METHOD_LABELS[method] ?? method}
    </span>
  )
}

export function DeltaBadge({
  value,
  invertColors = false,
}: {
  value: string | null | undefined
  invertColors?: boolean
}) {
  if (value === null || value === undefined || value === '') {
    return (
      <span className="text-xs font-medium text-[var(--text-muted)]" title="No prior-period baseline">
        —
      </span>
    )
  }
  const num = Number(value)
  if (Number.isNaN(num) || num === 0) {
    return (
      <span className="inline-flex items-center rounded-full bg-[var(--bg-elevated)] px-2.5 py-0.5 text-xs font-semibold text-[var(--text-secondary)] tabular-nums">
        0.0%
      </span>
    )
  }
  const good = invertColors ? num < 0 : num > 0
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums ${
        good
          ? 'bg-[var(--status-success-soft)] text-[#7bd3ac]'
          : 'bg-[var(--status-error-soft)] text-[#f39a91]'
      }`}
    >
      {formatChangePct(value)}
    </span>
  )
}
