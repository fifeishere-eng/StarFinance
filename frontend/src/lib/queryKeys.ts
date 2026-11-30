import type { QueryClient } from '@tanstack/react-query'

export const queryKeys = {
  business: ['business'] as const,
  categories: (includeArchived = false) => ['categories', { includeArchived }] as const,
  expenseCategories: ['expenseCategories'] as const,
  products: (filters?: Record<string, unknown>) => ['products', filters ?? {}] as const,
  priceHistory: (productId: number) => ['priceHistory', productId] as const,
  sales: (filters?: Record<string, unknown>) => ['sales', filters ?? {}] as const,
  sale: (saleId: number) => ['sale', saleId] as const,
  expenses: (filters?: Record<string, unknown>) => ['expenses', filters ?? {}] as const,
  dailyActivity: (date?: string) => ['dailyActivity', date ?? 'today'] as const,
  auditLogs: (filters?: Record<string, unknown>) => ['auditLogs', filters ?? {}] as const,
  analytics: ['analytics'] as const,
  overview: (params: Record<string, unknown>) => ['analytics', 'overview', params] as const,
  salesTrend: (params: Record<string, unknown>) => ['analytics', 'salesTrend', params] as const,
  revenueByCategory: (params: Record<string, unknown>) => ['analytics', 'revenueByCategory', params] as const,
  revenueByProduct: (params: Record<string, unknown>) => ['analytics', 'revenueByProduct', params] as const,
  expensesByCategory: (params: Record<string, unknown>) => ['analytics', 'expensesByCategory', params] as const,
  weeklySummary: (weekOf: string) => ['analytics', 'weeklySummary', weekOf] as const,
  monthlySummary: (month: string) => ['analytics', 'monthlySummary', month] as const,
}

export async function invalidateFinancialData(qc: QueryClient) {
  await Promise.all([
    qc.invalidateQueries({ queryKey: ['sales'] }),
    qc.invalidateQueries({ queryKey: ['sale'] }),
    qc.invalidateQueries({ queryKey: ['expenses'] }),
    qc.invalidateQueries({ queryKey: ['dailyActivity'] }),
    qc.invalidateQueries({ queryKey: ['analytics'] }),
    qc.invalidateQueries({ queryKey: ['auditLogs'] }),
    qc.invalidateQueries({ queryKey: ['products'] }),
  ])
}

export async function invalidateCatalogueData(qc: QueryClient) {
  await Promise.all([
    qc.invalidateQueries({ queryKey: ['products'] }),
    qc.invalidateQueries({ queryKey: ['categories'] }),
    qc.invalidateQueries({ queryKey: ['priceHistory'] }),
    qc.invalidateQueries({ queryKey: ['analytics'] }),
    qc.invalidateQueries({ queryKey: ['auditLogs'] }),
  ])
}
