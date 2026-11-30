import { describe, expect, it } from 'vitest'
import { formatAuditEvent } from '../lib/auditFormat'
import type { AuditLog } from '../types/api'

const BASE: AuditLog = {
  id: 1,
  entity_type: 'product',
  entity_id: 14,
  entity_label: 'Oreo Milkshake',
  action: 'price_confirmed',
  previous_value: { selling_price: '3500.00' },
  new_value: { selling_price: '3500.00' },
  reason: null,
  user_name: 'Star Treats Owner',
  created_at: '2026-11-30T19:41:00Z',
}

describe('formatAuditEvent (human-readable audit presentation)', () => {
  it('displays price confirmation without misleading Before/After or raw JSON', () => {
    const out = formatAuditEvent(BASE)
    expect(out.title).toBe('Oreo Milkshake')
    expect(out.actionLabel).toBe('Price confirmed')
    expect(out.details).toEqual(['Price confirmed: ₦3,500'])
    expect(JSON.stringify(out)).not.toContain('selling_price')
    expect(JSON.stringify(out)).not.toContain('#14')
  })

  it('displays previous and new price when a price genuinely changes', () => {
    const out = formatAuditEvent({
      ...BASE,
      action: 'price_change',
      previous_value: { selling_price: '3000.00' },
      new_value: { selling_price: '3500.00' },
    })
    expect(out.title).toBe('Oreo Milkshake')
    expect(out.actionLabel).toBe('Price updated')
    expect(out.details).toEqual(['Previous price: ₦3,000', 'New price: ₦3,500'])
  })

  it('formats sales and expense events cleanly with readable action labels', () => {
    const saleVoid = formatAuditEvent({
      ...BASE,
      entity_type: 'sales_entry',
      entity_id: 5,
      entity_label: 'Sale (30 Nov 2026)',
      action: 'void',
      previous_value: { total_amount: '21000.00', status: 'active' },
      new_value: { status: 'voided' },
      reason: 'Entered twice',
    })
    expect(saleVoid.actionLabel).toBe('Sale reversed')
    expect(saleVoid.details).toContain('Reversed sale of ₦21,000')
    expect(saleVoid.reason).toBe('Entered twice')

    const expCreate = formatAuditEvent({
      ...BASE,
      entity_type: 'expense',
      entity_id: 9,
      entity_label: 'Packaging Expense',
      action: 'create',
      previous_value: null,
      new_value: { category: 'Packaging', amount: '5000.00', description: 'Cake boxes' },
    })
    expect(expCreate.title).toBe('Packaging Expense')
    expect(expCreate.actionLabel).toBe('Expense recorded')
    expect(expCreate.details).toEqual(['Amount: ₦5,000 · Cake boxes'])
  })
})
