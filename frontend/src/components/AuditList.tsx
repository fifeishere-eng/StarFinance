import { formatAuditEvent, type ReadableAuditItem } from '../lib/auditFormat'
import type { AuditLog } from '../types/api'

const TONE_BADGE: Record<ReadableAuditItem['tone'], string> = {
  brand: 'bg-[var(--accent-soft)] text-[#f0b476] border-[var(--accent-border)]',
  success: 'bg-[var(--status-success-soft)] text-[#7bd3ac] border-[var(--status-success-border)]',
  warning: 'bg-[var(--status-warning-soft)] text-[#f0be74] border-[var(--status-warning-border)]',
  danger: 'bg-[var(--status-error-soft)] text-[#f39a91] border-[var(--status-error-border)]',
  neutral: 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-[var(--border-subtle)]',
}

export function AuditList({
  logs,
  loading = false,
  emptyText = 'No activity recorded yet.',
}: {
  logs: AuditLog[]
  loading?: boolean
  emptyText?: string
}) {
  if (loading) {
    return (
      <div className="space-y-3" aria-busy="true">
        {[1, 2, 3].map((n) => (
          <div
            key={n}
            className="h-20 animate-pulse rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]"
          />
        ))}
      </div>
    )
  }

  if (logs.length === 0) {
    return (
      <p className="rounded-2xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-4 py-8 text-center text-sm text-[var(--text-muted)]">
        {emptyText}
      </p>
    )
  }

  return (
    <div className="space-y-2.5">
      {logs.map((raw) => {
        const item = formatAuditEvent(raw)
        return (
          <article
            key={item.id}
            className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] p-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[15px] font-semibold text-[var(--text-primary)]">{item.title}</p>
                <span
                  className={`mt-1.5 inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                    TONE_BADGE[item.tone]
                  }`}
                >
                  {item.actionLabel}
                </span>
              </div>
              <p className="text-xs text-[var(--text-muted)]">{item.meta}</p>
            </div>

            {item.details.length > 0 && (
              <div className="mt-3 space-y-1 text-sm text-[var(--text-secondary)] tabular-nums">
                {item.details.map((line, idx) => (
                  <p key={idx}>{line}</p>
                ))}
              </div>
            )}

            {item.reason && (
              <p className="mt-2 text-sm text-[var(--text-muted)]">
                Note: <span className="text-[var(--text-secondary)]">{item.reason}</span>
              </p>
            )}
          </article>
        )
      })}
    </div>
  )
}
