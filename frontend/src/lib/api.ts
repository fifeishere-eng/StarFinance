import type {
  ApiErrorBody,
  AuditLog,
  Business,
  DailyActivity,
  DailySubmitPayload,
  DailySubmitResult,
  Expense,
  ExpenseCategory,
  ExpensePaymentMethod,
  ExpensesByCategoryResponse,
  OverviewResponse,
  Page,
  Payment,
  PaymentMethod,
  PaymentStatus,
  PeriodKey,
  PriceHistoryEntry,
  Product,
  ProductCategory,
  RecordStatus,
  RevenueByCategoryResponse,
  RevenueByProductResponse,
  Sale,
  SalesTrendResponse,
  SummaryResponse,
  User,
} from '../types/api'

const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api'
const CSRF_HEADER_NAME = 'X-Requested-With'
const CSRF_HEADER_VALUE = 'StarFinance'

export class ApiError extends Error {
  status: number
  code: string
  details: ApiErrorBody['error']['details']

  constructor(status: number, code: string, message: string, details?: ApiErrorBody['error']['details']) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details ?? null
  }
}

let unauthorizedHandler: (() => void) | null = null

export function setUnauthorizedHandler(fn: (() => void) | null) {
  unauthorizedHandler = fn
}

function buildQuery(params?: Record<string, string | number | boolean | null | undefined>): string {
  if (!params) return ''
  const sp = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') {
      sp.set(k, String(v))
    }
  }
  const qs = sp.toString()
  return qs ? `?${qs}` : ''
}

export async function request<T>(
  path: string,
  options: {
    method?: string
    body?: unknown
    params?: Record<string, string | number | boolean | null | undefined>
    suppressUnauthorizedCallback?: boolean
  } = {},
): Promise<T> {
  const { method = 'GET', body, params, suppressUnauthorizedCallback = false } = options
  const headers: Record<string, string> = {
    [CSRF_HEADER_NAME]: CSRF_HEADER_VALUE,
  }
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }

  const res = await fetch(`${API_BASE}${path}${buildQuery(params)}`, {
    method,
    headers,
    credentials: 'include',
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })

  if (res.status === 204) {
    return undefined as T
  }

  const isJson = res.headers.get('content-type')?.includes('application/json')
  const payload = isJson ? await res.json().catch(() => null) : null

  if (!res.ok) {
    if (res.status === 401 && !suppressUnauthorizedCallback && unauthorizedHandler) {
      unauthorizedHandler()
    }
    const err = (payload as ApiErrorBody | null)?.error
    throw new ApiError(
      res.status,
      err?.code ?? 'request_failed',
      err?.message ?? `Request failed (${res.status}).`,
      err?.details ?? null,
    )
  }

  return payload as T
}

