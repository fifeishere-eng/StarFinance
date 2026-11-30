import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AuthProvider } from '../context/AuthContext'
import { ToastProvider } from '../components/ToastProvider'
import { LoginPage } from '../pages/LoginPage'
import { DashboardPage } from '../pages/DashboardPage'
import { DailyActivityPage } from '../pages/DailyActivityPage'
import { api } from '../lib/api'
import type { Product, ProductCategory, User } from '../types/api'

const MOCK_USER: User = {
  id: 1,
  name: 'Star Treats Owner',
  email: 'owner@startreats.ng',
  role: 'owner',
  daily_reminder_enabled: false,
  business: {
    id: 1,
    name: 'Star Treats',
    logo_url: null,
    address: 'Lagos',
    currency: 'NGN',
    timezone: 'Africa/Lagos',
    opening_date: null,
  },
}

const FIVE_CATEGORIES: ProductCategory[] = [
  { id: 1, category_name: 'Banana Bread', description: null, sort_order: 1, is_active: true, archived_at: null, product_count: 1, active_product_count: 1 },
  { id: 2, category_name: 'Cookies', description: null, sort_order: 2, is_active: true, archived_at: null, product_count: 1, active_product_count: 1 },
  { id: 3, category_name: 'Cupcakes', description: null, sort_order: 3, is_active: true, archived_at: null, product_count: 1, active_product_count: 1 },
  { id: 4, category_name: 'Rice Krispie Treats', description: null, sort_order: 4, is_active: true, archived_at: null, product_count: 1, active_product_count: 1 },
  { id: 5, category_name: 'Milkshakes', description: null, sort_order: 5, is_active: true, archived_at: null, product_count: 1, active_product_count: 1 },
]

const SAMPLE_PRODUCTS: Product[] = [
  {
    id: 10, category_id: 1, category_name: 'Banana Bread', category_is_active: true,
    product_code: 'BB-002', product_name: 'Oreo Banana Bread', description: null,
    selling_price: '3000.00', unit_label: 'loaf', image_url: null, is_active: true,
    is_placeholder_price: false, archived_at: null, has_sales: false, sellable: true,
    created_at: '2026-11-29T10:00:00Z', updated_at: '2026-11-29T10:00:00Z',
  },
  {
    id: 11, category_id: 2, category_name: 'Cookies', category_is_active: true,
    product_code: 'CK-003', product_name: 'Red Velvet Cookies', description: null,
    selling_price: '1800.00', unit_label: null, image_url: null, is_active: true,
    is_placeholder_price: false, archived_at: null, has_sales: false, sellable: true,
    created_at: '2026-11-29T10:00:00Z', updated_at: '2026-11-29T10:00:00Z',
  },
]

function renderWithProviders(ui: React.ReactNode, initialEntry = '/') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <AuthProvider>
        <ToastProvider>
          <MemoryRouter initialEntries={[initialEntry]}>{ui}</MemoryRouter>
        </ToastProvider>
      </AuthProvider>
    </QueryClientProvider>,
  )
}

