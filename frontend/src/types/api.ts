/** API types matching backend/app/schemas.py and backend/app/schemas_analytics.py. */

export type PaymentMethod = 'cash' | 'bank_transfer' | 'pos'
export type ExpensePaymentMethod = 'cash' | 'bank_transfer' | 'pos' | 'other'
export type RecordStatus = 'active' | 'voided'
export type PaymentStatus = 'paid' | 'partial' | 'unpaid' | 'unrecorded'
export type DailyStatusValue = 'pending' | 'submitted' | 'no_activity'
export type PeriodKey = 'today' | 'this_week' | 'this_month' | 'last_month' | 'custom'

export interface Page<T> {
  items: T[]
  total: number
  page: number
  page_size: number
}

export interface ApiErrorDetail {
  field?: string
  message?: string
  [key: string]: unknown
}

export interface ApiErrorBody {
  error: {
    code: string
    message: string
    details?: ApiErrorDetail[] | Record<string, unknown> | null
  }
}

export interface Business {
  id: number
  name: string
  logo_url: string | null
  address: string | null
  currency: string
  timezone: string
  opening_date: string | null
}

export interface User {
  id: number
  name: string
  email: string
  role: string
  daily_reminder_enabled: boolean
  business: Business
}

export interface ProductCategory {
  id: number
  category_name: string
  description: string | null
  sort_order: number
  is_active: boolean
  archived_at: string | null
  product_count: number
  active_product_count: number
}

export interface ExpenseCategory {
  id: number
  category_name: string
  is_active: boolean
}

export interface Product {
  id: number
  category_id: number
  category_name: string
  category_is_active: boolean
  product_code: string | null
  product_name: string
  description: string | null
  selling_price: string
  unit_label: string | null
  image_url: string | null
  is_active: boolean
  is_placeholder_price: boolean
  archived_at: string | null
  has_sales: boolean
  sellable: boolean
  created_at: string
  updated_at: string
}

export interface PriceHistoryEntry {
  id: number
  previous_price: string | null
  new_price: string
  change_type: 'initial' | 'change' | 'confirmed' | string
  changed_by: number | null
  changed_by_name: string | null
  effective_at: string
}

export interface SaleItem {
  id: number
  product_id: number
  category_id: number
  product_name_snapshot: string
  category_name_snapshot: string
  quantity: number
  unit_price_snapshot: string
  subtotal: string
}

export interface Payment {
  id: number
  sales_entry_id: number
  payment_method: PaymentMethod
  amount: string
  received_at: string
  received_on: string
  status: RecordStatus
}

export interface Sale {
  id: number
  transaction_date: string
  total_amount: string
  amount_received: string
  outstanding_amount: string
  payment_status: PaymentStatus
  payment_methods: PaymentMethod[]
  status: RecordStatus
  notes: string | null
  item_count: number
  unit_count: number
  items: SaleItem[]
  payments: Payment[]
  created_at: string
  created_by_name: string | null
  voided_at: string | null
  void_reason: string | null
}

export interface Expense {
  id: number
  category_id: number
  category_name_snapshot: string
  amount: string
  description: string | null
  payment_method: ExpensePaymentMethod | null
  transaction_date: string
  status: RecordStatus
  created_at: string
  created_by_name: string | null
  voided_at: string | null
  void_reason: string | null
}

export interface DailyActivity {
  transaction_date: string
  status: DailyStatusValue
  sales_count: number
  expense_count: number
  confirmed_at: string | null
}

export interface DailySubmitPayload {
  transaction_date?: string | null
  idempotency_key: string
  sales: {
    items: { product_id: number; quantity: number }[]
    payments: { payment_method: PaymentMethod; amount: string; received_on?: string | null }[]
    payment_recorded?: boolean | null
    expected_total?: string | null
    notes?: string | null
  } | null
  expenses: {
    category_id: number
    amount: string
    description?: string | null
    payment_method?: ExpensePaymentMethod | null
  }[]
}

export interface DailySubmitResult {
  transaction_date: string
  duplicate: boolean
  sales_entry: Sale | null
  expenses: Expense[]
  total_sales: string
  total_expenses: string
  amount_received: string
  outstanding_sales: string
  sales_less_expenses: string
}

export interface AuditLog {
  id: number
  entity_type: string
  entity_id: number
  entity_label?: string | null
  action: string
  previous_value: Record<string, unknown> | null
  new_value: Record<string, unknown> | null
  reason: string | null
  user_name: string | null
  created_at: string
}

export interface PeriodRange {
  key: string
  start: string
  end: string
  previous_start: string
  previous_end: string
}

export interface AnalyticsTotals {
  total_sales: string
  total_expenses: string
  amount_received: string
  outstanding_sales: string
  sales_less_expenses: string
  recorded_cash_movement: string
  sales_count: number
  expense_count: number
}

export interface AnalyticsChanges {
  total_sales: string | null
  total_expenses: string | null
  amount_received: string | null
  outstanding_sales: string | null
  sales_less_expenses: string | null
}

export interface OverviewResponse {
  period: PeriodRange
  current: AnalyticsTotals
  previous: AnalyticsTotals
  changes: AnalyticsChanges
  has_data: boolean
  has_any_data: boolean
}

export interface TrendPoint {
  date: string
  label: string
  sales: string
  expenses: string
}

export interface SalesTrendResponse {
  granularity: string
  points: TrendPoint[]
}

export interface CategoryRevenueRow {
  category_id: number
  category_name: string
  revenue: string
  units: number
  percentage: string
  previous_revenue: string
  change_pct: string | null
}

export interface RevenueByCategoryResponse {
  period: PeriodRange
  total_revenue: string
  total_units: number
  rows: CategoryRevenueRow[]
}

export interface ProductRevenueRow {
  product_id: number
  product_name: string
  category_id: number
  category_name: string
  units: number
  revenue: string
  pct_of_total: string
  pct_of_category: string
}

export interface RevenueByProductResponse {
  period: PeriodRange
  category_id: number | null
  category_name: string | null
  total_revenue: string
  category_revenue: string
  rows: ProductRevenueRow[]
}

export interface ExpenseCategoryRow {
  category_id: number
  category_name: string
  amount: string
  count: number
  percentage: string
  previous_amount: string
  change_pct: string | null
}

export interface ExpensesByCategoryResponse {
  period: PeriodRange
  total_expenses: string
  rows: ExpenseCategoryRow[]
}

export interface DayValue {
  date: string
  amount: string
}

export interface SummaryResponse {
  period: PeriodRange
  current: AnalyticsTotals
  previous: AnalyticsTotals
  changes: AnalyticsChanges
  best_sales_day: DayValue | null
  highest_expense_day: DayValue | null
  top_category: CategoryRevenueRow | null
  top_product: ProductRevenueRow | null
  category_revenue: CategoryRevenueRow[]
  products: ProductRevenueRow[]
  expense_breakdown: ExpenseCategoryRow[]
  trend: TrendPoint[]
  has_data: boolean
}
