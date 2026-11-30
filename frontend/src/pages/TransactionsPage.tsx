import { useId, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, ClipboardPlus, Plus, SlidersHorizontal } from 'lucide-react'
import { api } from '../lib/api'
import { businessTodayISO, formatDisplayDate } from '../lib/dates'
import { formatNGN, fromKobo, isValidPositiveMoney, toKobo } from '../lib/money'
import { invalidateFinancialData, queryKeys } from '../lib/queryKeys'
import type { Expense, ExpensePaymentMethod, PaymentMethod, PaymentStatus, RecordStatus } from '../types/api'
import { useAuth } from '../context/AuthContext'
import { PaymentMethodPill, PaymentStatusBadge, RecordStatusBadge } from '../components/StatusBadges'
import { SaleDetailModal } from '../components/SaleDetailModal'
import { ExpenseDetailModal } from '../components/ExpenseDetailModal'
import { Modal } from '../components/Modal'
import { ErrorBanner } from '../components/ErrorBanner'
import { useToast } from '../components/ToastProvider'

export function TransactionsPage() {
  const { user } = useAuth()
  const qc = useQueryClient()
  const { notify } = useToast()
  const today = businessTodayISO(user?.business.timezone ?? 'Africa/Lagos')
  const [searchParams, setSearchParams] = useSearchParams()
  const activeTab = searchParams.get('tab') === 'expenses' ? 'expenses' : 'sales'

  const salesCaptionId = useId()
  const expensesCaptionId = useId()
  const [showFilters, setShowFilters] = useState(false)

  // Sales filters
  const [sStart, setSStart] = useState('')
  const [sEnd, setSEnd] = useState('')
  const [sStatus, setSStatus] = useState<RecordStatus | ''>('')
  const [sPayStatus, setSPayStatus] = useState<PaymentStatus | ''>('')
  const [sPayMethod, setSPayMethod] = useState<PaymentMethod | ''>('')
  const [sCatId, setSCatId] = useState('')
  const [sProdId, setSProdId] = useState('')
  const [sPage, setSPage] = useState(1)

  // Expense filters
  const [eStart, setEStart] = useState('')
  const [eEnd, setEEnd] = useState('')
  const [eStatus, setEStatus] = useState<RecordStatus | ''>('')
  const [eCatId, setECatId] = useState('')
  const [eMethod, setEMethod] = useState<ExpensePaymentMethod | ''>('')
  const [ePage, setEPage] = useState(1)

  // Modals
  const [selectedSaleId, setSelectedSaleId] = useState<number | null>(null)
  const [selectedExpense, setSelectedExpense] = useState<Expense | null>(null)
  const [newExpenseOpen, setNewExpenseOpen] = useState(false)

  // Quick expense form
  const [neCatId, setNeCatId] = useState('')
  const [neAmount, setNeAmount] = useState('')
  const [neMethod, setNeMethod] = useState<ExpensePaymentMethod | ''>('')
  const [neDate, setNeDate] = useState(today)
  const [neDesc, setNeDesc] = useState('')
  const [neErr, setNeErr] = useState<string | null>(null)

  const categoriesQ = useQuery({
    queryKey: queryKeys.categories(true),
    queryFn: () => api.listCategories(true),
  })
  const productsQ = useQuery({
    queryKey: queryKeys.products({ status: 'all' }),
    queryFn: () => api.listProducts({ status: 'all' }),
  })
  const expenseCatsQ = useQuery({
    queryKey: queryKeys.expenseCategories,
    queryFn: () => api.listExpenseCategories(),
  })

  const salesFilters = {
    start: sStart || undefined,
    end: sEnd || undefined,
    status: sStatus || undefined,
    payment_status: sPayStatus || undefined,
    payment_method: sPayMethod || undefined,
    category_id: sCatId ? Number(sCatId) : undefined,
    product_id: sProdId ? Number(sProdId) : undefined,
    page: sPage,
    page_size: 20,
  }

  const salesQ = useQuery({
    queryKey: queryKeys.sales(salesFilters),
    queryFn: () => api.listSales(salesFilters),
    enabled: activeTab === 'sales',
  })

  const expenseFilters = {
    start: eStart || undefined,
    end: eEnd || undefined,
    status: eStatus || undefined,
    category_id: eCatId ? Number(eCatId) : undefined,
    payment_method: eMethod || undefined,
    page: ePage,
    page_size: 20,
  }

  const expensesQ = useQuery({
    queryKey: queryKeys.expenses(expenseFilters),
    queryFn: () => api.listExpenses(expenseFilters),
    enabled: activeTab === 'expenses',
  })

  const createExpMut = useMutation({
    mutationFn: () =>
      api.createExpense({
        category_id: Number(neCatId),
        amount: fromKobo(toKobo(neAmount)),
        payment_method: neMethod || null,
        transaction_date: neDate || today,
        description: neDesc.trim() || null,
      }),
    onSuccess: async () => {
      await invalidateFinancialData(qc)
      setNewExpenseOpen(false)
      setNeAmount('')
      setNeDesc('')
      setNeErr(null)
      notify('Expense recorded.')
    },
  })

  const activeSalesFilterCount = [sStart, sEnd, sStatus, sPayStatus, sPayMethod, sCatId, sProdId].filter(Boolean).length
  const activeExpFilterCount = [eStart, eEnd, eStatus, eCatId, eMethod].filter(Boolean).length
  const currentFilterCount = activeTab === 'sales' ? activeSalesFilterCount : activeExpFilterCount

  const setTab = (t: 'sales' | 'expenses') => {
    setSearchParams(t === 'expenses' ? { tab: 'expenses' } : {})
  }

  const salesTotalPages = Math.max(1, Math.ceil((salesQ.data?.total ?? 0) / 20))
  const expTotalPages = Math.max(1, Math.ceil((expensesQ.data?.total ?? 0) / 20))

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-3xl text-[var(--text-primary)]">Ledger</h1>
          <p className="mt-1 text-[15px] text-[var(--text-secondary)]">
            Tap any entry to inspect details, record a later payment, edit, or reverse it.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={() => {
              if (!neCatId && expenseCatsQ.data?.[0]) setNeCatId(String(expenseCatsQ.data[0].id))
              setNewExpenseOpen(true)
            }}
            className="sf-btn-secondary flex-1 sm:flex-none"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add Expense
          </button>
          <Link to="/daily" className="sf-btn-primary flex-1 sm:flex-none">
            <ClipboardPlus className="h-4.5 w-4.5" aria-hidden="true" />
            Record Daily
          </Link>
        </div>
      </div>

      {/* Tabs + Collapsible Filter Toggle */}
      <div className="flex items-center gap-2.5">
        <div className="grid flex-1 grid-cols-2 gap-1.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5">
          <button
            type="button"
            onClick={() => setTab('sales')}
            aria-pressed={activeTab === 'sales'}
            className={`min-h-[42px] rounded-xl px-3 text-sm font-bold transition ${
              activeTab === 'sales'
                ? 'bg-[var(--accent-primary)] text-[#fff9f2]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-2)]'
            }`}
          >
            Sales {salesQ.data ? `(${salesQ.data.total})` : ''}
          </button>
          <button
            type="button"
            onClick={() => setTab('expenses')}
            aria-pressed={activeTab === 'expenses'}
            className={`min-h-[42px] rounded-xl px-3 text-sm font-bold transition ${
              activeTab === 'expenses'
                ? 'bg-[var(--accent-primary)] text-[#fff9f2]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-2)]'
            }`}
          >
            Expenses {expensesQ.data ? `(${expensesQ.data.total})` : ''}
          </button>
        </div>

        <button
          type="button"
          onClick={() => setShowFilters((v) => !v)}
          aria-expanded={showFilters}
          className={`sf-btn-secondary shrink-0 ${
            showFilters || currentFilterCount > 0 ? 'border-[var(--accent-border)] text-[var(--accent-secondary)]' : ''
          }`}
        >
          <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
          <span className="hidden sm:inline">Filters</span>
          {currentFilterCount > 0 && (
            <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-xs font-bold">
              {currentFilterCount}
            </span>
          )}
        </button>
      </div>

      {/* ================================ SALES TAB ================================ */}
      {activeTab === 'sales' ? (
        <div className="space-y-4">
          {showFilters && (
            <div className="sf-card grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
              <label className="text-xs font-semibold text-[var(--text-secondary)]">
                From date
                <input
                  type="date"
                  value={sStart}
                  max={sEnd || today}
                  onChange={(e) => {
                    setSStart(e.target.value)
                    setSPage(1)
                  }}
                  className="sf-input mt-1"
                />
              </label>
              <label className="text-xs font-semibold text-[var(--text-secondary)]">
                To date
                <input
                  type="date"
                  value={sEnd}
                  min={sStart}
                  max={today}
                  onChange={(e) => {
                    setSEnd(e.target.value)
                    setSPage(1)
                  }}
                  className="sf-input mt-1"
                />
              </label>
              <label className="text-xs font-semibold text-[var(--text-secondary)]">
                Payment status
                <select
                  value={sPayStatus}
                  onChange={(e) => {
                    setSPayStatus(e.target.value as PaymentStatus | '')
                    setSPage(1)
                  }}
                  className="sf-input mt-1"
                >
                  <option value="">All payment statuses</option>
                  <option value="paid">Paid</option>
                  <option value="partial">Partial</option>
                  <option value="unpaid">Unpaid / Credit</option>
                  <option value="unrecorded">Payment Unrecorded</option>
                </select>
              </label>
              <label className="text-xs font-semibold text-[var(--text-secondary)]">
                Payment method
                <select
                  value={sPayMethod}
                  onChange={(e) => {
                    setSPayMethod(e.target.value as PaymentMethod | '')
                    setSPage(1)
                  }}
                  className="sf-input mt-1"
                >
                  <option value="">All methods</option>
                  <option value="cash">Cash</option>
                  <option value="bank_transfer">Bank Transfer</option>
                  <option value="pos">POS</option>
                </select>
              </label>
              <label className="text-xs font-semibold text-[var(--text-secondary)]">
                Category
                <select
                  value={sCatId}
                  onChange={(e) => {
                    setSCatId(e.target.value)
                    setSPage(1)
                  }}
                  className="sf-input mt-1"
                >
                  <option value="">All categories</option>
                  {(categoriesQ.data ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.category_name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-semibold text-[var(--text-secondary)]">
                Product
                <select
                  value={sProdId}
                  onChange={(e) => {
                    setSProdId(e.target.value)
                    setSPage(1)
                  }}
                  className="sf-input mt-1"
                >
                  <option value="">All products</option>
                  {(productsQ.data ?? []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.product_name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-semibold text-[var(--text-secondary)]">
                Status
                <select
                  value={sStatus}
                  onChange={(e) => {
                    setSStatus(e.target.value as RecordStatus | '')
                    setSPage(1)
                  }}
                  className="sf-input mt-1"
                >
                  <option value="">Active &amp; Reversed</option>
                  <option value="active">Active only</option>
                  <option value="voided">Reversed only</option>
                </select>
              </label>
              <div className="flex items-end">
                <button
                  type="button"
                  onClick={() => {
                    setSStart('')
                    setSEnd('')
                    setSStatus('')
                    setSPayStatus('')
                    setSPayMethod('')
                    setSCatId('')
                    setSProdId('')
                    setSPage(1)
                  }}
                  className="sf-btn-secondary w-full text-sm"
                >
                  Clear Filters
                </button>
              </div>
            </div>
          )}

          <ErrorBanner error={salesQ.error} />

          {salesQ.isLoading ? (
            <div className="space-y-3" aria-busy="true">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-24 animate-pulse rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]" />
              ))}
            </div>
          ) : salesQ.data && salesQ.data.items.length > 0 ? (
            <>
              {/* Mobile Transaction Cards */}
              <div className="space-y-3 md:hidden">
                {salesQ.data.items.map((sale) => (
                  <button
                    key={sale.id}
                    type="button"
                    onClick={() => setSelectedSaleId(sale.id)}
                    className={`sf-card block w-full p-4 text-left transition hover:border-[var(--border-strong)] ${
                      sale.status === 'voided' ? 'opacity-65' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[var(--text-primary)]">
                          {formatDisplayDate(sale.transaction_date)}
                        </p>
                        <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
                          {sale.items
                            .slice(0, 2)
                            .map((i) => `${i.quantity}× ${i.product_name_snapshot}`)
                            .join(', ')}
                          {sale.items.length > 2 ? ` +${sale.items.length - 2} more` : ''}
                        </p>
                      </div>
                      <p className="shrink-0 text-base font-bold text-[var(--text-primary)] tabular-nums">
                        {formatNGN(sale.total_amount, { hideZeroDecimals: true })}
                      </p>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)]/70 pt-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <PaymentStatusBadge status={sale.payment_status} />
                        {sale.status === 'voided' && <RecordStatusBadge status="voided" />}
                        {sale.payment_methods.map((m) => (
                          <PaymentMethodPill key={m} method={m} />
                        ))}
                      </div>
                      {sale.outstanding_amount !== '0.00' && sale.status === 'active' && (
                        <span className="text-xs font-semibold text-[#f0be74] tabular-nums">
                          Owed: {formatNGN(sale.outstanding_amount, { hideZeroDecimals: true })}
                        </span>
                      )}
                    </div>
                  </button>
                ))}
              </div>

              {/* Desktop Table */}
              <div
                tabIndex={0}
                role="region"
                aria-labelledby={salesCaptionId}
                className="table-wrapper hidden md:block"
              >
                <table className="sf-table">
                  <caption id={salesCaptionId} className="visually-hidden">
                    Recorded sales entries
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Date &amp; Items</th>
                      <th scope="col" className="text-right">Total</th>
                      <th scope="col" className="text-right">Received</th>
                      <th scope="col" className="text-right">Outstanding</th>
                      <th scope="col">Payment</th>
                      <th scope="col">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {salesQ.data.items.map((sale) => (
                      <tr
                        key={sale.id}
                        onClick={() => setSelectedSaleId(sale.id)}
                        className={`sf-clickable ${sale.status === 'voided' ? 'opacity-65' : ''}`}
                      >
                        <th scope="row">
                          <span className="block font-semibold text-[var(--text-primary)]">
                            {formatDisplayDate(sale.transaction_date)}
                          </span>
                          <span className="block text-xs font-normal text-[var(--text-secondary)]">
                            {sale.items
                              .slice(0, 2)
                              .map((i) => `${i.quantity}× ${i.product_name_snapshot}`)
                              .join(', ')}
                            {sale.items.length > 2 ? ` +${sale.items.length - 2} more` : ''}
                          </span>
                        </th>
                        <td className="text-right font-bold tabular-nums">
                          {formatNGN(sale.total_amount, { hideZeroDecimals: true })}
                        </td>
                        <td className="text-right text-[#7bd3ac] tabular-nums">
                          {formatNGN(sale.amount_received, { hideZeroDecimals: true })}
                        </td>
                        <td className="text-right text-[#f0be74] tabular-nums">
                          {formatNGN(sale.outstanding_amount, { hideZeroDecimals: true })}
                        </td>
                        <td>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <PaymentStatusBadge status={sale.payment_status} />
                            {sale.payment_methods.map((m) => (
                              <PaymentMethodPill key={m} method={m} />
                            ))}
                          </div>
                        </td>
                        <td>
                          <RecordStatusBadge status={sale.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex items-center justify-between text-sm text-[var(--text-secondary)]">
                <span>
                  Page {sPage} of {salesTotalPages}
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={sPage <= 1}
                    onClick={() => setSPage((p) => p - 1)}
                    className="sf-btn-secondary px-3 text-sm"
                  >
                    <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                    Prev
                  </button>
                  <button
                    type="button"
                    disabled={sPage >= salesTotalPages}
                    onClick={() => setSPage((p) => p + 1)}
                    className="sf-btn-secondary px-3 text-sm"
                  >
                    Next
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div className="sf-card px-6 py-10 text-center text-sm text-[var(--text-muted)]">
              No sales recorded matching these filters.
            </div>
          )}
        </div>
      ) : (
        /* ================================ EXPENSES TAB ================================ */
        <div className="space-y-4">
          {showFilters && (
            <div className="sf-card grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-6">
              <label className="text-xs font-semibold text-[var(--text-secondary)]">
                From date
                <input
                  type="date"
                  value={eStart}
                  max={eEnd || today}
                  onChange={(e) => {
                    setEStart(e.target.value)
                    setEPage(1)
                  }}
                  className="sf-input mt-1"
                />
              </label>
              <label className="text-xs font-semibold text-[var(--text-secondary)]">
                To date
                <input
                  type="date"
                  value={eEnd}
                  min={eStart}
                  max={today}
                  onChange={(e) => {
                    setEEnd(e.target.value)
                    setEPage(1)
                  }}
                  className="sf-input mt-1"
                />
              </label>
              <label className="text-xs font-semibold text-[var(--text-secondary)]">
                Category
                <select
                  value={eCatId}
                  onChange={(e) => {
                    setECatId(e.target.value)
                    setEPage(1)
                  }}
                  className="sf-input mt-1"
                >
                  <option value="">All categories</option>
                  {(expenseCatsQ.data ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.category_name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-semibold text-[var(--text-secondary)]">
                Method
                <select
                  value={eMethod}
                  onChange={(e) => {
                    setEMethod(e.target.value as ExpensePaymentMethod | '')
                    setEPage(1)
                  }}
                  className="sf-input mt-1"
                >
                  <option value="">All methods</option>
                  <option value="cash">Cash</option>
                  <option value="bank_transfer">Bank Transfer</option>
                  <option value="pos">POS</option>
                  <option value="other">Other</option>
                </select>
              </label>
              <label className="text-xs font-semibold text-[var(--text-secondary)]">
                Status
                <select
                  value={eStatus}
                  onChange={(e) => {
                    setEStatus(e.target.value as RecordStatus | '')
                    setEPage(1)
                  }}
                  className="sf-input mt-1"
                >
                  <option value="">Active &amp; Reversed</option>
                  <option value="active">Active only</option>
                  <option value="voided">Reversed only</option>
                </select>
              </label>
              <div className="flex items-end">
                <button
                  type="button"
                  onClick={() => {
                    setEStart('')
                    setEEnd('')
                    setECatId('')
                    setEMethod('')
                    setEStatus('')
                    setEPage(1)
                  }}
                  className="sf-btn-secondary w-full text-sm"
                >
                  Clear
                </button>
              </div>
            </div>
          )}

          <ErrorBanner error={expensesQ.error} />

          {expensesQ.isLoading ? (
            <div className="space-y-3" aria-busy="true">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-24 animate-pulse rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]" />
              ))}
            </div>
          ) : expensesQ.data && expensesQ.data.items.length > 0 ? (
            <>
              {/* Mobile Expense Cards */}
              <div className="space-y-3 md:hidden">
                {expensesQ.data.items.map((exp) => (
                  <button
                    key={exp.id}
                    type="button"
                    onClick={() => setSelectedExpense(exp)}
                    className={`sf-card block w-full p-4 text-left transition hover:border-[var(--border-strong)] ${
                      exp.status === 'voided' ? 'opacity-65' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-base font-bold text-[var(--text-primary)]">
                          {exp.category_name_snapshot}
                        </p>
                        <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
                          {formatDisplayDate(exp.transaction_date)}
                          {exp.description ? ` · ${exp.description}` : ''}
                        </p>
                      </div>
                      <p className="shrink-0 text-base font-bold text-[#f39a91] tabular-nums">
                        {formatNGN(exp.amount, { hideZeroDecimals: true })}
                      </p>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)]/70 pt-3">
                      <PaymentMethodPill method={exp.payment_method} />
                      <RecordStatusBadge status={exp.status} />
                    </div>
                  </button>
                ))}
              </div>

              {/* Desktop Expense Table */}
              <div
                tabIndex={0}
                role="region"
                aria-labelledby={expensesCaptionId}
                className="table-wrapper hidden md:block"
              >
                <table className="sf-table">
                  <caption id={expensesCaptionId} className="visually-hidden">
                    Recorded expenses
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Date &amp; Category</th>
                      <th scope="col">Description</th>
                      <th scope="col">Method</th>
                      <th scope="col" className="text-right">Amount</th>
                      <th scope="col">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {expensesQ.data.items.map((exp) => (
                      <tr
                        key={exp.id}
                        onClick={() => setSelectedExpense(exp)}
                        className={`sf-clickable ${exp.status === 'voided' ? 'opacity-65' : ''}`}
                      >
                        <th scope="row">
                          <span className="block font-semibold text-[var(--text-primary)]">
                            {formatDisplayDate(exp.transaction_date)}
                          </span>
                          <span className="block text-xs font-normal text-[var(--text-secondary)]">
                            {exp.category_name_snapshot}
                          </span>
                        </th>
                        <td className="text-[var(--text-secondary)]">{exp.description || '—'}</td>
                        <td>
                          <PaymentMethodPill method={exp.payment_method} />
                        </td>
                        <td className="text-right font-bold text-[#f39a91] tabular-nums">
                          {formatNGN(exp.amount, { hideZeroDecimals: true })}
                        </td>
                        <td>
                          <RecordStatusBadge status={exp.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex items-center justify-between text-sm text-[var(--text-secondary)]">
                <span>
                  Page {ePage} of {expTotalPages}
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={ePage <= 1}
                    onClick={() => setEPage((p) => p - 1)}
                    className="sf-btn-secondary px-3 text-sm"
                  >
                    <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                    Prev
                  </button>
                  <button
                    type="button"
                    disabled={ePage >= expTotalPages}
                    onClick={() => setEPage((p) => p + 1)}
                    className="sf-btn-secondary px-3 text-sm"
                  >
                    Next
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div className="sf-card px-6 py-10 text-center text-sm text-[var(--text-muted)]">
              No expenses recorded matching these filters.
            </div>
          )}
        </div>
      )}

      <SaleDetailModal saleId={selectedSaleId} onClose={() => setSelectedSaleId(null)} />
      <ExpenseDetailModal expense={selectedExpense} onClose={() => setSelectedExpense(null)} />

      {/* Quick Record Expense Modal */}
      <Modal
        open={newExpenseOpen}
        onClose={() => setNewExpenseOpen(false)}
        title="Add Expense"
        subtitle="Record a business expense directly."
        size="sm"
        footer={
          <>
            <button type="button" onClick={() => setNewExpenseOpen(false)} className="sf-btn-secondary flex-1">
              Cancel
            </button>
            <button
              type="button"
              disabled={createExpMut.isPending}
              onClick={() => {
                setNeErr(null)
                if (!neCatId) {
                  setNeErr('Select an expense category.')
                  return
                }
                if (!isValidPositiveMoney(neAmount)) {
                  setNeErr('Enter a positive Naira amount.')
                  return
                }
                createExpMut.mutate()
              }}
              className="sf-btn-primary flex-1"
            >
              {createExpMut.isPending ? 'Saving…' : 'Save Expense'}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <span className="mb-1.5 block text-sm font-semibold text-[var(--text-secondary)]">Category</span>
            <div className="grid grid-cols-2 gap-2">
              {(expenseCatsQ.data ?? []).map((c) => {
                const active = neCatId === String(c.id)
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setNeCatId(String(c.id))}
                    aria-pressed={active}
                    className={`min-h-[44px] rounded-xl border px-3 text-sm font-semibold transition ${
                      active
                        ? 'border-[var(--accent-secondary)] bg-[var(--accent-soft)] text-[var(--accent-secondary)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {c.category_name}
                  </button>
                )
              })}
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="ne-amt" className="mb-1.5 block text-sm font-semibold text-[var(--text-secondary)]">
                Amount (₦)
              </label>
              <input
                id="ne-amt"
                type="text"
                inputMode="decimal"
                placeholder="0"
                value={neAmount}
                onChange={(e) => setNeAmount(e.target.value)}
                className="sf-input tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="ne-date" className="mb-1.5 block text-sm font-semibold text-[var(--text-secondary)]">
                Date
              </label>
              <input
                id="ne-date"
                type="date"
                value={neDate}
                max={today}
                onChange={(e) => setNeDate(e.target.value)}
                className="sf-input"
              />
            </div>
          </div>
          <div>
            <label htmlFor="ne-method" className="mb-1.5 block text-sm font-semibold text-[var(--text-secondary)]">
              Payment Method (optional)
            </label>
            <select
              id="ne-method"
              value={neMethod}
              onChange={(e) => setNeMethod(e.target.value as ExpensePaymentMethod | '')}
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
            <label htmlFor="ne-desc" className="mb-1.5 block text-sm font-semibold text-[var(--text-secondary)]">
              Description (optional)
            </label>
            <input
              id="ne-desc"
              type="text"
              maxLength={500}
              placeholder="e.g. Cake boxes, flour, staff transport"
              value={neDesc}
              onChange={(e) => setNeDesc(e.target.value)}
              className="sf-input"
            />
          </div>
          {neErr && <ErrorBanner error={new Error(neErr)} />}
          <ErrorBanner error={createExpMut.error} />
        </div>
      </Modal>
    </div>
  )
}
