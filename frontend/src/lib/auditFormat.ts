import { formatDateTime, formatDisplayDate } from './dates'
import { formatNGN, PAYMENT_METHOD_LABELS } from './money'
import type { AuditLog } from '../types/api'

export interface ReadableAuditItem {
  id: number
  title: string
  actionLabel: string
  tone: 'brand' | 'success' | 'warning' | 'danger' | 'neutral'
  details: string[]
  reason: string | null
  meta: string
}

function asStr(val: unknown): string | null {
  if (val === null || val === undefined) return null
  return String(val)
}

function moneyClean(val: unknown): string | null {
  const s = asStr(val)
  if (!s) return null
  return formatNGN(s, { hideZeroDecimals: true })
}

function resolveActionLabel(entityType: string, action: string): {
  label: string
  tone: ReadableAuditItem['tone']
} {
  const key = `${entityType}:${action}`
  const exact: Record<string, { label: string; tone: ReadableAuditItem['tone'] }> = {
    'sales_entry:create': { label: 'Sale recorded', tone: 'success' },
    'sales_entry:update': { label: 'Sale edited', tone: 'brand' },
    'sales_entry:void': { label: 'Sale reversed', tone: 'danger' },
    'payment:create': { label: 'Payment recorded', tone: 'success' },
    'payment:void': { label: 'Payment reversed', tone: 'danger' },
    'expense:create': { label: 'Expense recorded', tone: 'warning' },
    'expense:update': { label: 'Expense edited', tone: 'brand' },
    'expense:void': { label: 'Expense reversed', tone: 'danger' },
    'product:create': { label: 'Product added', tone: 'success' },
    'product:update': { label: 'Product updated', tone: 'brand' },
    'product:price_confirmed': { label: 'Price confirmed', tone: 'success' },
    'product:price_change': { label: 'Price updated', tone: 'brand' },
    'product:archive': { label: 'Product archived', tone: 'neutral' },
    'product:restore': { label: 'Product restored', tone: 'success' },
    'product:delete': { label: 'Product removed', tone: 'danger' },
    'product_category:create': { label: 'Category added', tone: 'success' },
    'product_category:update': { label: 'Category updated', tone: 'brand' },
    'product_category:archive': { label: 'Category archived', tone: 'neutral' },
    'product_category:restore': { label: 'Category restored', tone: 'success' },
    'product_category:delete': { label: 'Category removed', tone: 'danger' },
    'daily_status:no_activity': { label: 'No activity confirmed', tone: 'neutral' },
    'business:update': { label: 'Business details updated', tone: 'brand' },
    'user:change_password': { label: 'Password changed', tone: 'brand' },
  }
  if (exact[key]) return exact[key]
  return { label: action.replace(/_/g, ' '), tone: 'neutral' }
}

function resolveTitle(log: AuditLog): string {
  if (log.entity_label) return log.entity_label
  const snap = log.new_value ?? log.previous_value ?? {}
  if (typeof snap.product_name === 'string' && snap.product_name.trim()) return snap.product_name
  if (typeof snap.category_name === 'string' && snap.category_name.trim()) return snap.category_name
  if (typeof snap.category === 'string' && snap.category.trim()) return `${snap.category} Expense`
  if (typeof snap.name === 'string' && snap.name.trim()) return snap.name
  const fallbacks: Record<string, string> = {
    sales_entry: 'Sales Entry',
    payment: 'Customer Payment',
    expense: 'Business Expense',
    product: 'Menu Product',
    product_category: 'Product Category',
    daily_status: 'Daily Activity',
    business: 'Star Treats',
    user: 'Account Security',
  }
  return fallbacks[log.entity_type] ?? 'Activity'
}

