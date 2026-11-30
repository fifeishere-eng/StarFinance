"""Pure accounting functions. No database or HTTP imports, so they are independently testable.

All money is Decimal. Never use float for financial values.
"""
from collections.abc import Iterable
from decimal import ROUND_HALF_UP, Decimal

ZERO = Decimal("0.00")
CENT = Decimal("0.01")


def money(value: Decimal | int | str) -> Decimal:
    """Quantise to 2 decimal places (kobo)."""
    return Decimal(value).quantize(CENT, rounding=ROUND_HALF_UP)


def line_subtotal(quantity: int, unit_price: Decimal) -> Decimal:
    """Product Revenue = Quantity x Unit Selling Price (at time of sale)."""
    if quantity <= 0:
        raise ValueError("quantity must be positive")
    return money(Decimal(quantity) * Decimal(unit_price))


def total_sales(subtotals: Iterable[Decimal]) -> Decimal:
    """Total Sales = sum of valid product subtotals."""
    return money(sum((Decimal(s) for s in subtotals), ZERO))


def total_expenses(amounts: Iterable[Decimal]) -> Decimal:
    """Total Expenses = sum of valid recorded expenses."""
    return money(sum((Decimal(a) for a in amounts), ZERO))


def total_received(payments: Iterable[Decimal]) -> Decimal:
    return money(sum((Decimal(p) for p in payments), ZERO))


def outstanding(total: Decimal, received: Decimal) -> Decimal:
    """Outstanding = Total Sales - payments recorded. Never negative."""
    return max(money(Decimal(total) - Decimal(received)), ZERO)


def sales_less_expenses(sales: Decimal, expenses: Decimal) -> Decimal:
    """'Sales Less Recorded Expenses'. Deliberately NOT called net profit (no COGS yet)."""
    return money(Decimal(sales) - Decimal(expenses))


def recorded_cash_movement(customer_payments: Decimal, expense_payments: Decimal) -> Decimal:
    """Known customer payments received - known expense payments made.
    Not a bank or cash balance."""
    return money(Decimal(customer_payments) - Decimal(expense_payments))


def percentage(part: Decimal, whole: Decimal) -> Decimal:
    """Percentage to 1 decimal place; 0 when the whole is zero."""
    if not whole:
        return Decimal("0.0")
    return (Decimal(part) * 100 / Decimal(whole)).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP)


def percent_change(current: Decimal, previous: Decimal) -> Decimal | None:
    """Change vs previous period. None (undefined) when the previous value is zero."""
    if not previous:
        return None
    return ((Decimal(current) - Decimal(previous)) * 100 / Decimal(previous)).quantize(
        Decimal("0.1"), rounding=ROUND_HALF_UP
    )
