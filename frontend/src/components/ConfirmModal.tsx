import { useState, type ReactNode } from 'react'
import { Modal } from './Modal'

interface ConfirmModalProps {
  open: boolean
  onClose: () => void
  onConfirm: (reason: string) => Promise<void> | void
  title: string
  message: ReactNode
  confirmLabel: string
  cancelLabel?: string
  tone?: 'danger' | 'brand'
  showReason?: boolean
  reasonLabel?: string
  reasonPlaceholder?: string
  loading?: boolean
}

export function ConfirmModal({
  open,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel,
  cancelLabel = 'Cancel',
  tone = 'danger',
  showReason = false,
  reasonLabel = 'Reason (optional)',
  reasonPlaceholder = 'e.g. Entered twice, wrong amount…',
  loading = false,
}: ConfirmModalProps) {
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)

  const handleConfirm = async () => {
    setError(null)
    try {
      await onConfirm(reason.trim())
      setReason('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.')
    }
  }

  return (
    <Modal
      open={open}
      onClose={() => {
        setReason('')
        setError(null)
        onClose()
      }}
      title={title}
      size="sm"
      footer={
        <>
          <button
            type="button"
            autoFocus
            onClick={() => {
              setReason('')
              setError(null)
              onClose()
            }}
            disabled={loading}
            className="sf-btn-secondary flex-1 sm:flex-none"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={() => void handleConfirm()}
            disabled={loading}
            className={`flex-1 sm:flex-none ${tone === 'danger' ? 'sf-btn-danger' : 'sf-btn-primary'}`}
          >
            {loading ? 'Working…' : confirmLabel}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="text-[15px] leading-relaxed text-[var(--text-secondary)]">{message}</div>
        {showReason && (
          <div>
            <label htmlFor="confirm-reason" className="mb-1.5 block text-sm font-semibold text-[var(--text-secondary)]">
              {reasonLabel}
            </label>
            <textarea
              id="confirm-reason"
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={reasonPlaceholder}
              maxLength={500}
              className="sf-input resize-none"
            />
          </div>
        )}
        {error && (
          <p className="rounded-xl border border-[var(--status-error-border)] bg-[var(--status-error-soft)] px-3.5 py-2.5 text-sm text-[#f39a91]">
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}