export function formatAuditEvent(log: AuditLog): ReadableAuditItem {
  const prev = log.previous_value ?? {}
  const next = log.new_value ?? {}
  const { label, tone } = resolveActionLabel(log.entity_type, log.action)
  const details: string[] = []

  if (log.entity_type === 'product') {
    if (log.action === 'price_confirmed') {
      const price = moneyClean(next.selling_price ?? prev.selling_price)
      if (price) details.push(`Price confirmed: ${price}`)
    } else if (log.action === 'price_change') {
      const oldP = moneyClean(prev.selling_price)
      const newP = moneyClean(next.selling_price)
      if (oldP && newP && oldP === newP) {
        details.push(`Price confirmed: ${newP}`)
      } else {
        if (oldP) details.push(`Previous price: ${oldP}`)
        if (newP) details.push(`New price: ${newP}`)
      }
    } else if (log.action === 'create') {
      const price = moneyClean(next.selling_price)
      if (price) details.push(`Starting price: ${price}`)
    } else if (log.action === 'update') {
      if (prev.product_name && next.product_name && prev.product_name !== next.product_name) {
        details.push(`Renamed from "${String(prev.product_name)}" to "${String(next.product_name)}"`)
      }
      if (prev.selling_price && next.selling_price && String(prev.selling_price) !== String(next.selling_price)) {
        details.push(`Price updated from ${moneyClean(prev.selling_price)} to ${moneyClean(next.selling_price)}`)
      }
      if (prev.category_id && next.category_id && prev.category_id !== next.category_id) {
        details.push('Moved to another category')
      }
      if (details.length === 0 && next.selling_price && prev.is_placeholder_price === true && next.is_placeholder_price === false) {
        details.push(`Price confirmed: ${moneyClean(next.selling_price)}`)
      }
    }
  } else if (log.entity_type === 'sales_entry') {
    if (log.action === 'create') {
      const total = moneyClean(next.total_amount)
      const rec = moneyClean(next.amount_received)
      const items = Array.isArray(next.items) ? next.items.length : null
      if (total) details.push(`Total sales: ${total}${items ? ` (${items} ${items === 1 ? 'item' : 'items'})` : ''}`)
      if (rec && next.amount_received !== '0.00') details.push(`Amount received: ${rec}`)
    } else if (log.action === 'update') {
      const oldT = moneyClean(prev.total_amount)
      const newT = moneyClean(next.total_amount)
      if (oldT && newT && oldT !== newT) {
        details.push(`Total changed from ${oldT} to ${newT}`)
      }
      if (prev.transaction_date && next.transaction_date && prev.transaction_date !== next.transaction_date) {
        details.push(`Date changed to ${formatDisplayDate(String(next.transaction_date))}`)
      }
    } else if (log.action === 'void') {
      const oldT = moneyClean(prev.total_amount)
      if (oldT) details.push(`Reversed sale of ${oldT}`)
    }
  } else if (log.entity_type === 'payment') {
    const amt = moneyClean(next.amount ?? prev.amount)
    const method = asStr(next.payment_method)
    const methodLabel = method ? PAYMENT_METHOD_LABELS[method] ?? method : null
    if (log.action === 'create' && amt) {
      details.push(`${methodLabel ? `${methodLabel} payment` : 'Payment'} of ${amt}`)
    } else if (log.action === 'void' && amt) {
      details.push(`Reversed payment of ${amt}`)
    }
  } else if (log.entity_type === 'expense') {
    if (log.action === 'create') {
      const amt = moneyClean(next.amount)
      const desc = asStr(next.description)
      if (amt) details.push(`Amount: ${amt}${desc ? ` · ${desc}` : ''}`)
    } else if (log.action === 'update') {
      const oldA = moneyClean(prev.amount)
      const newA = moneyClean(next.amount)
      if (oldA && newA && oldA !== newA) details.push(`Amount changed from ${oldA} to ${newA}`)
      if (prev.category && next.category && prev.category !== next.category) {
        details.push(`Category changed from ${String(prev.category)} to ${String(next.category)}`)
      }
    } else if (log.action === 'void') {
      const oldA = moneyClean(prev.amount)
      if (oldA) details.push(`Reversed expense of ${oldA}`)
    }
  } else if (log.entity_type === 'product_category') {
    if (log.action === 'update' && prev.category_name && next.category_name && prev.category_name !== next.category_name) {
      details.push(`Renamed from "${String(prev.category_name)}" to "${String(next.category_name)}"`)
    }
  } else if (log.entity_type === 'daily_status' && next.transaction_date) {
    details.push(`Date: ${formatDisplayDate(String(next.transaction_date))}`)
  } else if (log.entity_type === 'business') {
    if (prev.name && next.name && prev.name !== next.name) {
      details.push(`Business name updated to "${String(next.name)}"`)
    }
    if (prev.address !== next.address && next.address) {
      details.push(`Address updated to ${String(next.address)}`)
    }
  } else if (log.entity_type === 'user' && log.action === 'change_password') {
    details.push('Other active sessions were signed out automatically.')
  }

  const actor = log.user_name ?? 'Star Treats Owner'
  const when = formatDateTime(log.created_at)

  return {
    id: log.id,
    title: resolveTitle(log),
    actionLabel: label,
    tone,
    details,
    reason: log.reason,
    meta: `${actor} · ${when}`,
  }
}
