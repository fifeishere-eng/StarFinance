"""Response models for analytics endpoints (Decimals serialise as exact strings)."""
from datetime import date
from decimal import Decimal

from pydantic import BaseModel


class PeriodOut(BaseModel):
    key: str
    start: date
    end: date
    previous_start: date
    previous_end: date


class Totals(BaseModel):
    total_sales: Decimal
    total_expenses: Decimal
    amount_received: Decimal
    outstanding_sales: Decimal
    sales_less_expenses: Decimal  # NOT net profit
    recorded_cash_movement: Decimal
    sales_count: int
    expense_count: int


class Changes(BaseModel):
    """Percentage change vs the previous period; null when the previous value is zero."""

    total_sales: Decimal | None
    total_expenses: Decimal | None
    amount_received: Decimal | None
    outstanding_sales: Decimal | None
    sales_less_expenses: Decimal | None


class OverviewOut(BaseModel):
    period: PeriodOut
    current: Totals
    previous: Totals
    changes: Changes
    has_data: bool  # any records in the selected period
    has_any_data: bool  # any records at all


class TrendPoint(BaseModel):
    date: date
    label: str
    sales: Decimal
    expenses: Decimal


class SalesTrendOut(BaseModel):
    granularity: str
    points: list[TrendPoint]


class CategoryRevenueRow(BaseModel):
    category_id: int
    category_name: str
    revenue: Decimal
    units: int
    percentage: Decimal
    previous_revenue: Decimal
    change_pct: Decimal | None


class RevenueByCategoryOut(BaseModel):
    period: PeriodOut
    total_revenue: Decimal
    total_units: int
    rows: list[CategoryRevenueRow]


class ProductRevenueRow(BaseModel):
    product_id: int
    product_name: str
    category_id: int
    category_name: str
    units: int
    revenue: Decimal
    pct_of_total: Decimal
    pct_of_category: Decimal


class RevenueByProductOut(BaseModel):
    period: PeriodOut
    category_id: int | None
    category_name: str | None
    total_revenue: Decimal
    category_revenue: Decimal
    rows: list[ProductRevenueRow]


class ExpenseCategoryRow(BaseModel):
    category_id: int
    category_name: str
    amount: Decimal
    count: int
    percentage: Decimal
    previous_amount: Decimal
    change_pct: Decimal | None


class ExpensesByCategoryOut(BaseModel):
    period: PeriodOut
    total_expenses: Decimal
    rows: list[ExpenseCategoryRow]


class DayValue(BaseModel):
    date: date
    amount: Decimal


class SummaryOut(BaseModel):
    """Shared by weekly and monthly summaries."""

    period: PeriodOut
    current: Totals
    previous: Totals
    changes: Changes
    best_sales_day: DayValue | None
    highest_expense_day: DayValue | None
    top_category: CategoryRevenueRow | None
    top_product: ProductRevenueRow | None
    category_revenue: list[CategoryRevenueRow]
    products: list[ProductRevenueRow]
    expense_breakdown: list[ExpenseCategoryRow]
    trend: list[TrendPoint]
    has_data: bool
