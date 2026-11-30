import type { PeriodKey } from '../types/api'
import { businessTodayISO } from '../lib/dates'

const OPTIONS: { key: PeriodKey; label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: 'this_week', label: 'This Week' },
  { key: 'this_month', label: 'This Month' },
  { key: 'last_month', label: 'Last Month' },
  { key: 'custom', label: 'Custom' },
]

interface PeriodSelectorProps {
  period: PeriodKey
  start: string
  end: string
  onPeriodChange: (period: PeriodKey) => void
  onRangeChange: (start: string, end: string) => void
  timezone?: string
}

export function PeriodSelector({
  period,
  start,
  end,
  onPeriodChange,
  onRangeChange,
  timezone = 'Africa/Lagos',
}: PeriodSelectorProps) {
  const today = businessTodayISO(timezone)

  return (
    <div className="space-y-2.5">
      <div
        role="group"
        aria-label="Reporting period"
        className="flex flex-wrap gap-1.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5"
      >
        {OPTIONS.map((opt) => {
          const active = period === opt.key
          return (
            <button
              key={opt.key}
              type="button"
              onClick={() => onPeriodChange(opt.key)}
              aria-pressed={active}
              className={`min-h-[40px] flex-1 rounded-xl px-3 py-1.5 text-sm font-semibold whitespace-nowrap transition sm:flex-none ${
                active
                  ? 'bg-[var(--accent-primary)] text-[#fff9f2]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-primary)]'
              }`}
            >
              {opt.label}
            </button>
          )
        })}
      </div>

      {period === 'custom' && (
        <div className="grid grid-cols-1 gap-2.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 sm:grid-cols-2">
          <label className="text-sm font-medium text-[var(--text-secondary)]">
            <span className="mb-1 block text-xs">From date</span>
            <input
              type="date"
              value={start}
              max={end || today}
              onChange={(e) => onRangeChange(e.target.value, end)}
              className="sf-input"
            />
          </label>
          <label className="text-sm font-medium text-[var(--text-secondary)]">
            <span className="mb-1 block text-xs">To date</span>
            <input
              type="date"
              value={end}
              min={start}
              max={today}
              onChange={(e) => onRangeChange(start, e.target.value)}
              className="sf-input"
            />
          </label>
        </div>
      )}
    </div>
  )
}
