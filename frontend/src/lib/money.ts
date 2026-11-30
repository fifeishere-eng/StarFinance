/**
 * Exact decimal money helpers operating in integer minor units (kobo)
 * so UI previews never suffer from IEEE-754 floating-point drift.
 */

const DECIMAL_RE = /^(-?)(\d+)(?:\.(\d+))?$/

/** Parse a decimal money string (e.g. "21000.50") into integer kobo (2100050). Returns 0 on invalid input. */
export function toKobo(value: string | number | null | undefined): number {
  if (value === null || value === undefined) return 0
  const cleaned = String(value).replace(/,/g, '').trim()
  if (!cleaned) return 0
  const m = DECIMAL_RE.exec(cleaned)
  if (!m) return 0
  const sign = m[1] === '-' ? -1 : 1
  const whole = Number(m[2])
  const fracRaw = (m[3] ?? '').padEnd(2, '0')
  const frac = Number(fracRaw.slice(0, 2))
  const roundUp = fracRaw.length > 2 && Number(fracRaw[2]) >= 5 ? 1 : 0
  return sign * (whole * 100 + frac + roundUp)
}

/** Validate a user-entered positive money string with at most 2 decimal places. */
export function isValidPositiveMoney(value: string): boolean {
  const cleaned = value.replace(/,/g, '').trim()
  if (!/^\d+(?:\.\d{1,2})?$/.test(cleaned)) return false
  return toKobo(cleaned) > 0
}

/** Convert integer kobo back to an exact fixed-2 decimal string (e.g. 2100050 -> "21000.50"). */
export function fromKobo(kobo: number): string {
  const sign = kobo < 0 ? '-' : ''
  const abs = Math.abs(Math.round(kobo))
  const whole = Math.floor(abs / 100)
  const frac = String(abs % 100).padStart(2, '0')
  return `${sign}${whole}.${frac}`
}

/** Sum exact money strings in integer kobo and return fixed-2 decimal string. */
export function sumMoney(values: Iterable<string | number>): string {
  let total = 0
  for (const v of values) total += toKobo(v)
  return fromKobo(total)
}

/** Multiply quantity by unit price string exactly in integer kobo. */
export function lineSubtotal(quantity: number, unitPrice: string): string {
  if (quantity <= 0) return '0.00'
  return fromKobo(quantity * toKobo(unitPrice))
}

/** Format an exact money string or kobo value as Nigerian Naira (₦), e.g. "₦21,000.00" or "-₦5,000.00". */
export function formatNGN(value: string | number | null | undefined, options?: { compact?: boolean; hideZeroDecimals?: boolean }): string {
  const kobo = typeof value === 'number' && Number.isInteger(value) ? toKobo(String(value)) : toKobo(value)
  const sign = kobo < 0 ? '-' : ''
  const abs = Math.abs(kobo)
  if (options?.compact && abs >= 100_000_00) {
    const millions = abs / 100_000_000
    return `${sign}₦${millions.toFixed(millions >= 10 ? 1 : 2)}M`
  }
  if (options?.compact && abs >= 1_000_00) {
    const thousands = abs / 100_000
    return `${sign}₦${thousands.toFixed(thousands >= 100 ? 0 : 1)}k`
  }
  const whole = Math.floor(abs / 100)
  const frac = String(abs % 100).padStart(2, '0')
  const wholeFormatted = whole.toLocaleString('en-NG')
  if (options?.hideZeroDecimals && frac === '00') {
    return `${sign}₦${wholeFormatted}`
  }
  return `${sign}₦${wholeFormatted}.${frac}`
}

/** Format a percentage delta string (from backend) with sign, or "—" when null/undefined. */
export function formatChangePct(value: string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—'
  const n = Number(value)
  if (Number.isNaN(n)) return '—'
  const prefix = n > 0 ? '+' : ''
  return `${prefix}${n.toFixed(1)}%`
}

export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  cash: 'Cash',
  bank_transfer: 'Bank Transfer',
  pos: 'POS',
  other: 'Other',
}

export const PAYMENT_STATUS_LABELS: Record<string, string> = {
  paid: 'Paid',
  partial: 'Partial',
  unpaid: 'Unpaid / Credit',
  unrecorded: 'Payment Unrecorded',
}