describe('Star Finance V2 core UI flows', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('renders accessible sign-in form with autocomplete attributes and toggles password visibility', async () => {
    vi.spyOn(api, 'me').mockRejectedValue(new Error('Unauthorized'))
    const loginSpy = vi.spyOn(api, 'login').mockResolvedValue(MOCK_USER)
    const user = userEvent.setup()

    renderWithProviders(
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/" element={<div>Dashboard Home</div>} />
      </Routes>,
      '/login',
    )

    const emailInput = await screen.findByLabelText(/email address/i)
    const pwInput = screen.getByLabelText(/^password$/i)

    expect(emailInput).toHaveAttribute('autocomplete', 'username')
    expect(pwInput).toHaveAttribute('autocomplete', 'current-password')
    expect(pwInput).toHaveAttribute('type', 'password')

    await user.click(screen.getByRole('button', { name: /show password/i }))
    expect(pwInput).toHaveAttribute('type', 'text')

    await user.type(emailInput, 'owner@startreats.ng')
    await user.type(pwInput, 'super-secret-pass')
    await user.click(screen.getByRole('button', { name: /sign in/i }))

    await waitFor(() => expect(loginSpy).toHaveBeenCalledWith('owner@startreats.ng', 'super-secret-pass'))
    expect(await screen.findByText('Dashboard Home')).toBeInTheDocument()
  })

  it('shows welcoming Home greeting, primary CTA, and hides setup notice once prices are confirmed', async () => {
    vi.spyOn(api, 'me').mockResolvedValue(MOCK_USER)
    vi.spyOn(api, 'listProducts').mockResolvedValue(SAMPLE_PRODUCTS)
    vi.spyOn(api, 'getDailyActivity').mockResolvedValue({
      transaction_date: '2026-11-30',
      status: 'pending',
      sales_count: 0,
      expense_count: 0,
      confirmed_at: null,
    })
    vi.spyOn(api, 'overview').mockResolvedValue({
      period: { key: 'today', start: '2026-11-30', end: '2026-11-30', previous_start: '2026-11-29', previous_end: '2026-11-29' },
      current: {
        total_sales: '0.00', total_expenses: '0.00', amount_received: '0.00',
        outstanding_sales: '0.00', sales_less_expenses: '0.00', recorded_cash_movement: '0.00',
        sales_count: 0, expense_count: 0,
      },
      previous: {
        total_sales: '0.00', total_expenses: '0.00', amount_received: '0.00',
        outstanding_sales: '0.00', sales_less_expenses: '0.00', recorded_cash_movement: '0.00',
        sales_count: 0, expense_count: 0,
      },
      changes: { total_sales: null, total_expenses: null, amount_received: null, outstanding_sales: null, sales_less_expenses: null },
      has_data: false,
      has_any_data: false,
    })

    renderWithProviders(<DashboardPage />)

    expect(await screen.findByRole('heading', { name: /good morning!/i })).toBeInTheDocument()
    expect(screen.getByText(/would you like to record today's transactions\?/i)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /record today's activity/i })).toHaveAttribute('href', '/daily')
    expect(screen.getByText(/today's activity hasn't been recorded yet/i)).toBeInTheDocument()
    expect(screen.queryByText(/your product prices need confirmation/i)).not.toBeInTheDocument()
  })

  it('supports 3-step conversational recording across 5 collapsible categories while preserving selections', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    vi.spyOn(api, 'me').mockResolvedValue(MOCK_USER)
    vi.spyOn(api, 'listProducts').mockResolvedValue(SAMPLE_PRODUCTS)
    vi.spyOn(api, 'listCategories').mockResolvedValue(FIVE_CATEGORIES)
    vi.spyOn(api, 'listExpenseCategories').mockResolvedValue([
      { id: 1, category_name: 'Packaging', is_active: true },
      { id: 2, category_name: 'Salary', is_active: true },
      { id: 3, category_name: 'Groceries', is_active: true },
      { id: 4, category_name: 'Miscellaneous', is_active: true },
    ])

    const submitSpy = vi.spyOn(api, 'submitDaily').mockResolvedValue({
      transaction_date: '2026-11-30',
      duplicate: false,
      sales_entry: null,
      expenses: [],
      total_sales: '7800.00',
      total_expenses: '2000.00',
      amount_received: '7800.00',
      outstanding_sales: '0.00',
      sales_less_expenses: '5800.00',
    })

    const user = userEvent.setup()
    renderWithProviders(<DailyActivityPage />)

    expect(await screen.findByRole('heading', { name: /what did you sell today\?/i })).toBeInTheDocument()

    // All 5 Star Treats categories are present and collapsed by default
    for (const cat of FIVE_CATEGORIES) {
      expect(screen.getByText(cat.category_name)).toBeInTheDocument()
    }
    const detailsEls = document.querySelectorAll('details.sf-accordion')
    expect(detailsEls).toHaveLength(5)
    detailsEls.forEach((d) => expect(d).not.toHaveAttribute('open'))

    // Expand Banana Bread, add Oreo Banana Bread and increment to 2
    await user.click(screen.getByText('Banana Bread'))
    await user.click(screen.getByRole('button', { name: /add oreo banana bread/i }))
    await user.click(screen.getByRole('button', { name: /increase oreo banana bread quantity/i }))

    // Collapse Banana Bread and expand Cookies, add Red Velvet Cookies (1)
    await user.click(screen.getByText('Banana Bread'))
    await user.click(screen.getByText('Cookies'))
    await user.click(screen.getByRole('button', { name: /add red velvet cookies/i }))

    // Both selections preserved: 2 products · 3 units · ₦7,800
    expect(screen.getByText(/2 products · 3 units/i)).toBeInTheDocument()
    expect(screen.getByText('₦7,800')).toBeInTheDocument()

    // Step 2: Payments & Expenses
    await user.click(screen.getByRole('button', { name: /^continue$/i }))
    expect(await screen.findByRole('heading', { name: /how were you paid\?/i })).toBeInTheDocument()

    // Choose Bank Transfer & add a Packaging expense of 2000
    await user.click(screen.getByRole('button', { name: /^bank transfer/i }))
    await user.click(screen.getByRole('button', { name: /yes, add expenses/i }))
    const expAmtInput = screen.getByPlaceholderText(/e\.g\. 5000/i)
    await user.type(expAmtInput, '2000')

    // Step 3: Review & Save
    await user.click(screen.getByRole('button', { name: /continue to review/i }))
    expect(await screen.findByRole('heading', { name: /review & save/i })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /save today's activity/i }))

    await waitFor(() => expect(submitSpy).toHaveBeenCalledTimes(1))
    const payload = submitSpy.mock.calls[0][0]
    expect(payload.sales?.items).toEqual([
      { product_id: 10, quantity: 2 },
      { product_id: 11, quantity: 1 },
    ])
    expect(payload.sales?.expected_total).toBe('7800.00')
    expect(payload.sales?.payments[0]).toMatchObject({ payment_method: 'bank_transfer', amount: '7800.00' })
    expect(payload.expenses).toEqual([
      { category_id: 1, amount: '2000.00', payment_method: null, description: null },
    ])

    expect(await screen.findByRole('heading', { name: /daily activity saved/i })).toBeInTheDocument()
  })
})
