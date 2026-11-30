import { AlertCircle } from 'lucide-react'
import { ApiError } from '../lib/api'

export function ErrorBanner({ error, className = '' }: { error: unknown; className?: string }) {
  if (!error) return null
  const message = error instanceof Error ? error.message : 'Something went wrong. Please try again.'
  const details = error instanceof ApiError && Array.isArray(error.details) ? error.details : null

  return (
    <div
      role="alert"
      className={`flex items-start gap-3 rounded-2xl border border-[var(--status-error-border)] bg-[var(--status-error-soft)] px-4 py-3.5 text-sm text-[#fad6d2] ${className}`}
    >
      <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-[var(--status-error)]" aria-hidden="true" />
      <div className="min-w-0 space-y-1">
        <p className="font-semibold">{message}</p>
        {details && details.length > 0 && (
          <ul className="list-disc space-y-0.5 pl-4 text-[13px] text-[#f3b7b1]">
            {details.map((d, i) => (
              <li key={i}>
                {d.field ? <span className="font-semibold">{d.field}: </span> : null}
                {d.message}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
