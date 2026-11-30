"""Analytics queries. Dates used: sale date for revenue, received_on for payments,
transaction_date for expenses. Voided records are always excluded."""
from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import (
    Expense,
    ExpenseCategory,
    Payment,
    Product,
    ProductCategory,
    SalesEntry,
    SalesEntryItem,
)
from app.schemas_analytics import (
    CategoryRevenueRow,
    Changes,
    DayValue,
    ExpenseCategoryRow,
    ExpensesByCategoryOut,
    OverviewOut,
    PeriodOut,
    ProductRevenueRow,
    RevenueByCategoryOut,
    RevenueByProductOut,
    SalesTrendOut,
    SummaryOut,
    Totals,
    TrendPoint,
)
from app.services import accounting as acc
from app.services.periods import Period, month_bounds, shift_month, week_start

ZERO = acc.ZERO


def period_out(p: Period) -> PeriodOut:
    return PeriodOut(key=p.key, start=p.start, end=p.end, previous_start=p.previous_start,
                     previous_end=p.previous_end)


# ---------------------------------------------------------------- totals
def _sales_filter(business_id: int, start: date, end: date):
    return (
        SalesEntry.business_id == business_id,
        SalesEntry.status == "active",
        SalesEntry.transaction_date >= start,
        SalesEntry.transaction_date <= end,
    )


def _expense_filter(business_id: int, start: date, end: date):
    return (
        Expense.business_id == business_id,
        Expense.status == "active",
        Expense.transaction_date >= start,
        Expense.transaction_date <= end,
    )


def compute_totals(db: Session, business_id: int, start: date, end: date) -> Totals:
    sales_total, outstanding_total, sales_count = db.execute(
        select(
            func.coalesce(func.sum(SalesEntry.total_amount), 0),
            func.coalesce(func.sum(SalesEntry.outstanding_amount), 0),
            func.count(SalesEntry.id),
        ).where(*_sales_filter(business_id, start, end))
    ).one()
    exp_total, exp_count = db.execute(
        select(func.coalesce(func.sum(Expense.amount), 0), func.count(Expense.id)).where(
            *_expense_filter(business_id, start, end))
    ).one()
    exp_paid_known = db.scalar(
        select(func.coalesce(func.sum(Expense.amount), 0)).where(
            *_expense_filter(business_id, start, end), Expense.payment_method.is_not(None))
    )
    received = db.scalar(
        select(func.coalesce(func.sum(Payment.amount), 0))
        .join(SalesEntry, SalesEntry.id == Payment.sales_entry_id)
        .where(
            Payment.business_id == business_id,
            Payment.status == "active",
            SalesEntry.status == "active",
            Payment.received_on >= start,
            Payment.received_on <= end,
        )
    )
    sales_total, exp_total = acc.money(sales_total), acc.money(exp_total)
    received = acc.money(received)
    return Totals(
        total_sales=sales_total,
        total_expenses=exp_total,
        amount_received=received,
        outstanding_sales=acc.money(outstanding_total),
        sales_less_expenses=acc.sales_less_expenses(sales_total, exp_total),
        recorded_cash_movement=acc.recorded_cash_movement(received, acc.money(exp_paid_known)),
        sales_count=sales_count,
        expense_count=exp_count,
    )


def compute_changes(cur: Totals, prev: Totals) -> Changes:
    return Changes(
        total_sales=acc.percent_change(cur.total_sales, prev.total_sales),
        total_expenses=acc.percent_change(cur.total_expenses, prev.total_expenses),
        amount_received=acc.percent_change(cur.amount_received, prev.amount_received),
        outstanding_sales=acc.percent_change(cur.outstanding_sales, prev.outstanding_sales),
        sales_less_expenses=acc.percent_change(cur.sales_less_expenses, prev.sales_less_expenses),
    )


def _has_activity(t: Totals) -> bool:
    return bool(t.sales_count or t.expense_count or t.amount_received)


def has_any_data(db: Session, business_id: int) -> bool:
    return bool(
        db.scalar(select(func.count(SalesEntry.id)).where(SalesEntry.business_id == business_id,
                                                          SalesEntry.status == "active"))
        or db.scalar(select(func.count(Expense.id)).where(Expense.business_id == business_id,
                                                          Expense.status == "active"))
    )


def overview(db: Session, business_id: int, period: Period) -> OverviewOut:
    cur = compute_totals(db, business_id, period.start, period.end)
    prev = compute_totals(db, business_id, period.previous_start, period.previous_end)
    return OverviewOut(
        period=period_out(period),
        current=cur,
        previous=prev,
        changes=compute_changes(cur, prev),
        has_data=_has_activity(cur),
        has_any_data=has_any_data(db, business_id),
    )


