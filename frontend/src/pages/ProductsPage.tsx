import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Edit3,
  History,
  Plus,
  RotateCcw,
  Search,
  Tag,
  Trash2,
} from 'lucide-react'
import { api } from '../lib/api'
import { formatDateTime } from '../lib/dates'
import { formatNGN, fromKobo, isValidPositiveMoney, toKobo } from '../lib/money'
import { invalidateCatalogueData, queryKeys } from '../lib/queryKeys'
import type { Product, ProductCategory } from '../types/api'
import { Modal } from '../components/Modal'
import { ConfirmModal } from '../components/ConfirmModal'
import { ErrorBanner } from '../components/ErrorBanner'
import { useToast } from '../components/ToastProvider'

export function ProductsPage() {
  const qc = useQueryClient()
  const { notify } = useToast()
  const [searchParams, setSearchParams] = useSearchParams()
  const [tab, setTab] = useState<'products' | 'categories'>('products')

  const [statusFilter, setStatusFilter] = useState<'active' | 'archived' | 'all'>('active')
  const [search, setSearch] = useState('')
  const onlyUnconfirmed = searchParams.get('filter') === 'unconfirmed'
  const [includeArchivedCats, setIncludeArchivedCats] = useState(true)

  // Modals
  const [productModalOpen, setProductModalOpen] = useState(false)
  const [editingProduct, setEditingProduct] = useState<Product | null>(null)
  const [priceModalProduct, setPriceModalProduct] = useState<Product | null>(null)
  const [priceModalValue, setPriceModalValue] = useState('')
  const [priceModalErr, setPriceModalErr] = useState<string | null>(null)
  const [historyProduct, setHistoryProduct] = useState<Product | null>(null)
  const [deleteProductTarget, setDeleteProductTarget] = useState<Product | null>(null)

  const [catModalOpen, setCatModalOpen] = useState(false)
  const [editingCat, setEditingCat] = useState<ProductCategory | null>(null)
  const [archiveCatTarget, setArchiveCatTarget] = useState<ProductCategory | null>(null)
  const [moveTargetId, setMoveTargetId] = useState('')
  const [deleteCatTarget, setDeleteCatTarget] = useState<ProductCategory | null>(null)

  // Product form
  const [pName, setPName] = useState('')
  const [pCatId, setPCatId] = useState('')
  const [pPrice, setPPrice] = useState('')
  const [pUnit, setPUnit] = useState('')
  const [pDesc, setPDesc] = useState('')
  const [pErr, setPErr] = useState<string | null>(null)

  // Category form
  const [cName, setCName] = useState('')
  const [cDesc, setCDesc] = useState('')
  const [cErr, setCErr] = useState<string | null>(null)

  const categoriesQ = useQuery({
    queryKey: queryKeys.categories(true),
    queryFn: () => api.listCategories(true),
  })
  const allCategories = categoriesQ.data ?? []
  const activeCategories = useMemo(() => allCategories.filter((c) => c.is_active), [allCategories])
  const visibleCategories = useMemo(
    () => (includeArchivedCats ? allCategories : activeCategories),
    [allCategories, includeArchivedCats, activeCategories],
  )

  const productsQ = useQuery({
    queryKey: queryKeys.products({ status: statusFilter, q: search || undefined }),
    queryFn: () =>
      api.listProducts({
        status: statusFilter,
        q: search.trim() || undefined,
      }),
  })

  const allActiveQ = useQuery({
    queryKey: queryKeys.products({ status: 'active' }),
    queryFn: () => api.listProducts({ status: 'active' }),
  })

  const priceHistoryQ = useQuery({
    queryKey: queryKeys.priceHistory(historyProduct?.id ?? 0),
    queryFn: () => api.productPriceHistory(historyProduct!.id),
    enabled: historyProduct !== null,
  })

  const placeholderProducts = useMemo(
    () => (allActiveQ.data ?? []).filter((p) => p.is_placeholder_price),
    [allActiveQ.data],
  )

  const displayedProducts = useMemo(() => {
    const list = productsQ.data ?? []
    return onlyUnconfirmed ? list.filter((p) => p.is_placeholder_price) : list
  }, [productsQ.data, onlyUnconfirmed])

  // Group displayed products by category
  const groupedProducts = useMemo(() => {
    const groups = new Map<string, Product[]>()
    for (const p of displayedProducts) {
      const list = groups.get(p.category_name) ?? []
      list.push(p)
      groups.set(p.category_name, list)
    }
    return Array.from(groups.entries())
  }, [displayedProducts])

  // Mutations
  const saveProductMut = useMutation({
    mutationFn: async () => {
      const payload = {
        product_name: pName.trim(),
        category_id: Number(pCatId),
        selling_price: fromKobo(toKobo(pPrice)),
        unit_label: pUnit.trim() || null,
        description: pDesc.trim() || null,
      }
      if (editingProduct) return api.updateProduct(editingProduct.id, payload)
      return api.createProduct(payload)
    },
    onSuccess: async () => {
      await invalidateCatalogueData(qc)
      setProductModalOpen(false)
      notify(editingProduct ? 'Product updated.' : 'Product added to your menu.')
    },
  })

  const quickPriceMut = useMutation({
    mutationFn: async () => {
      if (!priceModalProduct) throw new Error('No product selected')
      const cleaned = priceModalValue.trim()
      if (priceModalProduct.is_placeholder_price) {
        return api.confirmProductPrice(
          priceModalProduct.id,
          cleaned ? fromKobo(toKobo(cleaned)) : undefined,
        )
      }
      return api.updateProduct(priceModalProduct.id, {
        selling_price: fromKobo(toKobo(cleaned)),
      })
    },
    onSuccess: async (updated) => {
      await invalidateCatalogueData(qc)
      const wasPlaceholder = priceModalProduct?.is_placeholder_price
      setPriceModalProduct(null)
      notify(
        wasPlaceholder
          ? `Confirmed ${updated.product_name} at ${formatNGN(updated.selling_price, { hideZeroDecimals: true })}.`
          : `Updated ${updated.product_name} price to ${formatNGN(updated.selling_price, { hideZeroDecimals: true })}.`,
      )
    },
  })

  const archiveProdMut = useMutation({
    mutationFn: (id: number) => api.archiveProduct(id),
    onSuccess: async () => {
      await invalidateCatalogueData(qc)
      notify('Product archived.')
    },
  })

  const restoreProdMut = useMutation({
    mutationFn: (id: number) => api.restoreProduct(id),
    onSuccess: async () => {
      await invalidateCatalogueData(qc)
      notify('Product restored.')
    },
  })

  const deleteProdMut = useMutation({
    mutationFn: (id: number) => api.deleteProduct(id),
    onSuccess: async () => {
      await invalidateCatalogueData(qc)
      setDeleteProductTarget(null)
      notify('Product deleted permanently.')
    },
  })

  const saveCatMut = useMutation({
    mutationFn: async () => {
      const payload = { category_name: cName.trim(), description: cDesc.trim() || null }
      if (editingCat) return api.updateCategory(editingCat.id, payload)
      return api.createCategory(payload)
    },
    onSuccess: async () => {
      await invalidateCatalogueData(qc)
      setCatModalOpen(false)
      notify(editingCat ? 'Category updated.' : 'Category created.')
    },
  })

  const archiveCatMut = useMutation({
    mutationFn: () =>
      api.archiveCategory(archiveCatTarget!.id, moveTargetId ? Number(moveTargetId) : undefined),
    onSuccess: async () => {
      await invalidateCatalogueData(qc)
      setArchiveCatTarget(null)
      setMoveTargetId('')
      notify('Category archived.')
    },
  })

  const restoreCatMut = useMutation({
    mutationFn: (id: number) => api.restoreCategory(id),
    onSuccess: async () => {
      await invalidateCatalogueData(qc)
      notify('Category restored.')
    },
  })

  const deleteCatMut = useMutation({
    mutationFn: (id: number) => api.deleteCategory(id),
    onSuccess: async () => {
      await invalidateCatalogueData(qc)
      setDeleteCatTarget(null)
      notify('Category deleted.')
    },
  })

  const openNewProduct = () => {
    setEditingProduct(null)
    setPName('')
    setPCatId(activeCategories[0] ? String(activeCategories[0].id) : '')
    setPPrice('')
    setPUnit('')
    setPDesc('')
    setPErr(null)
    setProductModalOpen(true)
  }

  const openEditProduct = (p: Product) => {
    setEditingProduct(p)
    setPName(p.product_name)
    setPCatId(String(p.category_id))
    setPPrice(p.selling_price)
    setPUnit(p.unit_label ?? '')
    setPDesc(p.description ?? '')
    setPErr(null)
    setProductModalOpen(true)
  }

  const openPriceModal = (p: Product) => {
    setPriceModalProduct(p)
    setPriceModalValue(p.selling_price.replace(/\.00$/, ''))
    setPriceModalErr(null)
  }

  const handleSaveProduct = () => {
    setPErr(null)
    if (!pName.trim()) {
      setPErr('Product name is required.')
      return
    }
    if (!pCatId) {
      setPErr('Select a product category.')
      return
    }
    if (!isValidPositiveMoney(pPrice)) {
      setPErr('Selling price must be a positive Naira amount.')
      return
    }
    saveProductMut.mutate()
  }

  const handlePriceModalSubmit = () => {
    setPriceModalErr(null)
    if (!isValidPositiveMoney(priceModalValue)) {
      setPriceModalErr('Enter a positive Naira price (up to 2 decimal places).')
      return
    }
    quickPriceMut.mutate()
  }

  const openNewCategory = () => {
    setEditingCat(null)
    setCName('')
    setCDesc('')
    setCErr(null)
    setCatModalOpen(true)
  }

  const openEditCategory = (c: ProductCategory) => {
    setEditingCat(c)
    setCName(c.category_name)
    setCDesc(c.description ?? '')
    setCErr(null)
    setCatModalOpen(true)
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-3xl text-[var(--text-primary)]">Menu</h1>
          <p className="mt-1 text-[15px] text-[var(--text-secondary)]">
            View products by category, update prices directly, and manage categories.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <button type="button" onClick={openNewCategory} className="sf-btn-secondary flex-1 sm:flex-none">
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add Category
          </button>
          <button type="button" onClick={openNewProduct} className="sf-btn-primary flex-1 sm:flex-none">
            <Plus className="h-4.5 w-4.5" aria-hidden="true" />
            Add Product
          </button>
        </div>
      </div>

      {/* Unconfirmed Placeholder Prices Callout */}
      {placeholderProducts.length > 0 && (
        <div className="flex flex-col gap-3 rounded-2xl border border-[var(--status-warning-border)] bg-[var(--status-warning-soft)] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[var(--status-warning)]" aria-hidden="true" />
            <div>
              <p className="text-[15px] font-semibold text-[#f8d7a4]">
                {placeholderProducts.length}{' '}
                {placeholderProducts.length === 1 ? 'product needs' : 'products need'} price confirmation
              </p>
              <p className="mt-0.5 text-sm text-[#e0c49a]">
                Tap Confirm Price on each item to enable it for daily sales recording.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setTab('products')
              setStatusFilter('active')
              setSearchParams(onlyUnconfirmed ? {} : { filter: 'unconfirmed' })
            }}
            className="sf-btn-secondary shrink-0 text-sm"
          >
            {onlyUnconfirmed ? 'Show All Products' : `Show ${placeholderProducts.length} Unconfirmed`}
          </button>
        </div>
      )}

      {/* Products / Categories Tabs */}
      <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5">
        <button
          type="button"
          onClick={() => setTab('products')}
          aria-pressed={tab === 'products'}
          className={`min-h-[44px] rounded-xl px-4 text-sm font-bold transition ${
            tab === 'products'
              ? 'bg-[var(--accent-primary)] text-[#fff9f2]'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-2)]'
          }`}
        >
          Products ({displayedProducts.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('categories')}
          aria-pressed={tab === 'categories'}
          className={`min-h-[44px] rounded-xl px-4 text-sm font-bold transition ${
            tab === 'categories'
              ? 'bg-[var(--accent-primary)] text-[#fff9f2]'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-2)]'
          }`}
        >
          Categories ({visibleCategories.length})
        </button>
      </div>

      {/* ================================ PRODUCTS VIEW (GROUPED BY CATEGORY) ================================ */}
      {tab === 'products' ? (
        <div className="space-y-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute top-1/2 left-3.5 h-4.5 w-4.5 -translate-y-1/2 text-[var(--text-muted)]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search products…"
                aria-label="Search products"
                className="sf-input pl-10"
              />
            </div>
            <div className="grid grid-cols-3 gap-1 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1 sm:w-auto">
              {(['active', 'archived', 'all'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setStatusFilter(s)}
                  className={`min-h-[40px] rounded-xl px-3 text-xs font-bold capitalize transition ${
                    statusFilter === s
                      ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                      : 'text-[var(--text-muted)]'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>

          <ErrorBanner error={productsQ.error || archiveProdMut.error || restoreProdMut.error} />

          {productsQ.isLoading ? (
            <div className="space-y-3" aria-busy="true">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-32 animate-pulse rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]" />
              ))}
            </div>
          ) : groupedProducts.length > 0 ? (
            <div className="space-y-6">
              {groupedProducts.map(([catName, items]) => (
                <section key={catName} className="space-y-2.5">
                  <div className="flex items-baseline justify-between px-1">
                    <h2 className="font-display text-xl text-[var(--text-primary)]">{catName}</h2>
                    <span className="text-xs font-semibold text-[var(--text-muted)]">
                      {items.length} {items.length === 1 ? 'item' : 'items'}
                    </span>
                  </div>

                  <div className="grid gap-3 md:grid-cols-2">
                    {items.map((p) => (
                      <article
                        key={p.id}
                        className={`sf-card flex flex-col justify-between gap-4 p-4 ${
                          !p.is_active ? 'opacity-70' : ''
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <h3 className="text-base font-bold text-[var(--text-primary)]">{p.product_name}</h3>
                            <p className="mt-1 text-lg font-bold text-[var(--accent-secondary)] tabular-nums">
                              {formatNGN(p.selling_price, { hideZeroDecimals: true })}
                              {p.unit_label && (
                                <span className="ml-1 text-xs font-medium text-[var(--text-muted)]">
                                  / {p.unit_label}
                                </span>
                              )}
                            </p>
                          </div>

                          {!p.is_active ? (
                            <span className="shrink-0 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-semibold text-[var(--text-secondary)]">
                              Archived
                            </span>
                          ) : p.is_placeholder_price ? (
                            <span className="shrink-0 rounded-full border border-[var(--status-warning-border)] bg-[var(--status-warning-soft)] px-2.5 py-1 text-xs font-semibold text-[#f8d7a4]">
                              Needs confirm
                            </span>
                          ) : (
                            <span className="shrink-0 rounded-full border border-[var(--status-success-border)] bg-[var(--status-success-soft)] px-2.5 py-1 text-xs font-semibold text-[#7bd3ac]">
                              Active
                            </span>
                          )}
                        </div>

                        {p.description && (
                          <p className="text-sm text-[var(--text-secondary)]">{p.description}</p>
                        )}

                        <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)]/70 pt-3">
                          {p.is_placeholder_price && p.is_active ? (
                            <button
                              type="button"
                              onClick={() => openPriceModal(p)}
                              className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[var(--accent-primary)] px-3.5 text-sm font-bold text-[#fff9f2] transition hover:bg-[var(--accent-primary-hover)]"
                            >
                              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                              Confirm Price
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => openPriceModal(p)}
                              className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[var(--accent-border)] bg-[var(--accent-soft)] px-3 text-sm font-semibold text-[var(--accent-secondary)] transition hover:bg-[var(--accent-primary)] hover:text-[#fff9f2]"
                            >
                              <Tag className="h-4 w-4" aria-hidden="true" />
                              Change Price
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => openEditProduct(p)}
                            aria-label={`Edit ${p.product_name}`}
                            className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)] transition hover:text-[var(--text-primary)]"
                          >
                            <Edit3 className="h-4.5 w-4.5" aria-hidden="true" />
                          </button>

                          <button
                            type="button"
                            onClick={() => setHistoryProduct(p)}
                            aria-label={`Price history for ${p.product_name}`}
                            title="Price History"
                            className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)] transition hover:text-[var(--text-primary)]"
                          >
                            <History className="h-4.5 w-4.5" aria-hidden="true" />
                          </button>

                          {p.is_active ? (
                            <button
                              type="button"
                              onClick={() => archiveProdMut.mutate(p.id)}
                              aria-label={`Archive ${p.product_name}`}
                              title="Archive product"
                              className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)] transition hover:text-[var(--text-primary)]"
                            >
                              <Archive className="h-4.5 w-4.5" aria-hidden="true" />
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => restoreProdMut.mutate(p.id)}
                              aria-label={`Restore ${p.product_name}`}
                              title="Restore product"
                              className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--status-success-border)] bg-[var(--status-success-soft)] text-[#7bd3ac]"
                            >
                              <RotateCcw className="h-4.5 w-4.5" aria-hidden="true" />
                            </button>
                          )}

                          {!p.has_sales && (
                            <button
                              type="button"
                              onClick={() => setDeleteProductTarget(p)}
                              aria-label={`Delete ${p.product_name}`}
                              title="Delete unused product"
                              className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--status-error-border)] bg-[var(--status-error-soft)] text-[#f39a91]"
                            >
                              <Trash2 className="h-4.5 w-4.5" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </article>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          ) : (
            <div className="sf-card px-6 py-10 text-center text-sm text-[var(--text-muted)]">
              No products found matching your filter.
            </div>
          )}
        </div>
      ) : (
        /* ================================ CATEGORIES VIEW ================================ */
        <div className="space-y-4">
          <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2.5 text-sm font-medium text-[var(--text-secondary)]">
            <input
              type="checkbox"
              checked={includeArchivedCats}
              onChange={(e) => setIncludeArchivedCats(e.target.checked)}
              className="sf-checkbox h-5 w-5"
            />
            <span>Show archived categories</span>
          </label>

          <ErrorBanner error={restoreCatMut.error || deleteCatMut.error} />

          <div className="grid gap-3 md:grid-cols-2">
            {visibleCategories.map((c) => (
              <article
                key={c.id}
                className={`sf-card flex flex-col justify-between gap-4 p-4 ${!c.is_active ? 'opacity-70' : ''}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-base font-bold text-[var(--text-primary)]">{c.category_name}</h2>
                    <p className="mt-1 text-sm text-[var(--text-secondary)]">
                      {c.active_product_count} active · {c.product_count} total products
                    </p>
                    {c.description && <p className="mt-1 text-sm text-[var(--text-muted)]">{c.description}</p>}
                  </div>
                  <span
                    className={`shrink-0 rounded-full border px-2.5 py-1 text-xs font-semibold ${
                      c.is_active
                        ? 'border-[var(--status-success-border)] bg-[var(--status-success-soft)] text-[#7bd3ac]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {c.is_active ? 'Active' : 'Archived'}
                  </span>
                </div>

                <div className="flex flex-wrap gap-2 border-t border-[var(--border-subtle)]/70 pt-3">
                  <button type="button" onClick={() => openEditCategory(c)} className="sf-btn-secondary flex-1 text-sm">
                    Edit
                  </button>
                  {c.is_active ? (
                    <button
                      type="button"
                      onClick={() => {
                        setArchiveCatTarget(c)
                        const alt = activeCategories.find((x) => x.id !== c.id)
                        setMoveTargetId(alt ? String(alt.id) : '')
                      }}
                      className="sf-btn-secondary flex-1 text-sm"
                    >
                      Archive
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => restoreCatMut.mutate(c.id)}
                      className="sf-btn-secondary flex-1 text-sm text-[#7bd3ac]"
                    >
                      Restore
                    </button>
                  )}
                  {c.product_count === 0 && (
                    <button
                      type="button"
                      onClick={() => setDeleteCatTarget(c)}
                      className="sf-btn-danger text-sm"
                    >
                      Delete
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        </div>
      )}

      {/* Quick Confirm / Change Price Modal */}
      <Modal
        open={priceModalProduct !== null}
        onClose={() => setPriceModalProduct(null)}
        title={
          priceModalProduct?.is_placeholder_price
            ? `Confirm Price — ${priceModalProduct.product_name}`
            : `Update Price — ${priceModalProduct?.product_name ?? ''}`
        }
        subtitle={
          priceModalProduct?.is_placeholder_price
            ? 'Keep this price or enter your real selling price.'
            : 'Past sales keep their original price; this applies to new sales.'
        }
        size="sm"
        footer={
          <>
            <button type="button" onClick={() => setPriceModalProduct(null)} className="sf-btn-secondary flex-1">
              Cancel
            </button>
            <button
              type="button"
              disabled={quickPriceMut.isPending}
              onClick={handlePriceModalSubmit}
              className="sf-btn-primary flex-1"
            >
              {quickPriceMut.isPending
                ? 'Saving…'
                : priceModalProduct?.is_placeholder_price
                  ? 'Confirm Price'
                  : 'Save New Price'}
            </button>
          </>
        }
      >
        {priceModalProduct && (
          <div className="space-y-4">
            <p className="text-sm text-[var(--text-secondary)]">
              Current price:{' '}
              <strong className="text-[var(--text-primary)] tabular-nums">
                {formatNGN(priceModalProduct.selling_price, { hideZeroDecimals: true })}
              </strong>
            </p>
            <div>
              <label htmlFor="quick-price-input" className="mb-1.5 block text-sm font-semibold text-[var(--text-secondary)]">
                Selling Price (₦)
              </label>
              <input
                id="quick-price-input"
                type="text"
                inputMode="decimal"
                autoFocus
                value={priceModalValue}
                onChange={(e) => setPriceModalValue(e.target.value)}
                className="sf-input text-lg font-bold tabular-nums"
              />
            </div>
            {priceModalErr && <ErrorBanner error={new Error(priceModalErr)} />}
            <ErrorBanner error={quickPriceMut.error} />
          </div>
        )}
      </Modal>

      {/* Add / Edit Product Modal */}
      <Modal
        open={productModalOpen}
        onClose={() => setProductModalOpen(false)}
        title={editingProduct ? `Edit ${editingProduct.product_name}` : 'Add New Product'}
        subtitle={
          editingProduct
            ? 'Price changes are logged automatically and never alter historical sales.'
            : 'New products are ready for daily sales immediately.'
        }
        size="md"
        footer={
          <>
            <button type="button" onClick={() => setProductModalOpen(false)} className="sf-btn-secondary flex-1">
              Cancel
            </button>
            <button
              type="button"
              disabled={saveProductMut.isPending}
              onClick={handleSaveProduct}
              className="sf-btn-primary flex-1"
            >
              {saveProductMut.isPending ? 'Saving…' : editingProduct ? 'Save Changes' : 'Add Product'}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <label htmlFor="p-name" className="mb-1.5 block text-sm font-semibold text-[var(--text-secondary)]">
              Product Name
            </label>
            <input
              id="p-name"
              type="text"
              value={pName}
              onChange={(e) => setPName(e.target.value)}
              placeholder="e.g. Strawberry Banana Bread"
              className="sf-input"
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="p-cat" className="mb-1.5 block text-sm font-semibold text-[var(--text-secondary)]">
                Category
              </label>
              <select id="p-cat" value={pCatId} onChange={(e) => setPCatId(e.target.value)} className="sf-input">
                <option value="">Select category…</option>
                {activeCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.category_name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="p-price" className="mb-1.5 block text-sm font-semibold text-[var(--text-secondary)]">
                Selling Price (₦)
              </label>
              <input
                id="p-price"
                type="text"
                inputMode="decimal"
                value={pPrice}
                onChange={(e) => setPPrice(e.target.value)}
                placeholder="3000"
                className="sf-input tabular-nums"
              />
            </div>
          </div>
          <div>
            <label htmlFor="p-unit" className="mb-1.5 block text-sm font-semibold text-[var(--text-secondary)]">
              Unit Label (optional)
            </label>
            <input
              id="p-unit"
              type="text"
              value={pUnit}
              onChange={(e) => setPUnit(e.target.value)}
              placeholder="e.g. loaf, box of 6, cup"
              className="sf-input"
            />
          </div>
          <div>
            <label htmlFor="p-desc" className="mb-1.5 block text-sm font-semibold text-[var(--text-secondary)]">
              Description (optional)
            </label>
            <textarea
              id="p-desc"
              rows={2}
              value={pDesc}
              onChange={(e) => setPDesc(e.target.value)}
              className="sf-input resize-none"
            />
          </div>
          {pErr && <ErrorBanner error={new Error(pErr)} />}
          <ErrorBanner error={saveProductMut.error} />
        </div>
      </Modal>

      {/* Human-Readable Price History Modal */}
      <Modal
        open={historyProduct !== null}
        onClose={() => setHistoryProduct(null)}
        title={`Price History — ${historyProduct?.product_name ?? ''}`}
        size="md"
        lightDismiss
      >
        <div className="space-y-3">
          {priceHistoryQ.isLoading && <p className="text-sm text-[var(--text-muted)]">Loading history…</p>}
          {(priceHistoryQ.data ?? []).map((h) => {
            const label =
              h.change_type === 'confirmed'
                ? 'Price confirmed'
                : h.change_type === 'initial'
                  ? 'Initial price set'
                  : 'Price updated'
            const samePrice = h.previous_price && h.previous_price === h.new_price
            return (
              <div
                key={h.id}
                className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] p-4 text-sm"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="font-bold text-[var(--text-primary)]">{label}</p>
                  <p className="text-xs text-[var(--text-muted)]">
                    {h.changed_by_name ?? 'Starter menu'} · {formatDateTime(h.effective_at)}
                  </p>
                </div>
                <div className="mt-2 tabular-nums text-[var(--text-secondary)]">
                  {h.change_type === 'confirmed' || samePrice || !h.previous_price ? (
                    <p className="font-semibold text-[var(--text-primary)]">
                      {formatNGN(h.new_price, { hideZeroDecimals: true })}
                    </p>
                  ) : (
                    <p>
                      Previous: {formatNGN(h.previous_price, { hideZeroDecimals: true })} →{' '}
                      <strong className="text-[var(--text-primary)]">
                        New: {formatNGN(h.new_price, { hideZeroDecimals: true })}
                      </strong>
                    </p>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </Modal>

      {/* Add / Edit Category Modal */}
      <Modal
        open={catModalOpen}
        onClose={() => setCatModalOpen(false)}
        title={editingCat ? `Edit ${editingCat.category_name}` : 'Add Category'}
        size="sm"
        footer={
          <>
            <button type="button" onClick={() => setCatModalOpen(false)} className="sf-btn-secondary flex-1">
              Cancel
            </button>
            <button
              type="button"
              disabled={saveCatMut.isPending}
              onClick={() => {
                setCErr(null)
                if (!cName.trim()) {
                  setCErr('Category name is required.')
                  return
                }
                saveCatMut.mutate()
              }}
              className="sf-btn-primary flex-1"
            >
              {saveCatMut.isPending ? 'Saving…' : 'Save Category'}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <label htmlFor="c-name" className="mb-1.5 block text-sm font-semibold text-[var(--text-secondary)]">
              Category Name
            </label>
            <input
              id="c-name"
              type="text"
              value={cName}
              onChange={(e) => setCName(e.target.value)}
              placeholder="e.g. Brownies, Cakes"
              className="sf-input"
            />
          </div>
          <div>
            <label htmlFor="c-desc" className="mb-1.5 block text-sm font-semibold text-[var(--text-secondary)]">
              Description (optional)
            </label>
            <textarea
              id="c-desc"
              rows={2}
              value={cDesc}
              onChange={(e) => setCDesc(e.target.value)}
              className="sf-input resize-none"
            />
          </div>
          {cErr && <ErrorBanner error={new Error(cErr)} />}
          <ErrorBanner error={saveCatMut.error} />
        </div>
      </Modal>

      {/* Archive Category Modal */}
      <Modal
        open={archiveCatTarget !== null}
        onClose={() => setArchiveCatTarget(null)}
        title={`Archive ${archiveCatTarget?.category_name ?? ''}?`}
        size="sm"
        footer={
          <>
            <button type="button" autoFocus onClick={() => setArchiveCatTarget(null)} className="sf-btn-secondary flex-1">
              Cancel
            </button>
            <button
              type="button"
              disabled={archiveCatMut.isPending || ((archiveCatTarget?.active_product_count ?? 0) > 0 && !moveTargetId)}
              onClick={() => archiveCatMut.mutate()}
              className="sf-btn-primary flex-1"
            >
              {archiveCatMut.isPending ? 'Archiving…' : 'Archive Category'}
            </button>
          </>
        }
      >
        {archiveCatTarget && (
          <div className="space-y-4 text-sm text-[var(--text-secondary)]">
            {archiveCatTarget.active_product_count > 0 ? (
              <>
                <p>
                  This category has{' '}
                  <strong className="text-[var(--text-primary)]">{archiveCatTarget.active_product_count} active products</strong>.
                  Choose where to move them first:
                </p>
                <select
                  value={moveTargetId}
                  onChange={(e) => setMoveTargetId(e.target.value)}
                  aria-label="Destination category"
                  className="sf-input"
                >
                  <option value="">Select category…</option>
                  {activeCategories
                    .filter((c) => c.id !== archiveCatTarget.id)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.category_name}
                      </option>
                    ))}
                </select>
              </>
            ) : (
              <p>Archiving hides this category while preserving historical sales reports.</p>
            )}
            <ErrorBanner error={archiveCatMut.error} />
          </div>
        )}
      </Modal>

      <ConfirmModal
        open={deleteProductTarget !== null}
        onClose={() => setDeleteProductTarget(null)}
        onConfirm={async () => {
          if (deleteProductTarget) await deleteProdMut.mutateAsync(deleteProductTarget.id)
        }}
        title={`Delete ${deleteProductTarget?.product_name ?? ''}?`}
        message="This product has no sales history and will be removed permanently."
        confirmLabel="Delete Product"
        loading={deleteProdMut.isPending}
      />

      <ConfirmModal
        open={deleteCatTarget !== null}
        onClose={() => setDeleteCatTarget(null)}
        onConfirm={async () => {
          if (deleteCatTarget) await deleteCatMut.mutateAsync(deleteCatTarget.id)
        }}
        title={`Delete ${deleteCatTarget?.category_name ?? ''}?`}
        message="This empty category will be deleted permanently."
        confirmLabel="Delete Category"
        loading={deleteCatMut.isPending}
      />
    </div>
  )
}
