import type { ReactNode } from 'react'
import { formatNGN } from '../lib/money'
import { DeltaBadge } from './StatusBadges'

interface MetricCardProps {
  label: string
  amount: string
  changePct?: string | null
  invertDelta?: boolean
  caption?: string
  accent?: 'default' | 'brand' | 'positive' | 'danger' | 'warning'
  icon?: ReactNode
  compact?: boolean
}

const ACCENT_STYLES: Record<NonNullable<MetricCardProps['accent']>, string> = {
  default: 'border-[var(--border-subtle)] bg-[var(--bg-surface)]',
  brand: 'border-[var(--accent-border)] bg-[var(--bg-surface)]',
  positive: 'border-[var(--status-success-border)] bg-[var(--bg-surface)]',
  danger: 'border-[var(--status-error-border)] bg-[var(--bg-surface)]',
  warning: 'border-[var(--status-warning-border)] bg-[var(--bg-surface)]',
}

export function MetricCard({
  label,
  amount,
  changePct,
  invertDelta = false,
  caption,
  accent = 'default',
  icon,
  compact = false,
}: MetricCardProps) {
  const isNegative = amount.startsWith('-')
  return (
    <div className={`min-w-0 rounded-2xl border transition ${compact ? 'p-4' : 'p-5'} ${ACCENT_STYLES[accent]}`}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-[13px] font-semibold text-[var(--text-secondary)]">{label}</p>
        {icon && <span className="shrink-0 text-[var(--accent-secondary)]">{icon}</span>}
      </div>
      <div className="mt-2 flex flex-wrap items-baseline justify-between gap-2">
        <p
          className={`min-w-0 break-words font-bold tracking-tight tabular-nums ${
            compact ? 'text-lg sm:text-2xl' : 'text-xl sm:text-2xl'
          } ${isNegative ? 'text-[#f39a91]' : 'text-[var(--text-primary)]'}`}
        >
          {formatNGN(amount, { hideZeroDecimals: compact })}
        </p>
        {changePct !== undefined && <DeltaBadge value={changePct} invertColors={invertDelta} />}
      </div>
      {caption && <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--text-muted)]">{caption}</p>}
    </div>
  )
}