# ---------------------------------------------------------------- trend
def sales_trend(db: Session, business_id: int, start: date, end: date, granularity: str = "day") -> SalesTrendOut:
    sales_by_day = {
        d: acc.money(v)
        for d, v in db.execute(
            select(SalesEntry.transaction_date, func.sum(SalesEntry.total_amount))
            .where(*_sales_filter(business_id, start, end))
            .group_by(SalesEntry.transaction_date)
        )
    }
    exp_by_day = {
        d: acc.money(v)
        for d, v in db.execute(
            select(Expense.transaction_date, func.sum(Expense.amount))
            .where(*_expense_filter(business_id, start, end))
            .group_by(Expense.transaction_date)
        )
    }
    days = [start + timedelta(days=i) for i in range((end - start).days + 1)]
    points: list[TrendPoint] = []
    if granularity == "week":
        buckets: dict[date, list[date]] = {}
        for d in days:
            buckets.setdefault(max(week_start(d), start), []).append(d)
        for b_start, b_days in buckets.items():
            points.append(TrendPoint(
                date=b_start,
                label=f"{b_start.strftime('%d %b')}",
                sales=acc.total_sales(sales_by_day.get(d, ZERO) for d in b_days),
                expenses=acc.total_expenses(exp_by_day.get(d, ZERO) for d in b_days),
            ))
    else:
        granularity = "day"
        for d in days:
            points.append(TrendPoint(date=d, label=d.strftime("%a %d") if len(days) <= 7 else d.strftime("%d %b"),
                                     sales=sales_by_day.get(d, ZERO), expenses=exp_by_day.get(d, ZERO)))
    return SalesTrendOut(granularity=granularity, points=points)


# ---------------------------------------------------------------- category / product revenue
def _category_rows_raw(db: Session, business_id: int, start: date, end: date) -> dict[int, tuple[str, Decimal, int]]:
    rows = db.execute(
        select(
            SalesEntryItem.category_id,
            ProductCategory.category_name,
            func.sum(SalesEntryItem.subtotal),
            func.sum(SalesEntryItem.quantity),
        )
        .join(SalesEntry, SalesEntry.id == SalesEntryItem.sales_entry_id)
        .join(ProductCategory, ProductCategory.id == SalesEntryItem.category_id)
        .where(*_sales_filter(business_id, start, end))
        .group_by(SalesEntryItem.category_id, ProductCategory.category_name)
    ).all()
    return {cid: (name, acc.money(rev), int(units)) for cid, name, rev, units in rows}


def revenue_by_category(db: Session, business_id: int, period: Period) -> RevenueByCategoryOut:
    cur = _category_rows_raw(db, business_id, period.start, period.end)
    prev = _category_rows_raw(db, business_id, period.previous_start, period.previous_end)
    names = {
        c.id: c.category_name
        for c in db.scalars(select(ProductCategory).where(ProductCategory.business_id == business_id,
                                                          ProductCategory.is_active.is_(True)))
    }
    ids = set(names) | set(cur)
    total = acc.total_sales(v[1] for v in cur.values())
    rows = []
    for cid in ids:
        name = cur[cid][0] if cid in cur else names[cid]
        revenue, units = (cur[cid][1], cur[cid][2]) if cid in cur else (ZERO, 0)
        prev_rev = prev[cid][1] if cid in prev else ZERO
        rows.append(CategoryRevenueRow(
            category_id=cid, category_name=name, revenue=revenue, units=units,
            percentage=acc.percentage(revenue, total), previous_revenue=prev_rev,
            change_pct=acc.percent_change(revenue, prev_rev)))
    rows.sort(key=lambda r: (-r.revenue, r.category_name))
    return RevenueByCategoryOut(period=period_out(period), total_revenue=total,
                                total_units=sum(r.units for r in rows), rows=rows)


def revenue_by_product(
    db: Session, business_id: int, period: Period, category_id: int | None = None, sort: str = "revenue_desc"
) -> RevenueByProductOut:
    raw = db.execute(
        select(
            SalesEntryItem.product_id,
            Product.product_name,
            SalesEntryItem.category_id,
            ProductCategory.category_name,
            func.sum(SalesEntryItem.subtotal),
            func.sum(SalesEntryItem.quantity),
        )
        .join(SalesEntry, SalesEntry.id == SalesEntryItem.sales_entry_id)
        .join(Product, Product.id == SalesEntryItem.product_id)
        .join(ProductCategory, ProductCategory.id == SalesEntryItem.category_id)
        .where(*_sales_filter(business_id, period.start, period.end))
        .group_by(SalesEntryItem.product_id, Product.product_name, SalesEntryItem.category_id,
                  ProductCategory.category_name)
    ).all()
    total = acc.total_sales(r[4] for r in raw)
    cat_totals: dict[int, Decimal] = {}
    for _, _, cid, _, rev, _ in raw:
        cat_totals[cid] = cat_totals.get(cid, ZERO) + acc.money(rev)

    entries = [(pid, pname, cid, cname, acc.money(rev), int(units)) for pid, pname, cid, cname, rev, units in raw]
    if category_id is not None:
        entries = [e for e in entries if e[2] == category_id]
    else:  # merge a product that was reclassified inside the period
        merged: dict[int, list] = {}
        for pid, pname, cid, cname, rev, units in entries:
            if pid in merged:
                m = merged[pid]
                if rev > m["best_rev"]:
                    m["cid"], m["cname"], m["best_rev"] = cid, cname, rev
                m["rev"] += rev
                m["units"] += units
            else:
                merged[pid] = {"pname": pname, "cid": cid, "cname": cname, "best_rev": rev, "rev": rev, "units": units}
        entries = [(pid, m["pname"], m["cid"], m["cname"], m["rev"], m["units"]) for pid, m in merged.items()]

    rows = [
        ProductRevenueRow(
            product_id=pid, product_name=pname, category_id=cid, category_name=cname, units=units, revenue=rev,
            pct_of_total=acc.percentage(rev, total),
            pct_of_category=acc.percentage(rev, cat_totals.get(cid, ZERO)),
        )
        for pid, pname, cid, cname, rev, units in entries
    ]
    keys = {
        "revenue_desc": lambda r: (-r.revenue, r.product_name),
        "revenue_asc": lambda r: (r.revenue, r.product_name),
        "units_desc": lambda r: (-r.units, r.product_name),
        "units_asc": lambda r: (r.units, r.product_name),
    }
    rows.sort(key=keys.get(sort, keys["revenue_desc"]))
    cat_name = None
    if category_id is not None:
        cat = db.get(ProductCategory, category_id)
        cat_name = cat.category_name if cat and cat.business_id == business_id else None
    return RevenueByProductOut(
        period=period_out(period), category_id=category_id, category_name=cat_name, total_revenue=total,
        category_revenue=cat_totals.get(category_id, ZERO) if category_id is not None else total, rows=rows)


