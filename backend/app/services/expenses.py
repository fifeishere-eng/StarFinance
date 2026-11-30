"""Expense recording, correction and voiding."""
from datetime import date, datetime, timezone
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.errors import bad_request, conflict, not_found
from app.models import Business, Expense, ExpenseCategory, User
from app.schemas import ExpenseOut, ExpenseUpdate
from app.services import accounting as acc
from app.services.audit import log_audit
from app.services.sales import resolve_date


def _now() -> datetime:
    return datetime.now(timezone.utc)


def get_expense_category(db: Session, business_id: int, category_id: int) -> ExpenseCategory:
    cat = db.scalar(
        select(ExpenseCategory).where(ExpenseCategory.id == category_id, ExpenseCategory.business_id == business_id)
    )
    if cat is None or not cat.is_active:
        raise bad_request("invalid_category", "Please select an expense category.")
    return cat


def get_expense(db: Session, business_id: int, expense_id: int) -> Expense:
    e = db.scalar(
        select(Expense)
        .options(selectinload(Expense.creator))
        .where(Expense.id == expense_id, Expense.business_id == business_id)
    )
    if e is None:
        raise not_found("Expense")
    return e


def find_by_key(db: Session, business_id: int, key: str) -> Expense | None:
    return db.scalar(select(Expense).where(Expense.business_id == business_id, Expense.idempotency_key == key))


def expense_out(e: Expense) -> ExpenseOut:
    out = ExpenseOut.model_validate(e)
    out.created_by_name = e.creator.name if e.creator else None
    return out


def expense_snapshot(e: Expense) -> dict:
    return {
        "category": e.category_name_snapshot,
        "category_id": e.category_id,
        "amount": e.amount,
        "description": e.description,
        "payment_method": e.payment_method,
        "transaction_date": e.transaction_date,
        "status": e.status,
    }


def create_expense(
    db: Session,
    user: User,
    business: Business,
    *,
    category_id: int,
    amount: Decimal,
    description: str | None,
    payment_method: str | None,
    transaction_date: date | None,
    idempotency_key: str | None = None,
) -> Expense:
    """Build and flush an expense. Does NOT commit (so it can join an atomic submission)."""
    cat = get_expense_category(db, business.id, category_id)
    expense = Expense(
        business_id=business.id,
        category_id=cat.id,
        category_name_snapshot=cat.category_name,
        amount=acc.money(amount),
        description=description,
        payment_method=payment_method,
        transaction_date=resolve_date(business, transaction_date),
        idempotency_key=idempotency_key,
        created_by=user.id,
    )
    db.add(expense)
    db.flush()
    log_audit(db, user, business.id, "expense", expense.id, "create", None, expense_snapshot(expense))
    return expense


def list_expenses(
    db: Session,
    business_id: int,
    *,
    start: date | None = None,
    end: date | None = None,
    status: str | None = None,
    category_id: int | None = None,
    payment_method: str | None = None,
    page: int = 1,
    page_size: int = 20,
) -> tuple[list[Expense], int]:
    conds = [Expense.business_id == business_id]
    if start:
        conds.append(Expense.transaction_date >= start)
    if end:
        conds.append(Expense.transaction_date <= end)
    if status:
        conds.append(Expense.status == status)
    if category_id:
        conds.append(Expense.category_id == category_id)
    if payment_method:
        conds.append(Expense.payment_method == payment_method)
    total = db.scalar(select(func.count(Expense.id)).where(*conds)) or 0
    rows = db.scalars(
        select(Expense)
        .options(selectinload(Expense.creator))
        .where(*conds)
        .order_by(Expense.transaction_date.desc(), Expense.id.desc())
        .limit(page_size)
        .offset((page - 1) * page_size)
    ).all()
    return list(rows), total


def update_expense(db: Session, user: User, business: Business, expense_id: int, data: ExpenseUpdate) -> Expense:
    expense = get_expense(db, business.id, expense_id)
    if expense.status != "active":
        raise conflict("expense_voided", "A voided expense cannot be edited.")
    before = expense_snapshot(expense)
    fields = data.model_dump(exclude_unset=True)
    if fields.get("category_id") and fields["category_id"] != expense.category_id:
        cat = get_expense_category(db, business.id, fields["category_id"])
        expense.category_id, expense.category_name_snapshot = cat.id, cat.category_name
    if fields.get("amount") is not None:
        expense.amount = acc.money(fields["amount"])
    if "description" in fields:
        expense.description = fields["description"]
    if "payment_method" in fields:
        expense.payment_method = fields["payment_method"]
    if fields.get("transaction_date"):
        expense.transaction_date = resolve_date(business, fields["transaction_date"])
    db.flush()
    after = expense_snapshot(expense)
    if before != after:
        log_audit(db, user, business.id, "expense", expense.id, "update", before, after, data.reason)
    db.commit()
    return get_expense(db, business.id, expense.id)


def void_expense(db: Session, user: User, business: Business, expense_id: int, reason: str | None) -> Expense:
    expense = get_expense(db, business.id, expense_id)
    if expense.status == "voided":
        raise conflict("already_voided", "This expense has already been voided.")
    before = expense_snapshot(expense)
    expense.status = "voided"
    expense.voided_at, expense.voided_by, expense.void_reason = _now(), user.id, reason
    db.flush()
    log_audit(db, user, business.id, "expense", expense.id, "void", before, {"status": "voided"}, reason)
    db.commit()
    return get_expense(db, business.id, expense.id)