export const api = {
  // Auth & business
  login: (email: string, password: string) =>
    request<User>('/auth/login', {
      method: 'POST',
      body: { email, password },
      suppressUnauthorizedCallback: true,
    }),
  logout: () => request<{ ok: boolean }>('/auth/logout', { method: 'POST' }),
  me: () => request<User>('/auth/me', { suppressUnauthorizedCallback: true }),
  updateProfile: (data: { name?: string; daily_reminder_enabled?: boolean }) =>
    request<User>('/auth/me', { method: 'PATCH', body: data }),
  changePassword: (current_password: string, new_password: string) =>
    request<{ ok: boolean }>('/auth/change-password', {
      method: 'POST',
      body: { current_password, new_password },
    }),
  getBusiness: () => request<Business>('/business'),
  updateBusiness: (data: {
    name?: string
    logo_url?: string | null
    address?: string | null
    opening_date?: string | null
  }) => request<Business>('/business', { method: 'PATCH', body: data }),

  // Categories
  listCategories: (includeArchived = false) =>
    request<ProductCategory[]>('/product-categories', {
      params: { include_archived: includeArchived },
    }),
  createCategory: (data: { category_name: string; description?: string | null }) =>
    request<ProductCategory>('/product-categories', { method: 'POST', body: data }),
  updateCategory: (id: number, data: { category_name?: string; description?: string | null }) =>
    request<ProductCategory>(`/product-categories/${id}`, { method: 'PATCH', body: data }),
  archiveCategory: (id: number, moveProductsTo?: number | null) =>
    request<ProductCategory>(`/product-categories/${id}/archive`, {
      method: 'POST',
      body: moveProductsTo ? { move_products_to: moveProductsTo } : {},
    }),
  restoreCategory: (id: number) =>
    request<ProductCategory>(`/product-categories/${id}/restore`, { method: 'POST' }),
  deleteCategory: (id: number) =>
    request<void>(`/product-categories/${id}`, { method: 'DELETE' }),
  listExpenseCategories: () => request<ExpenseCategory[]>('/expense-categories'),

  // Products
  listProducts: (params?: {
    category_id?: number | null
    status?: 'active' | 'archived' | 'all'
    q?: string
    sellable_only?: boolean
  }) => request<Product[]>('/products', { params }),
  createProduct: (data: {
    product_name: string
    category_id: number
    selling_price: string
    description?: string | null
    unit_label?: string | null
    image_url?: string | null
  }) => request<Product>('/products', { method: 'POST', body: data }),
  updateProduct: (
    id: number,
    data: {
      product_name?: string
      category_id?: number
      selling_price?: string
      description?: string | null
      unit_label?: string | null
      image_url?: string | null
      is_active?: boolean
    },
  ) => request<Product>(`/products/${id}`, { method: 'PATCH', body: data }),
  confirmProductPrice: (id: number, sellingPrice?: string | null) =>
    request<Product>(`/products/${id}/confirm-price`, {
      method: 'POST',
      body: sellingPrice ? { selling_price: sellingPrice } : {},
    }),
  archiveProduct: (id: number) =>
    request<Product>(`/products/${id}/archive`, { method: 'POST' }),
  restoreProduct: (id: number) =>
    request<Product>(`/products/${id}/restore`, { method: 'POST' }),
  deleteProduct: (id: number) =>
    request<void>(`/products/${id}`, { method: 'DELETE' }),
  productPriceHistory: (id: number) =>
    request<PriceHistoryEntry[]>(`/products/${id}/price-history`),

  // Sales & payments
  listSales: (params?: {
    start?: string
    end?: string
    status?: RecordStatus | ''
    product_id?: number | null
    category_id?: number | null
    payment_method?: PaymentMethod | ''
    payment_status?: PaymentStatus | ''
    page?: number
    page_size?: number
  }) => request<Page<Sale>>('/sales', { params }),
  getSale: (id: number) => request<Sale>(`/sales/${id}`),
  createSale: (data: {
    transaction_date?: string | null
    items: { product_id: number; quantity: number }[]
    payments?: { payment_method: PaymentMethod; amount: string; received_on?: string | null }[]
    payment_recorded?: boolean | null
    expected_total?: string | null
    notes?: string | null
    idempotency_key?: string | null
  }) => request<Sale>('/sales', { method: 'POST', body: data }),
  updateSale: (
    id: number,
    data: {
      transaction_date?: string
      items?: { id?: number; product_id?: number; quantity: number }[]
      notes?: string | null
      reason?: string | null
    },
  ) => request<Sale>(`/sales/${id}`, { method: 'PATCH', body: data }),
  voidSale: (id: number, reason?: string | null) =>
    request<Sale>(`/sales/${id}/void`, { method: 'POST', body: { reason: reason || null } }),
  listSalePayments: (saleId: number) => request<Payment[]>(`/sales/${saleId}/payments`),
  addSalePayment: (
    saleId: number,
    data: { payment_method: PaymentMethod; amount: string; received_on?: string | null },
  ) => request<Sale>(`/sales/${saleId}/payments`, { method: 'POST', body: data }),
  voidSalePayment: (saleId: number, paymentId: number, reason?: string | null) =>
    request<Sale>(`/sales/${saleId}/payments/${paymentId}/void`, {
      method: 'POST',
      body: { reason: reason || null },
    }),

  // Expenses
  listExpenses: (params?: {
    start?: string
    end?: string
    status?: RecordStatus | ''
    category_id?: number | null
    payment_method?: ExpensePaymentMethod | ''
    page?: number
    page_size?: number
  }) => request<Page<Expense>>('/expenses', { params }),
  createExpense: (data: {
    category_id: number
    amount: string
    description?: string | null
    payment_method?: ExpensePaymentMethod | null
    transaction_date?: string | null
    idempotency_key?: string | null
  }) => request<Expense>('/expenses', { method: 'POST', body: data }),
  updateExpense: (
    id: number,
    data: {
      category_id?: number
      amount?: string
      description?: string | null
      payment_method?: ExpensePaymentMethod | null
      transaction_date?: string
      reason?: string | null
    },
  ) => request<Expense>(`/expenses/${id}`, { method: 'PATCH', body: data }),
  voidExpense: (id: number, reason?: string | null) =>
    request<Expense>(`/expenses/${id}/void`, { method: 'POST', body: { reason: reason || null } }),

  // Daily activity
  getDailyActivity: (date?: string) =>
    request<DailyActivity>('/daily-activity', { params: { date } }),
  submitDaily: (data: DailySubmitPayload) =>
    request<DailySubmitResult>('/daily-activity/submit', { method: 'POST', body: data }),
  confirmNoActivity: (transaction_date?: string | null) =>
    request<DailyActivity>('/daily-activity/confirm-no-activity', {
      method: 'POST',
      body: { transaction_date: transaction_date ?? null },
    }),

  // Audit logs
  listAuditLogs: (params?: { entity_type?: string; entity_id?: number; limit?: number }) =>
    request<AuditLog[]>('/audit-logs', { params }),

  // Analytics
  overview: (params: { period: PeriodKey; start?: string; end?: string }) =>
    request<OverviewResponse>('/analytics/overview', { params }),
  salesTrend: (params: { period: PeriodKey; start?: string; end?: string; granularity?: 'day' | 'week' }) =>
    request<SalesTrendResponse>('/analytics/sales-trend', { params }),
  revenueByCategory: (params: { period: PeriodKey; start?: string; end?: string }) =>
    request<RevenueByCategoryResponse>('/analytics/revenue-by-category', { params }),
  revenueByProduct: (params: {
    period: PeriodKey
    start?: string
    end?: string
    category_id?: number | null
    sort?: 'revenue_desc' | 'revenue_asc' | 'units_desc' | 'units_asc'
  }) => request<RevenueByProductResponse>('/analytics/revenue-by-product', { params }),
  expensesByCategory: (params: { period: PeriodKey; start?: string; end?: string }) =>
    request<ExpensesByCategoryResponse>('/analytics/expenses-by-category', { params }),
  weeklySummary: (week_of?: string) =>
    request<SummaryResponse>('/analytics/weekly-summary', { params: { week_of } }),
  monthlySummary: (month?: string) =>
    request<SummaryResponse>('/analytics/monthly-summary', { params: { month } }),
}