# ---------------------------------------------------------------- expenses
def _expense_rows_raw(db: Session, business_id: int, start: date, end: date) -> dict[int, tuple[Decimal, int]]:
    rows = db.execute(
        select(Expense.category_id, func.sum(Expense.amount), func.count(Expense.id))
        .where(*_expense_filter(business_id, start, end))
        .group_by(Expense.category_id)
    ).all()
    return {cid: (acc.money(amt), int(n)) for cid, amt, n in rows}


def expenses_by_category(db: Session, business_id: int, period: Period) -> ExpensesByCategoryOut:
    cur = _expense_rows_raw(db, business_id, period.start, period.end)
    prev = _expense_rows_raw(db, business_id, period.previous_start, period.previous_end)
    cats = db.scalars(
        select(ExpenseCategory).where(ExpenseCategory.business_id == business_id)
        .order_by(ExpenseCategory.sort_order, ExpenseCategory.id)
    ).all()
    total = acc.total_expenses(v[0] for v in cur.values())
    rows = []
    for c in cats:
        amount, count = cur.get(c.id, (ZERO, 0))
        prev_amt = prev.get(c.id, (ZERO, 0))[0]
        rows.append(ExpenseCategoryRow(
            category_id=c.id, category_name=c.category_name, amount=amount, count=count,
            percentage=acc.percentage(amount, total), previous_amount=prev_amt,
            change_pct=acc.percent_change(amount, prev_amt)))
    return ExpensesByCategoryOut(period=period_out(period), total_expenses=total, rows=rows)


# ---------------------------------------------------------------- weekly / monthly summaries
def _summary(db: Session, business_id: int, period: Period) -> SummaryOut:
    cur = compute_totals(db, business_id, period.start, period.end)
    prev = compute_totals(db, business_id, period.previous_start, period.previous_end)
    trend = sales_trend(db, business_id, period.start, period.end, "day").points
    best_sales = max((p for p in trend if p.sales > 0), key=lambda p: p.sales, default=None)
    best_exp = max((p for p in trend if p.expenses > 0), key=lambda p: p.expenses, default=None)
    cats = revenue_by_category(db, business_id, period)
    prods = revenue_by_product(db, business_id, period)
    exps = expenses_by_category(db, business_id, period)
    return SummaryOut(
        period=period_out(period),
        current=cur,
        previous=prev,
        changes=compute_changes(cur, prev),
        best_sales_day=DayValue(date=best_sales.date, amount=best_sales.sales) if best_sales else None,
        highest_expense_day=DayValue(date=best_exp.date, amount=best_exp.expenses) if best_exp else None,
        top_category=next((r for r in cats.rows if r.revenue > 0), None),
        top_product=next((r for r in prods.rows if r.revenue > 0), None),
        category_revenue=cats.rows,
        products=prods.rows,
        expense_breakdown=exps.rows,
        trend=trend,
        has_data=_has_activity(cur),
    )


def weekly_summary(db: Session, business_id: int, any_day: date) -> SummaryOut:
    start = week_start(any_day)
    end = start + timedelta(days=6)
    period = Period("week", start, end, start - timedelta(days=7), end - timedelta(days=7))
    return _summary(db, business_id, period)


def monthly_summary(db: Session, business_id: int, year: int, month: int) -> SummaryOut:
    start, end = month_bounds(year, month)
    py, pm = shift_month(year, month, -1)
    ps, pe = month_bounds(py, pm)
    return _summary(db, business_id, Period("month", start, end, ps, pe))
