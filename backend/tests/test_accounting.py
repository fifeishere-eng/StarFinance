"""Pure accounting and period logic: no database required."""
from datetime import date
from decimal import Decimal

import pytest

from app.errors import AppError
from app.services import accounting as acc
from app.services.periods import resolve_period, week_start


def test_line_subtotal_is_quantity_times_price():
    assert acc.line_subtotal(3, Decimal("3000")) == Decimal("9000.00")
    assert acc.line_subtotal(1, Decimal("1500.50")) == Decimal("1500.50")


def test_line_subtotal_rejects_non_positive_quantity():
    with pytest.raises(ValueError):
        acc.line_subtotal(0, Decimal("100"))


def test_no_floating_point_drift():
    # 0.1 + 0.2 style errors must never appear in money maths.
    assert acc.total_sales([Decimal("0.10"), Decimal("0.20")]) == Decimal("0.30")
    assert acc.line_subtotal(3, Decimal("0.10")) == Decimal("0.30")


def test_total_sales_matches_prd_example():
    subtotals = [acc.line_subtotal(3, Decimal("3000")), acc.line_subtotal(4, Decimal("1500")),
                 acc.line_subtotal(2, Decimal("3000"))]
    assert acc.total_sales(subtotals) == Decimal("21000.00")


def test_outstanding_never_negative():
    assert acc.outstanding(Decimal("1000"), Decimal("400")) == Decimal("600.00")
    assert acc.outstanding(Decimal("1000"), Decimal("1000")) == Decimal("0.00")
    assert acc.outstanding(Decimal("1000"), Decimal("1200")) == Decimal("0.00")


def test_sales_less_expenses_and_cash_movement():
    assert acc.sales_less_expenses(Decimal("21000"), Decimal("15000")) == Decimal("6000.00")
    assert acc.sales_less_expenses(Decimal("1000"), Decimal("1500")) == Decimal("-500.00")
    assert acc.recorded_cash_movement(Decimal("21000"), Decimal("4000")) == Decimal("17000.00")


def test_percentage_and_change():
    assert acc.percentage(Decimal("50"), Decimal("200")) == Decimal("25.0")
    assert acc.percentage(Decimal("1"), Decimal("0")) == Decimal("0.0")
    assert acc.percent_change(Decimal("112"), Decimal("100")) == Decimal("12.0")
    assert acc.percent_change(Decimal("92"), Decimal("100")) == Decimal("-8.0")
    # PRD 11.9: undefined when the comparison value is zero
    assert acc.percent_change(Decimal("50"), Decimal("0")) is None


# ------------------------------------------------------------------ periods
def test_week_runs_monday_to_sunday():
    assert week_start(date(2026, 11, 29)) == date(2026, 11, 23)  # Sunday -> its Monday
    assert week_start(date(2026, 11, 23)) == date(2026, 11, 23)


def test_this_week_period_and_previous():
    p = resolve_period("this_week", date(2026, 11, 25))  # Wednesday
    assert (p.start, p.end) == (date(2026, 11, 23), date(2026, 11, 25))
    assert (p.previous_start, p.previous_end) == (date(2026, 11, 16), date(2026, 11, 18))


def test_this_month_previous_clamps_short_months():
    p = resolve_period("this_month", date(2026, 3, 31))
    assert (p.start, p.end) == (date(2026, 3, 1), date(2026, 3, 31))
    assert (p.previous_start, p.previous_end) == (date(2026, 2, 1), date(2026, 2, 28))


def test_last_month_across_year_boundary():
    p = resolve_period("last_month", date(2026, 1, 15))
    assert (p.start, p.end) == (date(2025, 12, 1), date(2025, 12, 31))
    assert (p.previous_start, p.previous_end) == (date(2025, 11, 1), date(2025, 11, 30))


def test_today_and_custom_previous_period():
    t = resolve_period("today", date(2026, 11, 29))
    assert t.previous_start == t.previous_end == date(2026, 11, 28)
    c = resolve_period("custom", date(2026, 11, 29), date(2026, 11, 10), date(2026, 11, 14))
    assert c.days == 5
    assert (c.previous_start, c.previous_end) == (date(2026, 11, 5), date(2026, 11, 9))


def test_custom_requires_valid_range():
    with pytest.raises(AppError):
        resolve_period("custom", date(2026, 11, 29))
    with pytest.raises(AppError):
        resolve_period("custom", date(2026, 11, 29), date(2026, 11, 20), date(2026, 11, 10))
