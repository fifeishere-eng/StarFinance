"""Daily activity: atomic, idempotent combined submission and daily status."""
from datetime import date, datetime, timezone

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.errors import bad_request, conflict
from app.models import Business, DailyStatus, Expense, SalesEntry, User
from app.schemas import DailyActivityOut, DailySubmitIn, DailySubmitOut
from app.services import accounting as acc
from app.services import expenses as expense_svc
from app.services import sales as sales_svc
from app.services.audit import log_audit
from app.services.periods import business_today


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _sales_key(key: str) -> str:
    return f"{key}:sales"


def _expense_key(key: str, i: int) -> str:
    return f"{key}:exp:{i}"


def _set_status(db: Session, user: User, business_id: int, d: date, status: str) -> None:
    row = db.scalar(select(DailyStatus).where(DailyStatus.business_id == business_id,
                                              DailyStatus.transaction_date == d))
    if row is None:
        row = DailyStatus(business_id=business_id, transaction_date=d)
        db.add(row)
    row.status, row.confirmed_by, row.confirmed_at = status, user.id, _now()


def _build_response(
    d: date, sale: SalesEntry | None, expenses: list[Expense], duplicate: bool
) -> DailySubmitOut:
    total_sales = sale.total_amount if sale else acc.ZERO
    received = sale.amount_received if sale else acc.ZERO
    out_amt = sale.outstanding_amount if sale else acc.ZERO
    total_exp = acc.total_expenses(e.amount for e in expenses)
    return DailySubmitOut(
        transaction_date=d,
        duplicate=duplicate,
        sales_entry=sales_svc.sale_out(sale) if sale else None,
        expenses=[expense_svc.expense_out(e) for e in expenses],
        total_sales=total_sales,
        total_expenses=total_exp,
        amount_received=received,
        outstanding_sales=out_amt,
        sales_less_expenses=acc.sales_less_expenses(total_sales, total_exp),
    )


def _existing(db: Session, business_id: int, key: str, n_expenses: int) -> DailySubmitOut | None:
    sale = sales_svc.find_by_key(db, business_id, _sales_key(key))
    expenses = list(
        db.scalars(
            select(Expense)
            .where(Expense.business_id == business_id, Expense.idempotency_key.like(f"{key}:exp:%"))
            .order_by(Expense.id)
        )
    )
    if sale is None and not expenses:
        return None
    d = sale.transaction_date if sale else expenses[0].transaction_date
    return _build_response(d, sale, expenses, duplicate=True)


def submit_daily(db: Session, user: User, business: Business, data: DailySubmitIn) -> DailySubmitOut:
    """Persist sales + payments + expenses in ONE transaction.

    Idempotent: the client's key tags every created row; a retry (double tap, network
    retry, concurrent request) returns the originally saved records instead of duplicating.
    """
    if data.sales is None and not data.expenses:
        raise bad_request("nothing_to_record", "Add at least one sale or expense, or confirm there was no activity.")

    prior = _existing(db, business.id, data.idempotency_key, len(data.expenses))
    if prior:
        return prior

    d = sales_svc.resolve_date(business, data.transaction_date)
    try:
        sale = None
        if data.sales is not None:
            sale = sales_svc.create_sale(
                db, user, business,
                transaction_date=d,
                items=data.sales.items,
                payments=data.sales.payments,
                payment_recorded=data.sales.payment_recorded,
                expected_total=data.sales.expected_total,
                notes=data.sales.notes,
                idempotency_key=_sales_key(data.idempotency_key),
            )
        created: list[Expense] = []
        for i, e in enumerate(data.expenses):
            created.append(
                expense_svc.create_expense(
                    db, user, business,
                    category_id=e.category_id,
                    amount=e.amount,
                    description=e.description,
                    payment_method=e.payment_method,
                    transaction_date=d,
                    idempotency_key=_expense_key(data.idempotency_key, i),
                )
            )
        _set_status(db, user, business.id, d, "submitted")
        db.commit()
    except IntegrityError:
        # A concurrent request with the same key won the race.
        db.rollback()
        prior = _existing(db, business.id, data.idempotency_key, len(data.expenses))
        if prior:
            return prior
        raise
    except Exception:
        db.rollback()
        raise

    sale = sales_svc.get_sale(db, business.id, sale.id) if sale else None
    created = [expense_svc.get_expense(db, business.id, e.id) for e in created]
    return _build_response(d, sale, created, duplicate=False)


def get_daily_activity(db: Session, business: Business, d: date | None) -> DailyActivityOut:
    d = d or business_today(business)
    sales_count = db.scalar(
        select(func.count(SalesEntry.id)).where(
            SalesEntry.business_id == business.id, SalesEntry.transaction_date == d, SalesEntry.status == "active")
    ) or 0
    expense_count = db.scalar(
        select(func.count(Expense.id)).where(
            Expense.business_id == business.id, Expense.transaction_date == d, Expense.status == "active")
    ) or 0
    row = db.scalar(select(DailyStatus).where(DailyStatus.business_id == business.id,
                                              DailyStatus.transaction_date == d))
    if sales_count or expense_count:
        status = "submitted"
    elif row is not None and row.status == "no_activity":
        status = "no_activity"
    else:
        status = "pending"
    return DailyActivityOut(
        transaction_date=d,
        status=status,
        sales_count=sales_count,
        expense_count=expense_count,
        confirmed_at=row.confirmed_at if row else None,
    )


def confirm_no_activity(db: Session, user: User, business: Business, d: date | None) -> DailyActivityOut:
    d = sales_svc.resolve_date(business, d)
    current = get_daily_activity(db, business, d)
    if current.sales_count or current.expense_count:
        raise conflict("day_has_activity", "This day already has recorded sales or expenses.")
    _set_status(db, user, business.id, d, "no_activity")
    log_audit(db, user, business.id, "daily_status", 0, "no_activity", None, {"transaction_date": d})
    db.commit()
    return get_daily_activity(db, business, d)
