import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  ArrowRight,
  CakeSlice,
  Check,
  CheckCircle2,
  ChevronDown,
  Cookie,
  CupSoda,
  Layers,
  Minus,
  Plus,
  Search,
  Sparkles,
  Trash2,
  UtensilsCrossed,
} from 'lucide-react'
import { api, ApiError } from '../lib/api'
import { businessTodayISO, formatDisplayDate } from '../lib/dates'
import {
  formatNGN,
  fromKobo,
  isValidPositiveMoney,
  lineSubtotal,
  PAYMENT_METHOD_LABELS,
  toKobo,
} from '../lib/money'
import { invalidateFinancialData, queryKeys } from '../lib/queryKeys'
import type {
  DailySubmitResult,
  ExpensePaymentMethod,
  PaymentMethod,
  Product,
} from '../types/api'
import { useAuth } from '../context/AuthContext'
import { ConfirmModal } from '../components/ConfirmModal'
import { ErrorBanner } from '../components/ErrorBanner'
import { useToast } from '../components/ToastProvider'

type RecordStep = 1 | 2 | 3
type PaymentChoice = 'cash' | 'bank_transfer' | 'pos' | 'unpaid' | 'split'

interface PaymentDraft {
  id: string
  payment_method: PaymentMethod
  amount: string
  received_on: string
}

interface ExpenseDraft {
  id: string
  category_id: string
  amount: string
  payment_method: ExpensePaymentMethod | ''
  description: string
}

function makeKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `sf-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`
}

function CategoryIcon({ name }: { name: string }) {
  const lower = name.toLowerCase()
  if (lower.includes('banana') || lower.includes('bread')) return <CakeSlice className="h-5 w-5" aria-hidden="true" />
  if (lower.includes('cookie')) return <Cookie className="h-5 w-5" aria-hidden="true" />
  if (lower.includes('cupcake')) return <Sparkles className="h-5 w-5" aria-hidden="true" />
  if (lower.includes('rice') || lower.includes('krispie')) return <Layers className="h-5 w-5" aria-hidden="true" />
  if (lower.includes('milkshake') || lower.includes('shake') || lower.includes('drink')) {
    return <CupSoda className="h-5 w-5" aria-hidden="true" />
  }
  return <UtensilsCrossed className="h-5 w-5" aria-hidden="true" />
}

