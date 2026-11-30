import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react'
import { CheckCircle2, Info, AlertTriangle, X } from 'lucide-react'

type ToastTone = 'success' | 'info' | 'error'

interface ToastItem {
  id: string
  message: string
  tone: ToastTone
}

interface ToastContextValue {
  notify: (message: string, tone?: ToastTone) => void
}

const ToastContext = createContext<ToastContextValue | null>(null)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const [announcement, setAnnouncement] = useState('')
  const timers = useRef<Map<string, number>>(new Map())

  const dismiss = useCallback((id: string) => {
    const t = timers.current.get(id)
    if (t) {
      window.clearTimeout(t)
      timers.current.delete(id)
    }
    setToasts((prev) => prev.filter((item) => item.id !== id))
  }, [])

  const notify = useCallback(
    (message: string, tone: ToastTone = 'success') => {
      if (typeof document !== 'undefined' && document.querySelector('dialog:modal')) {
        return
      }
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
      setToasts((prev) => [...prev.slice(-2), { id, message, tone }])

      const docWithNotify = document as Document & { ariaNotify?: (msg: string) => void }
      if (typeof docWithNotify.ariaNotify === 'function') {
        docWithNotify.ariaNotify(message)
      } else {
        setAnnouncement('')
        window.setTimeout(() => setAnnouncement(message), 40)
      }

      const timer = window.setTimeout(() => dismiss(id), 5000)
      timers.current.set(id, timer)
    },
    [dismiss],
  )

  return (
    <ToastContext.Provider value={{ notify }}>
      {children}
      <div className="visually-hidden" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>
      <div
        role="region"
        aria-label="Notifications"
        className="no-print pointer-events-none fixed inset-x-4 bottom-24 z-50 mx-auto flex max-w-md flex-col gap-2 sm:inset-x-auto sm:right-5 sm:bottom-6 sm:w-full sm:max-w-sm"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`sf-toast pointer-events-auto flex items-start gap-3 rounded-2xl border px-4 py-3.5 text-sm shadow-2xl ${
              t.tone === 'success'
                ? 'border-[var(--status-success-border)] bg-[#1d2b24] text-[#d4f2e3]'
                : t.tone === 'error'
                  ? 'border-[var(--status-error-border)] bg-[#2e1c1a] text-[#fad6d2]'
                  : 'border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-primary)]'
            }`}
          >
            {t.tone === 'success' ? (
              <CheckCircle2 className="mt-0.5 h-4.5 w-4.5 shrink-0 text-[var(--status-success)]" aria-hidden="true" />
            ) : t.tone === 'error' ? (
              <AlertTriangle className="mt-0.5 h-4.5 w-4.5 shrink-0 text-[var(--status-error)]" aria-hidden="true" />
            ) : (
              <Info className="mt-0.5 h-4.5 w-4.5 shrink-0 text-[var(--accent-secondary)]" aria-hidden="true" />
            )}
            <p className="flex-1 leading-snug">{t.message}</p>
            <button
              type="button"
              onClick={() => dismiss(t.id)}
              aria-label="Close notification"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg opacity-75 transition hover:bg-white/10 hover:opacity-100"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast() {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast must be used inside ToastProvider')
  return ctx
}
