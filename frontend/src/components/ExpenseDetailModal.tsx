import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Ban, Check, Edit3 } from 'lucide-react'
import { api } from '../lib/api'
import { businessTodayISO, formatDateTime, formatDisplayDate } from '../lib/dates'
import { formatNGN, fromKobo, isValidPositiveMoney, toKobo } from '../lib/money'
import { invalidateFinancialData, queryKeys } from '../lib/queryKeys'
import type { Expense, ExpensePaymentMethod } from '../types/api'
import { useAuth } from '../context/AuthContext'
import { Modal } from './Modal'
import { ConfirmModal } from './ConfirmModal'
import { ErrorBanner } from './ErrorBanner'
import { AuditList } from './AuditList'
import { PaymentMethodPill, RecordStatusBadge } from './StatusBadges'
import { useToast } from './ToastProvider'

interface ExpenseDetailModalProps {
  expense: Expense | null
  onClose: () => void
}

export function ExpenseDetailModal({ expense, onClose }: ExpenseDetailModalProps) {
  const { user } = useAuth()
  const qc = useQueryClient()
  const { notify } = useToast()
  const today = businessTodayISO(user?.business.timezone ?? 'Africa/Lagos')

  const [tab, setTab] = useState<'details' | 'audit'>('details')
  const [editing, setEditing] = useState(false)
  const [voidOpen, setVoidOpen] = useState(false)

  const [categoryId, setCategoryId] = useState('')
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState<ExpensePaymentMethod | ''>('')
  const [txDate, setTxDate] = useState('')
  const [description, setDescription] = useState('')
  const [reason, setReason] = useState('')
  const [formErr, setFormErr] = useState<string | null>(null)

  const expenseCatsQ = useQuery({
    queryKey: queryKeys.expenseCategories,
    queryFn: () => api.listExpenseCategories(),
    enabled: expense !== null,
  })

  const auditQ = useQuery({
    queryKey: queryKeys.auditLogs({ entity_type: 'expense', entity_id: expense?.id }),
    queryFn: () => api.listAuditLogs({ entity_type: 'expense', entity_id: expense!.id, limit: 50 }),
    enabled: expense !== null && tab === 'audit',
  })

  useEffect(() => {
    if (expense) {
      setCategoryId(String(expense.category_id))
      setAmount(expense.amount.replace(/\.00$/, ''))
      setMethod(expense.payment_method ?? '')
      setTxDate(expense.transaction_date)
      setDescription(expense.description ?? '')
      setReason('')
      setFormErr(null)
      setEditing(false)
      setTab('details')
    }
  }, [expense])

  const updateMut = useMutation({
    mutationFn: () =>
      api.updateExpense(expense!.id, {
        category_id: Number(categoryId),
        amount: fromKobo(toKobo(amount)),
        payment_method: method || null,
        transaction_date: txDate,
        description: description.trim() || null,
        reason: reason.trim() || null,
      }),
    onSuccess: async () => {
      await invalidateFinancialData(qc)
      notify('Expense updated.')
      onClose()
    },
  })

  const voidMut = useMutation({
    mutationFn: (voidReason: string) => api.voidExpense(expense!.id, voidReason),
    onSuccess: async () => {
      await invalidateFinancialData(qc)
      setVoidOpen(false)
      notify('Expense reversed and kept in audit history.')
      onClose()
    },
  })

  return (
    <>
      <Modal
        open={expense !== null}
        onClose={onClose}
        title={expense ? `${expense.category_name_snapshot} Expense` : 'Expense'}
        subtitle={expense ? formatDisplayDate(expense.transaction_date) : undefined}
        size="md"
        lightDismiss={!editing}
      >
        {expense && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <RecordStatusBadge status={expense.status} />
              <div className="grid grid-cols-2 gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] p-1 text-xs">
                <button
                  type="button"
                  onClick={() => setTab('details')}
                  className={`min-h-[36px] rounded-lg px-3 font-semibold ${
                    tab === 'details'
                      ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                      : 'text-[var(--text-muted)]'
                  }`}
                >
                  Details
                </button>
                <button
                  type="button"
                  onClick={() => setTab('audit')}
                  className={`min-h-[36px] rounded-lg px-3 font-semibold ${
                    tab === 'audit'
                      ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                      : 'text-[var(--text-muted)]'
                  }`}
                >
                  History
                </button>
              </div>
            </div>

            {expense.status === 'voided' && (
              <div className="rounded-xl border border-[var(--status-error-border)] bg-[var(--status-error-soft)] px-4 py-3 text-sm text-[#fad6d2]">
                Reversed on {formatDateTime(expense.voided_at)}
                {expense.void_reason ? ` · Reason: ${expense.void_reason}` : ''}
              </div>
            )}

            {tab === 'details' ? (
              !editing ? (
                <div className="space-y-4">
                  <dl className="grid grid-cols-2 gap-3.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] p-4 text-sm">
                    <div>
                      <dt className="text-xs text-[var(--text-muted)]">Amount</dt>
                      <dd className="mt-1 text-xl font-bold text-[#f39a91] tabular-nums">
                        {formatNGN(expense.amount, { hideZeroDecimals: true })}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-[var(--text-muted)]">Category</dt>
                      <dd className="mt-1 font-bold text-[var(--text-primary)]">{expense.category_name_snapshot}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-[var(--text-muted)]">Payment Method</dt>
                      <dd className="mt-1">
                        <PaymentMethodPill method={expense.payment_method} />
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-[var(--text-muted)]">Recorded By</dt>
                      <dd className="mt-1 text-[var(--text-secondary)]">
                        {expense.created_by_name ?? 'Star Treats Owner'}
                      </dd>
                    </div>
                    <div className="col-span-2">
                      <dt className="text-xs text-[var(--text-muted)]">Description</dt>
                      <dd className="mt-1 text-[var(--text-secondary)]">{expense.description || '—'}</dd>
                    </div>
                  </dl>
                  {expense.status === 'active' && (
                    <div className="flex gap-2.5">
                      <button type="button" onClick={() => setEditing(true)} className="sf-btn-secondary flex-1 text-sm">
                        <Edit3 className="h-4 w-4" aria-hidden="true" />
                        Edit Expense
                      </button>
                      <button type="button" onClick={() => setVoidOpen(true)} className="sf-btn-danger flex-1 text-sm">
                        <Ban className="h-4 w-4" aria-hidden="true" />
                        Reverse
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-3.5">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">Category</label>
                      <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className="sf-input">
                        {(expenseCatsQ.data ?? []).map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.category_name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">Amount (₦)</label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                        className="sf-input tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">Payment Method</label>
                      <select
                        value={method}
                        onChange={(e) => setMethod(e.target.value as ExpensePaymentMethod | '')}
                        className="sf-input"
                      >
                        <option value="">Not specified</option>
                        <option value="cash">Cash</option>
                        <option value="bank_transfer">Bank Transfer</option>
                        <option value="pos">POS</option>
                        <option value="other">Other</option>
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">Date</label>
                      <input
                        type="date"
                        value={txDate}
                        max={today}
                        onChange={(e) => setTxDate(e.target.value)}
                        className="sf-input"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">Description</label>
                    <input
                      type="text"
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      className="sf-input"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">Reason for edit</label>
                    <input
                      type="text"
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      placeholder="e.g. Updated category or receipt amount"
                      className="sf-input"
                    />
                  </div>
                  {formErr && <ErrorBanner error={new Error(formErr)} />}
                  <ErrorBanner error={updateMut.error} />
                  <div className="flex gap-2.5 pt-1">
                    <button type="button" onClick={() => setEditing(false)} className="sf-btn-secondary flex-1">
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={updateMut.isPending}
                      onClick={() => {
                        setFormErr(null)
                        if (!isValidPositiveMoney(amount)) {
                          setFormErr('Enter a positive Naira amount.')
                          return
                        }
                        updateMut.mutate()
                      }}
                      className="sf-btn-primary flex-1"
                    >
                      <Check className="h-4 w-4" aria-hidden="true" />
                      {updateMut.isPending ? 'Saving…' : 'Save Changes'}
                    </button>
                  </div>
                </div>
              )
            ) : (
              <AuditList
                logs={auditQ.data ?? []}
                loading={auditQ.isLoading}
                emptyText="No history recorded for this expense yet."
              />
            )}
          </div>
        )}
      </Modal>

      <ConfirmModal
        open={voidOpen}
        onClose={() => setVoidOpen(false)}
        onConfirm={async (voidReason) => {
          await voidMut.mutateAsync(voidReason)
        }}
        title="Reverse This Expense?"
        message="Reversing removes this expense from totals and reports while keeping it in audit history."
        confirmLabel="Reverse Expense"
        showReason
        loading={voidMut.isPending}
      />
    </>
  )
}