function ProductRow({
  product,
  qty,
  onSetQty,
}: {
  product: Product
  qty: number
  onSetQty: (next: number) => void
}) {
  if (!product.sellable) {
    return (
      <div className="flex items-center justify-between gap-3 py-3.5">
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-medium text-[var(--text-secondary)]">{product.product_name}</p>
          <p className="mt-0.5 text-sm text-[var(--text-muted)]">Price needs confirmation</p>
        </div>
        <Link
          to="/products?filter=unconfirmed"
          className="inline-flex min-h-[40px] shrink-0 items-center rounded-xl border border-[var(--status-warning-border)] bg-[var(--status-warning-soft)] px-3 text-xs font-semibold text-[#f8d7a4]"
        >
          Confirm
        </Link>
      </div>
    )
  }

  return (
    <div className="flex items-center justify-between gap-3 py-3.5">
      <div className="min-w-0 flex-1">
        <p className="text-[15px] font-semibold leading-snug text-[var(--text-primary)]">
          {product.product_name}
        </p>
        <p className="mt-0.5 text-sm font-medium text-[var(--text-secondary)] tabular-nums">
          {formatNGN(product.selling_price, { hideZeroDecimals: true })}
          {qty > 0 && (
            <span className="ml-2 font-semibold text-[var(--accent-secondary)]">
              · {formatNGN(lineSubtotal(qty, product.selling_price), { hideZeroDecimals: true })}
            </span>
          )}
        </p>
      </div>

      {qty === 0 ? (
        <button
          type="button"
          onClick={() => onSetQty(1)}
          aria-label={`Add ${product.product_name}`}
          className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border border-[var(--accent-border)] bg-[var(--accent-soft)] px-4 text-sm font-bold text-[var(--accent-secondary)] transition hover:bg-[var(--accent-primary)] hover:text-[#fff9f2]"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Add
        </button>
      ) : (
        <div
          className="inline-flex shrink-0 items-center gap-0.5 rounded-xl border border-[var(--accent-border)] bg-[var(--bg-surface-2)] p-1"
          role="group"
          aria-label={`${product.product_name} quantity`}
        >
          <button
            type="button"
            onClick={() => onSetQty(qty - 1)}
            aria-label={`Decrease ${product.product_name} quantity`}
            className="inline-flex h-11 w-11 items-center justify-center rounded-lg bg-[var(--bg-elevated)] text-[var(--text-primary)] transition hover:bg-[var(--border-subtle)]"
          >
            <Minus className="h-4 w-4" aria-hidden="true" />
          </button>
          <span
            aria-live="polite"
            className="min-w-[2rem] text-center text-base font-bold text-[var(--text-primary)] tabular-nums"
          >
            {qty}
          </span>
          <button
            type="button"
            onClick={() => onSetQty(qty + 1)}
            aria-label={`Increase ${product.product_name} quantity`}
            className="inline-flex h-11 w-11 items-center justify-center rounded-lg bg-[var(--accent-primary)] text-[#fff9f2] transition hover:bg-[var(--accent-primary-hover)]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  )
}

export function DailyActivityPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { notify } = useToast()
  const tz = user?.business.timezone ?? 'Africa/Lagos'
  const today = businessTodayISO(tz)

  const [step, setStep] = useState<RecordStep>(1)
  const [txDate, setTxDate] = useState(today)
  const [idempotencyKey, setIdempotencyKey] = useState(makeKey)

  // Step 1 state
  const [quantities, setQuantities] = useState<Record<number, number>>({})
  const [search, setSearch] = useState('')
  const [noSalesToday, setNoSalesToday] = useState(false)

  // Step 2 state — Payments
  const [paymentChoice, setPaymentChoice] = useState<PaymentChoice>('cash')
  const [splitPayments, setSplitPayments] = useState<PaymentDraft[]>([
    { id: 'p1', payment_method: 'cash', amount: '', received_on: today },
  ])
  const [saleNotes, setSaleNotes] = useState('')

  // Step 2 state — Expenses
  const [hasExpenses, setHasExpenses] = useState<boolean | null>(null)
  const [expenses, setExpenses] = useState<ExpenseDraft[]>([])

  // Errors & completion
  const [validationError, setValidationError] = useState<string | null>(null)
  const [priceMismatchNotice, setPriceMismatchNotice] = useState<string | null>(null)
  const [receipt, setReceipt] = useState<DailySubmitResult | null>(null)
  const [noActivityModal, setNoActivityModal] = useState(false)

  const productsQ = useQuery({
    queryKey: queryKeys.products({ status: 'active' }),
    queryFn: () => api.listProducts({ status: 'active' }),
  })
  const categoriesQ = useQuery({
    queryKey: queryKeys.categories(false),
    queryFn: () => api.listCategories(false),
  })
  const expenseCatsQ = useQuery({
    queryKey: queryKeys.expenseCategories,
    queryFn: () => api.listExpenseCategories(),
  })

  const activeProducts = productsQ.data ?? []
  const activeCategories = categoriesQ.data ?? []
  const expenseCategories = expenseCatsQ.data ?? []

  // Group active products by category preserving category order
  const categoriesWithProducts = useMemo(() => {
    const byCat = new Map<number, Product[]>()
    for (const p of activeProducts) {
      const list = byCat.get(p.category_id) ?? []
      list.push(p)
      byCat.set(p.category_id, list)
    }
    return activeCategories.map((cat) => {
      const items = byCat.get(cat.id) ?? []
      const selectedCount = items.filter((p) => (quantities[p.id] ?? 0) > 0).length
      const selectedUnits = items.reduce((sum, p) => sum + (quantities[p.id] ?? 0), 0)
      return { category: cat, products: items, selectedCount, selectedUnits }
    })
  }, [activeCategories, activeProducts, quantities])

  const searchResults = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return []
    return activeProducts.filter(
      (p) => p.product_name.toLowerCase().includes(q) || p.category_name.toLowerCase().includes(q),
    )
  }, [activeProducts, search])

  const selectedItems = useMemo(() => {
    return activeProducts
      .filter((p) => p.sellable && (quantities[p.id] ?? 0) > 0)
      .map((p) => ({
        product: p,
        quantity: quantities[p.id] ?? 0,
        subtotal: lineSubtotal(quantities[p.id] ?? 0, p.selling_price),
      }))
  }, [activeProducts, quantities])

  const totalProductsCount = selectedItems.length
  const totalUnits = selectedItems.reduce((sum, i) => sum + i.quantity, 0)
  const totalSalesKobo = selectedItems.reduce((sum, i) => sum + toKobo(i.subtotal), 0)
  const totalSalesStr = fromKobo(totalSalesKobo)

  const receivedKobo = useMemo(() => {
    if (selectedItems.length === 0) return 0
    if (paymentChoice === 'cash' || paymentChoice === 'bank_transfer' || paymentChoice === 'pos') {
      return totalSalesKobo
    }
    if (paymentChoice === 'split') {
      return splitPayments.reduce((sum, p) => sum + (isValidPositiveMoney(p.amount) ? toKobo(p.amount) : 0), 0)
    }
    return 0
  }, [selectedItems.length, paymentChoice, totalSalesKobo, splitPayments])

  const paymentExceedsTotal =
    selectedItems.length > 0 && paymentChoice === 'split' && receivedKobo > totalSalesKobo
  const outstandingKobo = Math.max(0, totalSalesKobo - receivedKobo)

  const activeExpenses = hasExpenses ? expenses : []
  const totalExpensesKobo = activeExpenses.reduce(
    (sum, e) => sum + (isValidPositiveMoney(e.amount) ? toKobo(e.amount) : 0),
    0,
  )
  const salesLessExpensesKobo = totalSalesKobo - totalExpensesKobo

  const setQty = (productId: number, next: number) => {
    const safe = Math.max(0, Math.min(100000, Math.floor(Number.isFinite(next) ? next : 0)))
    setNoSalesToday(false)
    setQuantities((prev) => {
      const copy = { ...prev }
      if (safe === 0) delete copy[productId]
      else copy[productId] = safe
      return copy
    })
  }

  const addExpenseRow = () => {
    const defaultCat = expenseCategories[0]?.id
    setExpenses((prev) => [
      ...prev,
      {
        id: `exp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        category_id: defaultCat ? String(defaultCat) : '',
        amount: '',
        payment_method: '',
        description: '',
      },
    ])
  }

  const handleSkipSales = () => {
    setQuantities({})
    setNoSalesToday(true)
    setHasExpenses(true)
    if (expenses.length === 0) {
      const defaultCat = expenseCategories[0]?.id
      setExpenses([
        {
          id: `exp-${Date.now()}`,
          category_id: defaultCat ? String(defaultCat) : '',
          amount: '',
          payment_method: '',
          description: '',
        },
      ])
    }
    setValidationError(null)
    setStep(2)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const goToStep2 = () => {
    setValidationError(null)
    if (txDate > today) {
      setValidationError('Transactions cannot be dated in the future.')
      return
    }
    if (selectedItems.length === 0) {
      setValidationError('Select at least one product, or tap "No sales today." below.')
      return
    }
    setNoSalesToday(false)
    setStep(2)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const validateAndGoToReview = () => {
    setValidationError(null)

    if (selectedItems.length > 0 && paymentChoice === 'split') {
      const filled = splitPayments.filter((p) => p.amount.trim() !== '')
      if (filled.length === 0) {
        setValidationError('Enter at least one payment amount, or select Unpaid / Credit.')
        return
      }
      for (const p of filled) {
        if (!isValidPositiveMoney(p.amount)) {
          setValidationError('Every payment amount must be a valid positive Naira amount.')
          return
        }
        if (p.received_on && p.received_on > today) {
          setValidationError('A payment cannot be dated in the future.')
          return
        }
      }
      if (receivedKobo > totalSalesKobo) {
        setValidationError('Total payments cannot exceed total sales.')
        return
      }
    }

    if (hasExpenses) {
      if (expenses.length === 0) {
        setValidationError('Add at least one expense, or choose "No, skip".')
        return
      }
      for (let i = 0; i < expenses.length; i++) {
        const row = expenses[i]
        if (!row.category_id) {
          setValidationError(`Choose a category for expense #${i + 1}.`)
          return
        }
        if (!isValidPositiveMoney(row.amount)) {
          setValidationError(`Enter a valid positive amount for expense #${i + 1}.`)
          return
        }
      }
    }

    if (selectedItems.length === 0 && activeExpenses.length === 0) {
      setValidationError('Add at least one expense, or confirm there was no activity today.')
      return
    }

    setStep(3)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const submitMut = useMutation({
    mutationFn: api.submitDaily,
    onSuccess: async (data) => {
      await invalidateFinancialData(qc)
      setReceipt(data)
      setPriceMismatchNotice(null)
      setValidationError(null)
      notify(
        data.duplicate
          ? 'Already saved — returned your original receipt.'
          : "Today's activity saved.",
      )
      window.scrollTo({ top: 0, behavior: 'smooth' })
    },
    onError: async (err) => {
      if (err instanceof ApiError && err.code === 'total_mismatch') {
        await qc.invalidateQueries({ queryKey: ['products'] })
        const calc =
          err.details && !Array.isArray(err.details) && typeof err.details.calculated_total === 'string'
            ? err.details.calculated_total
            : null
        setPriceMismatchNotice(
          `A product price changed while you were recording${
            calc ? ` (updated total: ${formatNGN(calc, { hideZeroDecimals: true })})` : ''
          }. Prices have been refreshed — please review and save again.`,
        )
        setIdempotencyKey(makeKey())
      }
    },
  })

  const confirmNoActivityMut = useMutation({
    mutationFn: () => api.confirmNoActivity(txDate),
    onSuccess: async () => {
      await invalidateFinancialData(qc)
      setNoActivityModal(false)
      notify(`Confirmed no sales or expenses for ${formatDisplayDate(txDate)}.`)
      navigate('/')
    },
  })

  const handleSave = () => {
    setValidationError(null)
    setPriceMismatchNotice(null)

    let salesPayload: Parameters<typeof api.submitDaily>[0]['sales'] = null
    if (selectedItems.length > 0) {
      let paymentsPayload: { payment_method: PaymentMethod; amount: string; received_on?: string | null }[] = []
      if (paymentChoice === 'cash' || paymentChoice === 'bank_transfer' || paymentChoice === 'pos') {
        paymentsPayload = [{ payment_method: paymentChoice, amount: totalSalesStr, received_on: txDate }]
      } else if (paymentChoice === 'split') {
        paymentsPayload = splitPayments
          .filter((p) => p.amount.trim() !== '')
          .map((p) => ({
            payment_method: p.payment_method,
            amount: fromKobo(toKobo(p.amount)),
            received_on: p.received_on || txDate,
          }))
      }
      salesPayload = {
        items: selectedItems.map((i) => ({ product_id: i.product.id, quantity: i.quantity })),
        payments: paymentsPayload,
        payment_recorded: true,
        expected_total: totalSalesStr,
        notes: saleNotes.trim() || null,
      }
    }

    const expensesPayload = activeExpenses.map((row) => ({
      category_id: Number(row.category_id),
      amount: fromKobo(toKobo(row.amount)),
      payment_method: row.payment_method || null,
      description: row.description.trim() || null,
    }))

    submitMut.mutate({
      transaction_date: txDate,
      idempotency_key: idempotencyKey,
      sales: salesPayload,
      expenses: expensesPayload,
    })
  }

  const resetAll = () => {
    setStep(1)
    setQuantities({})
    setSearch('')
    setNoSalesToday(false)
    setPaymentChoice('cash')
    setSplitPayments([{ id: 'p1', payment_method: 'cash', amount: '', received_on: txDate }])
    setSaleNotes('')
    setHasExpenses(null)
    setExpenses([])
    setValidationError(null)
    setPriceMismatchNotice(null)
    setReceipt(null)
    setIdempotencyKey(makeKey())
  }

  const expenseCatName = (idStr: string) =>
    expenseCategories.find((c) => String(c.id) === idStr)?.category_name ?? 'Expense'

  /* --------------------------------- SUCCESS RECEIPT --------------------------------- */
  if (receipt) {
    return (
      <div className="mx-auto max-w-xl space-y-5 pt-2">
        <div className="sf-card p-6 sm:p-7">
          <div className="flex items-start gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[var(--status-success-soft)] text-[var(--status-success)]">
              <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
            </div>
            <div>
              <h1 className="font-display text-2xl text-[var(--text-primary)]">
                Daily Activity Saved
              </h1>
              <p className="mt-1 text-sm text-[var(--text-secondary)]">
                {formatDisplayDate(receipt.transaction_date)}
                {receipt.duplicate ? ' · Already saved (duplicate prevented)' : ''}
              </p>
            </div>
          </div>

          <dl className="mt-6 grid grid-cols-2 gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] p-4">
            <div>
              <dt className="text-xs font-medium text-[var(--text-muted)]">Total Sales</dt>
              <dd className="mt-1 text-lg font-bold text-[var(--text-primary)] tabular-nums">
                {formatNGN(receipt.total_sales, { hideZeroDecimals: true })}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-[var(--text-muted)]">Total Expenses</dt>
              <dd className="mt-1 text-lg font-bold text-[#f39a91] tabular-nums">
                {formatNGN(receipt.total_expenses, { hideZeroDecimals: true })}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-[var(--text-muted)]">Amount Received</dt>
              <dd className="mt-1 text-base font-semibold text-[#7bd3ac] tabular-nums">
                {formatNGN(receipt.amount_received, { hideZeroDecimals: true })}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-[var(--text-muted)]">Outstanding Sales</dt>
              <dd className="mt-1 text-base font-semibold text-[#f0be74] tabular-nums">
                {formatNGN(receipt.outstanding_sales, { hideZeroDecimals: true })}
              </dd>
            </div>
            <div className="col-span-2 border-t border-[var(--border-subtle)] pt-3">
              <dt className="text-xs font-medium text-[var(--text-muted)]">
                Sales Less Recorded Expenses (not net profit)
              </dt>
              <dd className="mt-1 text-xl font-bold text-[var(--text-primary)] tabular-nums">
                {formatNGN(receipt.sales_less_expenses, { hideZeroDecimals: true })}
              </dd>
            </div>
          </dl>

          <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
            <Link to="/" className="sf-btn-primary flex-1">
              Back to Home
            </Link>
            <Link to="/transactions" className="sf-btn-secondary flex-1">
              View in Ledger
            </Link>
          </div>
          <button
            type="button"
            onClick={resetAll}
            className="mt-3 w-full py-2 text-center text-sm font-semibold text-[var(--accent-secondary)] hover:underline"
          >
            Record another entry
          </button>
        </div>
      </div>
    )
  }

  /* --------------------------------- RECORD WORKFLOW --------------------------------- */
  return (
    <div className="mx-auto max-w-2xl space-y-5">
      {/* Focused Back Bar + Subtle Step Progress */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => {
            setValidationError(null)
            if (step === 1) navigate('/')
            else if (step === 2) setStep(1)
            else setStep(2)
          }}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl px-2 text-sm font-semibold text-[var(--text-secondary)] transition hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
        >
          <ArrowLeft className="h-4.5 w-4.5" aria-hidden="true" />
          {step === 1 ? 'Back to Home' : step === 2 ? 'Back to Products' : 'Back to Payments & Expenses'}
        </button>

        <nav aria-label="Recording progress" className="flex items-center gap-1.5 text-xs font-semibold">
          <span className={step === 1 ? 'text-[var(--accent-secondary)]' : 'text-[var(--text-muted)]'}>
            Products
          </span>
          <span className="text-[var(--border-strong)]" aria-hidden="true">→</span>
          <span className={step === 2 ? 'text-[var(--accent-secondary)]' : 'text-[var(--text-muted)]'}>
            Payments &amp; Expenses
          </span>
          <span className="text-[var(--border-strong)]" aria-hidden="true">→</span>
          <span className={step === 3 ? 'text-[var(--accent-secondary)]' : 'text-[var(--text-muted)]'}>
            Review
          </span>
        </nav>
      </div>

      {/* ================================ STEP 1: PRODUCTS SOLD ================================ */}
      {step === 1 && (
        <div className="space-y-5">
          <div>
            <h1 className="font-display text-3xl text-[var(--text-primary)]">
              What did you sell today?
            </h1>
            <p className="mt-1.5 text-[15px] text-[var(--text-secondary)]">
              Select your products and enter how many you sold.
            </p>
          </div>

          {/* Business Date & Subtle Optional Search */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="sf-card flex flex-wrap items-center justify-between gap-2 px-4 py-3">
              <span className="text-sm font-semibold text-[var(--text-secondary)]">Business date</span>
              <input
                type="date"
                value={txDate}
                max={today}
                onChange={(e) => {
                  const next = e.target.value
                  setTxDate(next)
                  setSplitPayments((prev) => prev.map((p) => ({ ...p, received_on: next })))
                }}
                aria-label="Business date"
                className="min-w-0 max-w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-2.5 py-1.5 text-sm font-semibold text-[var(--text-primary)]"
              />
            </label>

            <div className="relative">
              <Search
                className="pointer-events-none absolute top-1/2 left-3.5 h-4.5 w-4.5 -translate-y-1/2 text-[var(--text-muted)]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search menu (optional)…"
                aria-label="Search menu products"
                className="sf-input h-full pl-10"
              />
            </div>
          </div>

          {/* Search Mode vs Collapsible 5-Category Accordion */}
          {search.trim() ? (
            <section aria-label="Search results" className="sf-card divide-y divide-[var(--border-subtle)] px-4">
              {searchResults.length > 0 ? (
                searchResults.map((p) => (
                  <ProductRow
                    key={p.id}
                    product={p}
                    qty={quantities[p.id] ?? 0}
                    onSetQty={(next) => setQty(p.id, next)}
                  />
                ))
              ) : (
                <p className="py-8 text-center text-sm text-[var(--text-muted)]">
                  No products match &ldquo;{search.trim()}&rdquo;.
                </p>
              )}
            </section>
          ) : productsQ.isLoading || categoriesQ.isLoading ? (
            <div className="space-y-3" aria-busy="true">
              {[1, 2, 3, 4, 5].map((n) => (
                <div
                  key={n}
                  className="h-18 animate-pulse rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                />
              ))}
            </div>
          ) : (
            <section aria-label="Product categories" className="space-y-3">
              {categoriesWithProducts.map(({ category, products, selectedCount, selectedUnits }) => (
                <details
                  key={category.id}
                  className={`sf-accordion ${selectedCount > 0 ? 'sf-accordion-selected' : ''}`}
                >
                  <summary>
                    <span
                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
                        selectedCount > 0
                          ? 'bg-[var(--accent-soft)] text-[var(--accent-secondary)]'
                          : 'bg-[var(--bg-surface-2)] text-[var(--text-secondary)]'
                      }`}
                    >
                      <CategoryIcon name={category.category_name} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-base font-bold text-[var(--text-primary)]">
                        {category.category_name}
                      </span>
                      <span className="mt-0.5 block text-sm text-[var(--text-secondary)]">
                        {products.length} {products.length === 1 ? 'product' : 'products'}
                        {selectedCount > 0 && (
                          <span className="font-semibold text-[var(--accent-secondary)]">
                            {' '}· {selectedCount} selected ({selectedUnits})
                          </span>
                        )}
                      </span>
                    </span>
                    <ChevronDown
                      className="sf-chevron h-5 w-5 shrink-0 text-[var(--text-muted)]"
                      aria-hidden="true"
                    />
                  </summary>

                  <div className="border-t border-[var(--border-subtle)] px-4 divide-y divide-[var(--border-subtle)]/70">
                    {products.length > 0 ? (
                      products.map((p) => (
                        <ProductRow
                          key={p.id}
                          product={p}
                          qty={quantities[p.id] ?? 0}
                          onSetQty={(next) => setQty(p.id, next)}
                        />
                      ))
                    ) : (
                      <p className="py-4 text-sm text-[var(--text-muted)]">No active products in this category.</p>
                    )}
                  </div>
                </details>
              ))}
            </section>
          )}

          {validationError && <ErrorBanner error={new Error(validationError)} />}

          {/* Secondary Option: No Sales Today */}
          <div className="pt-2 text-center">
            <button
              type="button"
              onClick={handleSkipSales}
              className="sf-btn-secondary w-full sm:w-auto"
            >
              No sales today.
            </button>
            <p className="mt-2 text-xs text-[var(--text-muted)]">
              Skips sales and lets you record any business expenses for {formatDisplayDate(txDate)}.
            </p>
          </div>
        </div>
      )}

      {/* ================================ STEP 2: PAYMENTS & EXPENSES ================================ */}
      {step === 2 && (
        <div className="space-y-6">
          <div>
            <h1 className="font-display text-3xl text-[var(--text-primary)]">
              {selectedItems.length > 0 ? 'Payments & Expenses' : 'Any expenses today?'}
            </h1>
            <p className="mt-1.5 text-[15px] text-[var(--text-secondary)]">
              {formatDisplayDate(txDate)}
              {selectedItems.length > 0
                ? ` · ${totalProductsCount} ${totalProductsCount === 1 ? 'product' : 'products'} (${formatNGN(totalSalesStr, { hideZeroDecimals: true })})`
                : ' · No sales recorded for this day'}
            </p>
          </div>

          {/* Payment Question (only when sales were selected) */}
          {selectedItems.length > 0 && (
            <section className="sf-card space-y-4 p-5">
              <div>
                <h2 className="text-lg font-bold text-[var(--text-primary)]">How were you paid?</h2>
                <p className="mt-1 text-sm text-[var(--text-secondary)]">
                  Total sales: <strong className="text-[var(--text-primary)] tabular-nums">{formatNGN(totalSalesStr, { hideZeroDecimals: true })}</strong>
                </p>
              </div>

              <div className="grid grid-cols-1 gap-2.5 min-[360px]:grid-cols-2">
                {(
                  [
                    ['cash', 'Cash', 'Paid in full'],
                    ['bank_transfer', 'Bank Transfer', 'Paid in full'],
                    ['pos', 'POS', 'Paid in full'],
                    ['unpaid', 'Unpaid / Credit', 'Customer pays later'],
                  ] as const
                ).map(([choice, label, sub]) => {
                  const active = paymentChoice === choice
                  return (
                    <button
                      key={choice}
                      type="button"
                      onClick={() => setPaymentChoice(choice)}
                      aria-pressed={active}
                      className={`min-h-[68px] rounded-2xl border p-3.5 text-left transition ${
                        active
                          ? 'border-[var(--accent-secondary)] bg-[var(--accent-soft)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      <span className="block text-[15px] font-bold text-[var(--text-primary)]">{label}</span>
                      <span className="mt-0.5 block text-xs text-[var(--text-secondary)]">{sub}</span>
                    </button>
                  )
                })}
              </div>

              <button
                type="button"
                onClick={() => setPaymentChoice('split')}
                aria-pressed={paymentChoice === 'split'}
                className={`w-full min-h-[52px] rounded-2xl border px-4 py-3 text-left transition ${
                  paymentChoice === 'split'
                    ? 'border-[var(--accent-secondary)] bg-[var(--accent-soft)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] hover:border-[var(--border-strong)]'
                }`}
              >
                <span className="block text-[15px] font-bold text-[var(--text-primary)]">
                  Split or Partial Payment
                </span>
                <span className="mt-0.5 block text-xs text-[var(--text-secondary)]">
                  Mix Cash, Bank Transfer, and POS — or record a partial deposit
                </span>
              </button>

              {paymentChoice === 'split' && (
                <div className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-app)]/50 p-4">
                  {splitPayments.map((row, idx) => (
                    <div
                      key={row.id}
                      className="space-y-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-[var(--text-muted)]">
                          Payment {idx + 1}
                        </span>
                        {splitPayments.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setSplitPayments((prev) => prev.filter((p) => p.id !== row.id))}
                            aria-label={`Remove payment ${idx + 1}`}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--status-error-soft)] hover:text-[#f39a91]"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                            Method
                          </label>
                          <select
                            value={row.payment_method}
                            onChange={(e) =>
                              setSplitPayments((prev) =>
                                prev.map((p) =>
                                  p.id === row.id ? { ...p, payment_method: e.target.value as PaymentMethod } : p,
                                ),
                              )
                            }
                            className="sf-input"
                          >
                            <option value="cash">Cash</option>
                            <option value="bank_transfer">Bank Transfer</option>
                            <option value="pos">POS</option>
                          </select>
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                            Amount (₦)
                          </label>
                          <input
                            type="text"
                            inputMode="decimal"
                            placeholder="0"
                            value={row.amount}
                            onChange={(e) =>
                              setSplitPayments((prev) =>
                                prev.map((p) => (p.id === row.id ? { ...p, amount: e.target.value } : p)),
                              )
                            }
                            className="sf-input tabular-nums"
                          />
                        </div>
                      </div>
                    </div>
                  ))}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        setSplitPayments((prev) => [
                          ...prev,
                          {
                            id: `p-${Date.now()}`,
                            payment_method: 'bank_transfer',
                            amount: outstandingKobo > 0 ? fromKobo(outstandingKobo) : '',
                            received_on: txDate,
                          },
                        ])
                      }
                      className="inline-flex min-h-[40px] items-center gap-1.5 text-sm font-semibold text-[var(--accent-secondary)] hover:underline"
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      Add another payment
                    </button>
                    <p
                      className={`text-sm font-semibold tabular-nums ${
                        paymentExceedsTotal ? 'text-[#f39a91]' : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      Received {formatNGN(fromKobo(receivedKobo), { hideZeroDecimals: true })} · Remaining{' '}
                      {formatNGN(fromKobo(outstandingKobo), { hideZeroDecimals: true })}
                    </p>
                  </div>
                </div>
              )}

              <div>
                <label htmlFor="sale-notes" className="mb-1.5 block text-sm font-semibold text-[var(--text-secondary)]">
                  Sale note (optional)
                </label>
                <input
                  id="sale-notes"
                  type="text"
                  maxLength={1000}
                  value={saleNotes}
                  onChange={(e) => setSaleNotes(e.target.value)}
                  placeholder="e.g. Walk-in & Instagram orders"
                  className="sf-input"
                />
              </div>
            </section>
          )}

          {/* Expenses Question */}
          <section className="sf-card space-y-4 p-5">
            <div>
              <h2 className="text-lg font-bold text-[var(--text-primary)]">
                Did you have any expenses today?
              </h2>
              <p className="mt-1 text-sm text-[var(--text-secondary)]">
                Packaging, Salary, Groceries, or Miscellaneous business costs.
              </p>
            </div>

            {!noSalesToday && (
              <div className="grid grid-cols-1 gap-2.5 min-[360px]:grid-cols-2">
                <button
                  type="button"
                  onClick={() => {
                    setHasExpenses(true)
                    if (expenses.length === 0) addExpenseRow()
                  }}
                  aria-pressed={hasExpenses === true}
                  className={`min-h-[48px] rounded-2xl border px-4 py-3 text-sm font-bold transition ${
                    hasExpenses === true
                      ? 'border-[var(--accent-secondary)] bg-[var(--accent-soft)] text-[var(--accent-secondary)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  Yes, add expenses
                </button>
                <button
                  type="button"
                  onClick={() => setHasExpenses(false)}
                  aria-pressed={hasExpenses === false}
                  className={`min-h-[48px] rounded-2xl border px-4 py-3 text-sm font-bold transition ${
                    hasExpenses === false
                      ? 'border-[var(--accent-secondary)] bg-[var(--accent-soft)] text-[var(--accent-secondary)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  No, skip
                </button>
              </div>
            )}

            {hasExpenses && (
              <div className="space-y-3.5">
                {expenses.map((row, idx) => (
                  <div
                    key={row.id}
                    className="space-y-3.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] p-4"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-bold text-[var(--text-primary)]">Expense {idx + 1}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setExpenses((prev) => {
                            const next = prev.filter((x) => x.id !== row.id)
                            if (next.length === 0 && !noSalesToday) setHasExpenses(false)
                            return next
                          })
                        }
                        aria-label={`Remove expense ${idx + 1}`}
                        className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-[var(--text-muted)] hover:bg-[var(--status-error-soft)] hover:text-[#f39a91]"
                      >
                        <Trash2 className="h-4.5 w-4.5" aria-hidden="true" />
                      </button>
                    </div>

                    {/* 4 Predefined Expense Categories as touch-friendly pills */}
                    <div>
                      <span className="mb-1.5 block text-xs font-semibold text-[var(--text-secondary)]">
                        Category
                      </span>
                      <div className="grid grid-cols-2 gap-2">
                        {expenseCategories.map((cat) => {
                          const selected = row.category_id === String(cat.id)
                          return (
                            <button
                              key={cat.id}
                              type="button"
                              onClick={() =>
                                setExpenses((prev) =>
                                  prev.map((x) => (x.id === row.id ? { ...x, category_id: String(cat.id) } : x)),
                                )
                              }
                              aria-pressed={selected}
                              className={`min-h-[44px] rounded-xl border px-3 text-sm font-semibold transition ${
                                selected
                                  ? 'border-[var(--accent-secondary)] bg-[var(--accent-soft)] text-[var(--accent-secondary)]'
                                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                              }`}
                            >
                              {cat.category_name}
                            </button>
                          )
                        })}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                          Amount (₦)
                        </label>
                        <input
                          type="text"
                          inputMode="decimal"
                          placeholder="e.g. 5000"
                          value={row.amount}
                          onChange={(e) =>
                            setExpenses((prev) =>
                              prev.map((x) => (x.id === row.id ? { ...x, amount: e.target.value } : x)),
                            )
                          }
                          className="sf-input tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                          Payment method (optional)
                        </label>
                        <select
                          value={row.payment_method}
                          onChange={(e) =>
                            setExpenses((prev) =>
                              prev.map((x) =>
                                x.id === row.id
                                  ? { ...x, payment_method: e.target.value as ExpensePaymentMethod | '' }
                                  : x,
                              ),
                            )
                          }
                          className="sf-input"
                        >
                          <option value="">Not specified</option>
                          <option value="cash">Cash</option>
                          <option value="bank_transfer">Bank Transfer</option>
                          <option value="pos">POS</option>
                          <option value="other">Other</option>
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                        Description (optional)
                      </label>
                      <input
                        type="text"
                        maxLength={500}
                        placeholder="e.g. Cake boxes, flour, butter"
                        value={row.description}
                        onChange={(e) =>
                          setExpenses((prev) =>
                            prev.map((x) => (x.id === row.id ? { ...x, description: e.target.value } : x)),
                          )
                        }
                        className="sf-input"
                      />
                    </div>
                  </div>
                ))}

                <button type="button" onClick={addExpenseRow} className="sf-btn-secondary w-full">
                  <Plus className="h-4.5 w-4.5" aria-hidden="true" />
                  Add another expense
                </button>
              </div>
            )}

            {noSalesToday && (
              <div className="border-t border-[var(--border-subtle)] pt-3 text-center">
                <button
                  type="button"
                  onClick={() => setNoActivityModal(true)}
                  className="min-h-[40px] text-sm font-semibold text-[var(--accent-secondary)] hover:underline"
                >
                  No expenses either? Confirm no activity for {formatDisplayDate(txDate)}
                </button>
              </div>
            )}
          </section>

          {validationError && <ErrorBanner error={new Error(validationError)} />}
        </div>
      )}

      {/* ================================ STEP 3: REVIEW & SAVE ================================ */}
      {step === 3 && (
        <div className="space-y-5">
          <div>
            <h1 className="font-display text-3xl text-[var(--text-primary)]">Review &amp; Save</h1>
            <p className="mt-1.5 text-[15px] text-[var(--text-secondary)]">
              Check your entries for {formatDisplayDate(txDate)} before saving.
            </p>
          </div>

          {priceMismatchNotice && (
            <div
              role="alert"
              className="rounded-2xl border border-[var(--status-warning-border)] bg-[var(--status-warning-soft)] px-4 py-3.5 text-sm text-[#f8d7a4]"
            >
              {priceMismatchNotice}
            </div>
          )}

          {/* Products Sold Summary */}
          <section className="sf-card p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-[var(--text-primary)]">Products Sold</h2>
              <button
                type="button"
                onClick={() => setStep(1)}
                className="text-sm font-semibold text-[var(--accent-secondary)] hover:underline"
              >
                Edit
              </button>
            </div>
            {selectedItems.length > 0 ? (
              <div className="mt-3 divide-y divide-[var(--border-subtle)]/70">
                {selectedItems.map((item) => (
                  <div key={item.product.id} className="flex items-baseline justify-between gap-3 py-2.5 text-sm">
                    <div className="min-w-0">
                      <p className="font-semibold text-[var(--text-primary)]">{item.product.product_name}</p>
                      <p className="text-xs text-[var(--text-muted)] tabular-nums">
                        {item.quantity} × {formatNGN(item.product.selling_price, { hideZeroDecimals: true })}
                      </p>
                    </div>
                    <p className="shrink-0 font-bold text-[var(--text-primary)] tabular-nums">
                      {formatNGN(item.subtotal, { hideZeroDecimals: true })}
                    </p>
                  </div>
                ))}
                <div className="flex items-center justify-between pt-3 text-base font-bold text-[var(--text-primary)]">
                  <span>Total Sales ({totalUnits} units)</span>
                  <span className="tabular-nums">{formatNGN(totalSalesStr, { hideZeroDecimals: true })}</span>
                </div>
              </div>
            ) : (
              <p className="mt-2 text-sm text-[var(--text-muted)]">No sales recorded for this day.</p>
            )}
          </section>

          {/* Payments Summary */}
          {selectedItems.length > 0 && (
            <section className="sf-card space-y-2.5 p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-[var(--text-primary)]">Payments</h2>
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="text-sm font-semibold text-[var(--accent-secondary)] hover:underline"
                >
                  Edit
                </button>
              </div>
              <div className="space-y-1.5 text-sm">
                {paymentChoice === 'unpaid' ? (
                  <p className="text-[var(--text-secondary)]">Marked as Unpaid / Credit</p>
                ) : paymentChoice === 'split' ? (
                  splitPayments
                    .filter((p) => p.amount.trim() !== '')
                    .map((p) => (
                      <div key={p.id} className="flex justify-between text-[var(--text-secondary)]">
                        <span>{PAYMENT_METHOD_LABELS[p.payment_method]}</span>
                        <span className="font-semibold text-[var(--text-primary)] tabular-nums">
                          {formatNGN(p.amount, { hideZeroDecimals: true })}
                        </span>
                      </div>
                    ))
                ) : (
                  <div className="flex justify-between text-[var(--text-secondary)]">
                    <span>{PAYMENT_METHOD_LABELS[paymentChoice]}</span>
                    <span className="font-semibold text-[var(--text-primary)] tabular-nums">
                      {formatNGN(totalSalesStr, { hideZeroDecimals: true })}
                    </span>
                  </div>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3 border-t border-[var(--border-subtle)] pt-3 text-sm">
                <div>
                  <span className="block text-xs text-[var(--text-muted)]">Amount Received</span>
                  <span className="font-bold text-[#7bd3ac] tabular-nums">
                    {formatNGN(fromKobo(receivedKobo), { hideZeroDecimals: true })}
                  </span>
                </div>
                <div className="text-right">
                  <span className="block text-xs text-[var(--text-muted)]">Outstanding Sales</span>
                  <span className="font-bold text-[#f0be74] tabular-nums">
                    {formatNGN(fromKobo(outstandingKobo), { hideZeroDecimals: true })}
                  </span>
                </div>
              </div>
              {saleNotes.trim() && (
                <p className="text-xs text-[var(--text-muted)]">Note: {saleNotes.trim()}</p>
              )}
            </section>
          )}

          {/* Expenses Summary */}
          <section className="sf-card p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-[var(--text-primary)]">Expenses</h2>
              <button
                type="button"
                onClick={() => setStep(2)}
                className="text-sm font-semibold text-[var(--accent-secondary)] hover:underline"
              >
                Edit
              </button>
            </div>
            {activeExpenses.length > 0 ? (
              <div className="mt-3 divide-y divide-[var(--border-subtle)]/70">
                {activeExpenses.map((e) => (
                  <div key={e.id} className="flex items-baseline justify-between gap-3 py-2.5 text-sm">
                    <div className="min-w-0">
                      <p className="font-semibold text-[var(--text-primary)]">{expenseCatName(e.category_id)}</p>
                      {(e.description.trim() || e.payment_method) && (
                        <p className="text-xs text-[var(--text-muted)]">
                          {[e.description.trim(), e.payment_method ? PAYMENT_METHOD_LABELS[e.payment_method] : '']
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      )}
                    </div>
                    <p className="shrink-0 font-bold text-[#f39a91] tabular-nums">
                      {formatNGN(e.amount, { hideZeroDecimals: true })}
                    </p>
                  </div>
                ))}
                <div className="flex items-center justify-between pt-3 text-base font-bold text-[#f39a91]">
                  <span>Total Expenses</span>
                  <span className="tabular-nums">{formatNGN(fromKobo(totalExpensesKobo), { hideZeroDecimals: true })}</span>
                </div>
              </div>
            ) : (
              <p className="mt-2 text-sm text-[var(--text-muted)]">No expenses added.</p>
            )}
          </section>

          {/* Net Day Summary */}
          <section className="rounded-2xl border border-[var(--accent-border)] bg-[var(--bg-surface)] p-5">
            <div className="flex items-baseline justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-[var(--text-secondary)]">
                  Sales Less Recorded Expenses
                </p>
                <p className="text-xs text-[var(--text-muted)]">
                  Not net profit (ingredient/COGS costs not tracked)
                </p>
              </div>
              <p
                className={`text-2xl font-bold tabular-nums ${
                  salesLessExpensesKobo < 0 ? 'text-[#f39a91]' : 'text-[var(--text-primary)]'
                }`}
              >
                {formatNGN(fromKobo(salesLessExpensesKobo), { hideZeroDecimals: true })}
              </p>
            </div>
          </section>

          {submitMut.error && !(submitMut.error instanceof ApiError && submitMut.error.code === 'total_mismatch') && (
            <ErrorBanner error={submitMut.error} />
          )}
        </div>
      )}

      {/* ================= DEDICATED FIXED BOTTOM ACTION FOOTER (NO OVERLAP!) ================= */}
      <div className="no-print sf-bottom-bar fixed inset-x-0 bottom-0 z-30 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 pt-3.5 backdrop-blur-md lg:left-60">
        <div className="mx-auto max-w-2xl">
          {step === 1 && (
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                {totalProductsCount > 0 ? (
                  <>
                    <p className="text-xs font-semibold text-[var(--text-secondary)]">
                      {totalProductsCount} {totalProductsCount === 1 ? 'product' : 'products'} · {totalUnits}{' '}
                      {totalUnits === 1 ? 'unit' : 'units'}
                    </p>
                    <p className="text-xl font-bold text-[var(--text-primary)] tabular-nums">
                      {formatNGN(totalSalesStr, { hideZeroDecimals: true })}
                    </p>
                  </>
                ) : (
                  <p className="text-sm text-[var(--text-muted)]">Tap a category to add products</p>
                )}
              </div>
              <button
                type="button"
                disabled={totalProductsCount === 0}
                onClick={goToStep2}
                className="sf-btn-primary shrink-0 px-5"
              >
                Continue
                <ArrowRight className="h-4.5 w-4.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {step === 2 && (
            <div className="flex items-center gap-2.5">
              <button type="button" onClick={() => setStep(1)} className="sf-btn-secondary shrink-0">
                Back
              </button>
              <button
                type="button"
                disabled={paymentExceedsTotal}
                onClick={validateAndGoToReview}
                className="sf-btn-primary flex-1"
              >
                Continue to Review
                <ArrowRight className="h-4.5 w-4.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {step === 3 && (
            <div className="flex items-center gap-2.5">
              <button type="button" onClick={() => setStep(1)} className="sf-btn-secondary shrink-0">
                Edit Entries
              </button>
              <button
                type="button"
                disabled={submitMut.isPending}
                onClick={handleSave}
                className="sf-btn-primary flex-1"
              >
                <Check className="h-5 w-5" aria-hidden="true" />
                {submitMut.isPending ? 'Saving…' : "Save Today's Activity"}
              </button>
            </div>
          )}
        </div>
      </div>

      <ConfirmModal
        open={noActivityModal}
        onClose={() => setNoActivityModal(false)}
        onConfirm={async () => {
          await confirmNoActivityMut.mutateAsync()
        }}
        title="Confirm No Activity?"
        message={
          <>
            Confirm there were no sales or expenses on{' '}
            <strong className="text-[var(--text-primary)]">{formatDisplayDate(txDate)}</strong>.
          </>
        }
        confirmLabel="Confirm No Activity"
        tone="brand"
        loading={confirmNoActivityMut.isPending}
      />
    </div>
  )
}
