import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Ban, Check, Edit3, Plus, Trash2 } from 'lucide-react'
import { api } from '../lib/api'
import { businessTodayISO, formatDateTime, formatDisplayDate } from '../lib/dates'
import { formatNGN, fromKobo, isValidPositiveMoney, lineSubtotal, toKobo } from '../lib/money'
import { invalidateFinancialData, queryKeys } from '../lib/queryKeys'
import type { PaymentMethod, Sale } from '../types/api'
import { useAuth } from '../context/AuthContext'
import { Modal } from './Modal'
import { ConfirmModal } from './ConfirmModal'
import { ErrorBanner } from './ErrorBanner'
import { AuditList } from './AuditList'
import { PaymentMethodPill, PaymentStatusBadge, RecordStatusBadge } from './StatusBadges'
import { useToast } from './ToastProvider'

interface SaleDetailModalProps {
  saleId: number | null
  onClose: () => void
}

interface EditItemRow {
  key: string
  id?: number
  product_id?: number
  name: string
  unitPrice: string
  quantity: number
}

export function SaleDetailModal({ saleId, onClose }: SaleDetailModalProps) {
  const { user } = useAuth()
  const qc = useQueryClient()
  const { notify } = useToast()
  const today = businessTodayISO(user?.business.timezone ?? 'Africa/Lagos')

  const [tab, setTab] = useState<'details' | 'audit'>('details')
  const [editing, setEditing] = useState(false)
  const [voidSaleConfirm, setVoidSaleConfirm] = useState(false)
  const [voidPaymentId, setVoidPaymentId] = useState<number | null>(null)

  const [payMethod, setPayMethod] = useState<PaymentMethod>('cash')
  const [payAmount, setPayAmount] = useState('')
  const [payDate, setPayDate] = useState(today)
  const [payError, setPayError] = useState<string | null>(null)

  const [editDate, setEditDate] = useState('')
  const [editNotes, setEditNotes] = useState('')
  const [editReason, setEditReason] = useState('')
  const [editItems, setEditItems] = useState<EditItemRow[]>([])
  const [addProductId, setAddProductId] = useState('')

  const saleQ = useQuery({
    queryKey: queryKeys.sale(saleId ?? 0),
    queryFn: () => api.getSale(saleId!),
    enabled: saleId !== null,
  })

  const auditQ = useQuery({
    queryKey: queryKeys.auditLogs({ entity_type: 'sales_entry', entity_id: saleId }),
    queryFn: () => api.listAuditLogs({ entity_type: 'sales_entry', entity_id: saleId!, limit: 50 }),
    enabled: saleId !== null && tab === 'audit',
  })

  const sellableProductsQ = useQuery({
    queryKey: queryKeys.products({ status: 'active', sellable_only: true }),
    queryFn: () => api.listProducts({ status: 'active', sellable_only: true }),
    enabled: editing,
  })

  const sale: Sale | undefined = saleQ.data

  useEffect(() => {
    if (sale) {
      setPayAmount(sale.outstanding_amount === '0.00' ? '' : sale.outstanding_amount.replace(/\.00$/, ''))
      setPayDate(today)
    }
  }, [sale, today])

  const startEdit = () => {
    if (!sale) return
    setEditDate(sale.transaction_date)
    setEditNotes(sale.notes ?? '')
    setEditReason('')
    setEditItems(
      sale.items.map((i) => ({
        key: `existing-${i.id}`,
        id: i.id,
        name: i.product_name_snapshot,
        unitPrice: i.unit_price_snapshot,
        quantity: i.quantity,
      })),
    )
    setEditing(true)
  }

  const addPaymentMut = useMutation({
    mutationFn: () =>
      api.addSalePayment(sale!.id, {
        payment_method: payMethod,
        amount: fromKobo(toKobo(payAmount)),
        received_on: payDate || today,
      }),
    onSuccess: async () => {
      await invalidateFinancialData(qc)
      setPayError(null)
      notify('Payment recorded against sale.')
    },
  })

  const voidPaymentMut = useMutation({
    mutationFn: ({ paymentId, reason }: { paymentId: number; reason: string }) =>
      api.voidSalePayment(sale!.id, paymentId, reason),
    onSuccess: async () => {
      await invalidateFinancialData(qc)
      setVoidPaymentId(null)
      notify('Payment reversed.')
    },
  })

  const updateSaleMut = useMutation({
    mutationFn: () =>
      api.updateSale(sale!.id, {
        transaction_date: editDate,
        notes: editNotes.trim() || null,
        reason: editReason.trim() || null,
        items: editItems.map((row) =>
          row.id !== undefined
            ? { id: row.id, quantity: row.quantity }
            : { product_id: row.product_id, quantity: row.quantity },
        ),
      }),
    onSuccess: async () => {
      await invalidateFinancialData(qc)
      setEditing(false)
      notify('Sale updated.')
    },
  })

  const voidSaleMut = useMutation({
    mutationFn: (reason: string) => api.voidSale(sale!.id, reason),
    onSuccess: async () => {
      await invalidateFinancialData(qc)
      setVoidSaleConfirm(false)
      setEditing(false)
      notify('Sale reversed and kept in audit history.')
    },
  })

  const handleClose = () => {
    setEditing(false)
    setTab('details')
    setPayError(null)
    onClose()
  }

  const handleAddPaymentSubmit = () => {
    setPayError(null)
    if (!sale) return
    if (!isValidPositiveMoney(payAmount)) {
      setPayError('Enter a positive payment amount.')
      return
    }
    if (toKobo(payAmount) > toKobo(sale.outstanding_amount)) {
      setPayError(
        `Payment cannot exceed the outstanding balance of ${formatNGN(sale.outstanding_amount, { hideZeroDecimals: true })}.`,
      )
      return
    }
    addPaymentMut.mutate()
  }

  const editPreviewTotal = fromKobo(
    editItems.reduce((sum, r) => sum + toKobo(lineSubtotal(r.quantity, r.unitPrice)), 0),
  )

  return (
    <>
      <Modal
        open={saleId !== null}
        onClose={handleClose}
        title={sale ? `Sale · ${formatDisplayDate(sale.transaction_date)}` : 'Sale Details'}
        subtitle={sale ? `Recorded by ${sale.created_by_name ?? 'Star Treats Owner'}` : undefined}
        size="lg"
        lightDismiss={!editing}
      >
        {saleQ.isLoading && <p className="py-6 text-center text-sm text-[var(--text-muted)]">Loading sale…</p>}
        <ErrorBanner error={saleQ.error} />

        {sale && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <RecordStatusBadge status={sale.status} />
                <PaymentStatusBadge status={sale.payment_status} />
              </div>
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

            {sale.status === 'voided' && (
              <div className="rounded-xl border border-[var(--status-error-border)] bg-[var(--status-error-soft)] px-4 py-3 text-sm text-[#fad6d2]">
                Reversed on {formatDateTime(sale.voided_at)}
                {sale.void_reason ? ` · Reason: ${sale.void_reason}` : ''}
              </div>
            )}

            {tab === 'details' ? (
              <>
                <dl className="grid grid-cols-3 gap-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] p-4">
                  <div>
                    <dt className="text-xs text-[var(--text-muted)]">Total</dt>
                    <dd className="mt-1 text-base font-bold text-[var(--text-primary)] tabular-nums sm:text-lg">
                      {formatNGN(sale.total_amount, { hideZeroDecimals: true })}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-[var(--text-muted)]">Received</dt>
                    <dd className="mt-1 text-base font-bold text-[#7bd3ac] tabular-nums sm:text-lg">
                      {formatNGN(sale.amount_received, { hideZeroDecimals: true })}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-[var(--text-muted)]">Outstanding</dt>
                    <dd className="mt-1 text-base font-bold text-[#f0be74] tabular-nums sm:text-lg">
                      {formatNGN(sale.outstanding_amount, { hideZeroDecimals: true })}
                    </dd>
                  </div>
                </dl>

                {!editing ? (
                  <div>
                    <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-sm font-bold text-[var(--text-primary)]">Products Sold</h2>
                      {sale.status === 'active' && (
                        <div className="flex items-center gap-2">
                          <button type="button" onClick={startEdit} className="sf-btn-secondary min-h-[38px] px-3 text-xs">
                            <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setVoidSaleConfirm(true)}
                            className="sf-btn-danger min-h-[38px] px-3 text-xs"
                          >
                            <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                            Reverse Sale
                          </button>
                        </div>
                      )}
                    </div>
                    <div className="divide-y divide-[var(--border-subtle)]/70 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]">
                      {sale.items.map((item) => (
                        <div key={item.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                          <div className="min-w-0">
                            <p className="font-semibold text-[var(--text-primary)]">{item.product_name_snapshot}</p>
                            <p className="text-xs text-[var(--text-muted)] tabular-nums">
                              {item.category_name_snapshot} · {item.quantity} ×{' '}
                              {formatNGN(item.unit_price_snapshot, { hideZeroDecimals: true })}
                            </p>
                          </div>
                          <p className="shrink-0 font-bold text-[var(--text-primary)] tabular-nums">
                            {formatNGN(item.subtotal, { hideZeroDecimals: true })}
                          </p>
                        </div>
                      ))}
                    </div>
                    {sale.notes && (
                      <p className="mt-2.5 text-sm text-[var(--text-secondary)]">
                        <strong className="text-[var(--text-primary)]">Note:</strong> {sale.notes}
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3.5 rounded-2xl border border-[var(--accent-border)] bg-[var(--bg-surface-2)] p-4">
                    <h2 className="text-base font-bold text-[var(--text-primary)]">Edit Sale</h2>
                    <p className="text-xs text-[var(--text-secondary)]">
                      Existing items preserve their original selling price at the time of sale.
                    </p>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">Sale Date</label>
                        <input
                          type="date"
                          value={editDate}
                          max={today}
                          onChange={(e) => setEditDate(e.target.value)}
                          className="sf-input"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">Reason</label>
                        <input
                          type="text"
                          value={editReason}
                          onChange={(e) => setEditReason(e.target.value)}
                          placeholder="e.g. Updated quantity"
                          className="sf-input"
                        />
                      </div>
                    </div>

                    <div className="space-y-2">
                      {editItems.map((row) => (
                        <div
                          key={row.key}
                          className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-sm"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-[var(--text-primary)]">{row.name}</p>
                            <p className="text-xs text-[var(--text-muted)] tabular-nums">
                              {formatNGN(row.unitPrice, { hideZeroDecimals: true })} each
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <input
                              type="number"
                              min={1}
                              max={100000}
                              value={row.quantity}
                              onChange={(e) =>
                                setEditItems((prev) =>
                                  prev.map((x) =>
                                    x.key === row.key
                                      ? { ...x, quantity: Math.max(1, Math.floor(Number(e.target.value) || 1)) }
                                      : x,
                                  ),
                                )
                              }
                              className="h-10 w-16 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-center text-sm font-bold text-[var(--text-primary)] tabular-nums"
                            />
                            <button
                              type="button"
                              disabled={editItems.length <= 1}
                              onClick={() => setEditItems((prev) => prev.filter((x) => x.key !== row.key))}
                              aria-label={`Remove ${row.name}`}
                              className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-[var(--text-muted)] hover:bg-[var(--status-error-soft)] hover:text-[#f39a91] disabled:opacity-35"
                            >
                              <Trash2 className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="flex gap-2">
                      <select
                        value={addProductId}
                        onChange={(e) => setAddProductId(e.target.value)}
                        className="sf-input flex-1"
                        aria-label="Add product to sale"
                      >
                        <option value="">Add another product…</option>
                        {(sellableProductsQ.data ?? []).map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.product_name} ({formatNGN(p.selling_price, { hideZeroDecimals: true })})
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={!addProductId}
                        onClick={() => {
                          const p = sellableProductsQ.data?.find((x) => String(x.id) === addProductId)
                          if (!p) return
                          setEditItems((prev) => [
                            ...prev,
                            {
                              key: `new-${Date.now()}`,
                              product_id: p.id,
                              name: p.product_name,
                              unitPrice: p.selling_price,
                              quantity: 1,
                            },
                          ])
                          setAddProductId('')
                        }}
                        className="sf-btn-secondary shrink-0"
                      >
                        Add
                      </button>
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">Notes</label>
                      <input
                        type="text"
                        value={editNotes}
                        onChange={(e) => setEditNotes(e.target.value)}
                        className="sf-input"
                      />
                    </div>

                    <ErrorBanner error={updateSaleMut.error} />

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <p className="text-sm font-bold text-[var(--text-primary)] tabular-nums">
                        New Total: {formatNGN(editPreviewTotal, { hideZeroDecimals: true })}
                      </p>
                      <div className="flex gap-2">
                        <button type="button" onClick={() => setEditing(false)} className="sf-btn-secondary text-sm">
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={updateSaleMut.isPending}
                          onClick={() => updateSaleMut.mutate()}
                          className="sf-btn-primary text-sm"
                        >
                          <Check className="h-4 w-4" aria-hidden="true" />
                          {updateSaleMut.isPending ? 'Saving…' : 'Save'}
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* Payments */}
                <div>
                  <h2 className="mb-2.5 text-sm font-bold text-[var(--text-primary)]">Payments Recorded</h2>
                  {sale.payments.length > 0 ? (
                    <div className="divide-y divide-[var(--border-subtle)]/70 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]">
                      {sale.payments.map((p) => (
                        <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                          <div className="flex flex-wrap items-center gap-2">
                            <PaymentMethodPill method={p.payment_method} />
                            <span className="text-xs text-[var(--text-muted)]">
                              {formatDisplayDate(p.received_on)}
                            </span>
                            {p.status === 'voided' && <RecordStatusBadge status="voided" />}
                          </div>
                          <div className="flex items-center gap-3">
                            <span
                              className={`font-bold tabular-nums ${
                                p.status === 'voided'
                                  ? 'text-[var(--text-muted)] line-through'
                                  : 'text-[var(--text-primary)]'
                              }`}
                            >
                              {formatNGN(p.amount, { hideZeroDecimals: true })}
                            </span>
                            {sale.status === 'active' && p.status === 'active' && (
                              <button
                                type="button"
                                onClick={() => setVoidPaymentId(p.id)}
                                className="min-h-[36px] text-xs font-semibold text-[#f39a91] hover:underline"
                              >
                                Reverse
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="rounded-2xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-4 py-3.5 text-sm text-[var(--text-muted)]">
                      No payments recorded yet.
                    </p>
                  )}

                  {sale.status === 'active' && toKobo(sale.outstanding_amount) > 0 && !editing && (
                    <div className="mt-3.5 space-y-3 rounded-2xl border border-[var(--status-success-border)] bg-[var(--status-success-soft)] p-4">
                      <p className="text-sm font-bold text-[#7bd3ac]">
                        Record Payment (Balance: {formatNGN(sale.outstanding_amount, { hideZeroDecimals: true })})
                      </p>
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                        <select
                          value={payMethod}
                          onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
                          aria-label="Payment method"
                          className="sf-input"
                        >
                          <option value="cash">Cash</option>
                          <option value="bank_transfer">Bank Transfer</option>
                          <option value="pos">POS</option>
                        </select>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={payAmount}
                          onChange={(e) => setPayAmount(e.target.value)}
                          placeholder="Amount (₦)"
                          aria-label="Payment amount"
                          className="sf-input tabular-nums"
                        />
                        <input
                          type="date"
                          value={payDate}
                          max={today}
                          onChange={(e) => setPayDate(e.target.value)}
                          aria-label="Payment received date"
                          className="sf-input"
                        />
                      </div>
                      {payError && <p className="text-sm font-medium text-[#f39a91]">{payError}</p>}
                      <ErrorBanner error={addPaymentMut.error} />
                      <button
                        type="button"
                        disabled={addPaymentMut.isPending}
                        onClick={handleAddPaymentSubmit}
                        className="sf-btn-primary w-full sm:w-auto"
                      >
                        <Plus className="h-4 w-4" aria-hidden="true" />
                        {addPaymentMut.isPending ? 'Recording…' : 'Record Payment'}
                      </button>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <AuditList
                logs={auditQ.data ?? []}
                loading={auditQ.isLoading}
                emptyText="No history recorded for this sale yet."
              />
            )}
          </div>
        )}
      </Modal>

      <ConfirmModal
        open={voidSaleConfirm}
        onClose={() => setVoidSaleConfirm(false)}
        onConfirm={async (reason) => {
          await voidSaleMut.mutateAsync(reason)
        }}
        title="Reverse This Sale?"
        message="Reversing removes this sale from totals and reports while keeping a permanent audit record."
        confirmLabel="Reverse Sale"
        showReason
        loading={voidSaleMut.isPending}
      />

      <ConfirmModal
        open={voidPaymentId !== null}
        onClose={() => setVoidPaymentId(null)}
        onConfirm={async (reason) => {
          if (voidPaymentId !== null) {
            await voidPaymentMut.mutateAsync({ paymentId: voidPaymentId, reason })
          }
        }}
        title="Reverse This Payment?"
        message="Reversing restores this amount to the sale's outstanding balance and keeps the history."
        confirmLabel="Reverse Payment"
        showReason
        loading={voidPaymentMut.isPending}
      />
    </>
  )
}
