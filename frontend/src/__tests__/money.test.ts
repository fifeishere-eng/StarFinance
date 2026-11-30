import { describe, expect, it } from 'vitest'
import {
  formatChangePct,
  formatNGN,
  fromKobo,
  isValidPositiveMoney,
  lineSubtotal,
  sumMoney,
  toKobo,
} from '../lib/money'

describe('money utilities (exact integer-kobo math)', () => {
  it('avoids floating-point drift on decimal additions and multiplications', () => {
    expect(sumMoney(['0.10', '0.20'])).toBe('0.30')
    expect(lineSubtotal(3, '0.10')).toBe('0.30')
    expect(
      sumMoney([lineSubtotal(3, '3000'), lineSubtotal(4, '1500'), lineSubtotal(2, '3000')]),
    ).toBe('21000.00')
  })

  it('parses and formats Nigerian Naira cleanly including negative amounts', () => {
    expect(toKobo('21000.50')).toBe(2100050)
    expect(fromKobo(-50025)).toBe('-500.25')
    expect(formatNGN('21000.00')).toBe('₦21,000.00')
    expect(formatNGN('-1500.50')).toBe('-₦1,500.50')
    expect(formatNGN('0.00')).toBe('₦0.00')
  })

  it('validates positive money strings with up to 2 decimal places', () => {
    expect(isValidPositiveMoney('3000')).toBe(true)
    expect(isValidPositiveMoney('2500.50')).toBe(true)
    expect(isValidPositiveMoney('0')).toBe(false)
    expect(isValidPositiveMoney('-100')).toBe(false)
    expect(isValidPositiveMoney('10.555')).toBe(false)
    expect(isValidPositiveMoney('abc')).toBe(false)
  })

  it('formats percentage change and handles null baseline', () => {
    expect(formatChangePct('12.0')).toBe('+12.0%')
    expect(formatChangePct('-8.5')).toBe('-8.5%')
    expect(formatChangePct(null)).toBe('—')
  })
})
