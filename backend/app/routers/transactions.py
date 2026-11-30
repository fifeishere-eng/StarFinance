"""Sales, payments, expenses, daily activity and audit logs."""
from datetime import date
from typing import Literal

from fastapi import APIRouter, Query, Response
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.deps import CurrentBusiness, CurrentUser, DbSession
from app.models import AuditLog, Business, Expense, Payment, Product, ProductCategory, SalesEntry, User
from app.schemas import (
    AuditLogOut,
    ConfirmNoActivityIn,
    DailyActivityOut,
    DailySubmitIn,
    DailySubmitOut,
    ExpenseCreate,
    ExpenseOut,
    ExpenseUpdate,
    Page,
    PaymentIn,
    PaymentOut,
    SaleCreate,
    SaleOut,
    SaleUpdate,
    VoidIn,
)
from app.services import daily as daily_svc
from app.services import expenses as expense_svc
from app.services import sales as sales_svc

router = APIRouter(tags=["transactions"])

PageParam = Query(default=1, ge=1)
PageSizeParam = Query(default=20, ge=1, le=100)


# ------------------------------------------------------------------ sales
@router.get("/sales", response_model=Page[SaleOut])
def list_sales(
    user: CurrentUser,
    db: DbSession,
    start: date | None = None,
    end: date | None = None,
    status: Literal["active", "voided"] | None = None,
    product_id: int | None = None,
    category_id: int | None = None,
    payment_method: Literal["cash", "bank_transfer", "pos"] | None = None,
    payment_status: Literal["paid", "partial", "unpaid", "unrecorded"] | None = None,
    page: int = PageParam,
    page_size: int = PageSizeParam,
):
    rows, total = sales_svc.list_sales(
        db, user.business_id, start=start, end=end, status=status, product_id=product_id,
        category_id=category_id, payment_method=payment_method, payment_status_filter=payment_status,
        page=page, page_size=page_size)
    return Page(items=[sales_svc.sale_out(s) for s in rows], total=total, page=page, page_size=page_size)


@router.post("/sales", response_model=SaleOut, status_code=201)
def create_sale(data: SaleCreate, user: CurrentUser, business: CurrentBusiness, db: DbSession, response: Response):
    if data.idempotency_key:
        existing = sales_svc.find_by_key(db, business.id, data.idempotency_key)
        if existing:
            response.status_code = 200
            return sales_svc.sale_out(existing)
    try:
        sale = sales_svc.create_sale(
            db, user, business, transaction_date=data.transaction_date, items=data.items, payments=data.payments,
            payment_recorded=data.payment_recorded, expected_total=data.expected_total, notes=data.notes,
            idempotency_key=data.idempotency_key)
        db.commit()
    except IntegrityError:
        db.rollback()
        existing = sales_svc.find_by_key(db, business.id, data.idempotency_key) if data.idempotency_key else None
        if existing:
            response.status_code = 200
            return sales_svc.sale_out(existing)
        raise
    return sales_svc.sale_out(sales_svc.get_sale(db, business.id, sale.id))


@router.get("/sales/{sale_id}", response_model=SaleOut)
def get_sale(sale_id: int, user: CurrentUser, db: DbSession):
    return sales_svc.sale_out(sales_svc.get_sale(db, user.business_id, sale_id))


@router.patch("/sales/{sale_id}", response_model=SaleOut)
def update_sale(sale_id: int, data: SaleUpdate, user: CurrentUser, business: CurrentBusiness, db: DbSession):
    return sales_svc.sale_out(sales_svc.update_sale(db, user, business, sale_id, data))


@router.post("/sales/{sale_id}/void", response_model=SaleOut)
def void_sale(sale_id: int, user: CurrentUser, business: CurrentBusiness, db: DbSession, data: VoidIn | None = None):
    return sales_svc.sale_out(sales_svc.void_sale(db, user, business, sale_id, data.reason if data else None))


# ------------------------------------------------------------------ payments
@router.get("/sales/{sale_id}/payments", response_model=list[PaymentOut])
def list_payments(sale_id: int, user: CurrentUser, db: DbSession):
    sale = sales_svc.get_sale(db, user.business_id, sale_id)
    return [PaymentOut.model_validate(p) for p in sale.payments]


@router.post("/sales/{sale_id}/payments", response_model=SaleOut, status_code=201)
def add_payment(sale_id: int, data: PaymentIn, user: CurrentUser, business: CurrentBusiness, db: DbSession):
    return sales_svc.sale_out(sales_svc.add_payment(db, user, business, sale_id, data))


@router.post("/sales/{sale_id}/payments/{payment_id}/void", response_model=SaleOut)
def void_payment(sale_id: int, payment_id: int, user: CurrentUser, business: CurrentBusiness, db: DbSession,
                 data: VoidIn | None = None):
    return sales_svc.sale_out(
        sales_svc.void_payment(db, user, business, sale_id, payment_id, data.reason if data else None))


# ------------------------------------------------------------------ expenses
@router.get("/expenses", response_model=Page[ExpenseOut])
def list_expenses(
    user: CurrentUser,
    db: DbSession,
    start: date | None = None,
    end: date | None = None,
    status: Literal["active", "voided"] | None = None,
    category_id: int | None = None,
    payment_method: Literal["cash", "bank_transfer", "pos", "other"] | None = None,
    page: int = PageParam,
    page_size: int = PageSizeParam,
):
    rows, total = expense_svc.list_expenses(
        db, user.business_id, start=start, end=end, status=status, category_id=category_id,
        payment_method=payment_method, page=page, page_size=page_size)
    return Page(items=[expense_svc.expense_out(e) for e in rows], total=total, page=page, page_size=page_size)


@router.post("/expenses", response_model=ExpenseOut, status_code=201)
def create_expense(data: ExpenseCreate, user: CurrentUser, business: CurrentBusiness, db: DbSession,
                   response: Response):
    if data.idempotency_key:
        existing = expense_svc.find_by_key(db, business.id, data.idempotency_key)
        if existing:
            response.status_code = 200
            return expense_svc.expense_out(expense_svc.get_expense(db, business.id, existing.id))
    try:
        e = expense_svc.create_expense(
            db, user, business, category_id=data.category_id, amount=data.amount, description=data.description,
            payment_method=data.payment_method, transaction_date=data.transaction_date,
            idempotency_key=data.idempotency_key)
        db.commit()
    except IntegrityError:
        db.rollback()
        existing = expense_svc.find_by_key(db, business.id, data.idempotency_key) if data.idempotency_key else None
        if existing:
            response.status_code = 200
            return expense_svc.expense_out(expense_svc.get_expense(db, business.id, existing.id))
        raise
    return expense_svc.expense_out(expense_svc.get_expense(db, business.id, e.id))


@router.get("/expenses/{expense_id}", response_model=ExpenseOut)
def get_expense(expense_id: int, user: CurrentUser, db: DbSession):
    return expense_svc.expense_out(expense_svc.get_expense(db, user.business_id, expense_id))


@router.patch("/expenses/{expense_id}", response_model=ExpenseOut)
def update_expense(expense_id: int, data: ExpenseUpdate, user: CurrentUser, business: CurrentBusiness,
                   db: DbSession):
    return expense_svc.expense_out(expense_svc.update_expense(db, user, business, expense_id, data))


@router.post("/expenses/{expense_id}/void", response_model=ExpenseOut)
def void_expense(expense_id: int, user: CurrentUser, business: CurrentBusiness, db: DbSession,
                 data: VoidIn | None = None):
    return expense_svc.expense_out(
        expense_svc.void_expense(db, user, business, expense_id, data.reason if data else None))


# ------------------------------------------------------------------ daily activity
@router.get("/daily-activity", response_model=DailyActivityOut)
def daily_activity(user: CurrentUser, business: CurrentBusiness, db: DbSession, date: date | None = None):
    return daily_svc.get_daily_activity(db, business, date)


@router.post("/daily-activity/submit", response_model=DailySubmitOut)
def submit_daily(data: DailySubmitIn, user: CurrentUser, business: CurrentBusiness, db: DbSession):
    return daily_svc.submit_daily(db, user, business, data)


@router.post("/daily-activity/confirm-no-activity", response_model=DailyActivityOut)
def confirm_no_activity(data: ConfirmNoActivityIn, user: CurrentUser, business: CurrentBusiness, db: DbSession):
    return daily_svc.confirm_no_activity(db, user, business, data.transaction_date)


# ------------------------------------------------------------------ audit
def _resolve_audit_labels(db: DbSession, business_id: int, logs: list[AuditLog]) -> dict[tuple[str, int], str]:
    """Batch-resolve human-readable entity labels for audit rows without modifying stored audit history."""
    by_type: dict[str, set[int]] = {}
    for log in logs:
        if log.entity_id:
            by_type.setdefault(log.entity_type, set()).add(log.entity_id)

    labels: dict[tuple[str, int], str] = {}
    if ids := by_type.get("product"):
        for pid, name in db.execute(
            select(Product.id, Product.product_name).where(Product.business_id == business_id, Product.id.in_(ids))
        ):
            labels[("product", pid)] = name
    if ids := by_type.get("product_category"):
        for cid, name in db.execute(
            select(ProductCategory.id, ProductCategory.category_name).where(
                ProductCategory.business_id == business_id, ProductCategory.id.in_(ids)
            )
        ):
            labels[("product_category", cid)] = name
    if ids := by_type.get("expense"):
        for eid, cat_name in db.execute(
            select(Expense.id, Expense.category_name_snapshot).where(
                Expense.business_id == business_id, Expense.id.in_(ids)
            )
        ):
            labels[("expense", eid)] = f"{cat_name} Expense"
    if ids := by_type.get("sales_entry"):
        for sid, tx_date in db.execute(
            select(SalesEntry.id, SalesEntry.transaction_date).where(
                SalesEntry.business_id == business_id, SalesEntry.id.in_(ids)
            )
        ):
            labels[("sales_entry", sid)] = f"Sale ({tx_date.strftime('%d %b %Y')})"
    if ids := by_type.get("payment"):
        method_names = {"cash": "Cash", "bank_transfer": "Bank Transfer", "pos": "POS"}
        for pid, method in db.execute(
            select(Payment.id, Payment.payment_method).where(Payment.business_id == business_id, Payment.id.in_(ids))
        ):
            labels[("payment", pid)] = f"{method_names.get(method, method)} Payment"
    if ids := by_type.get("business"):
        for bid, name in db.execute(select(Business.id, Business.name).where(Business.id.in_(ids))):
            labels[("business", bid)] = name
    if ids := by_type.get("user"):
        for uid, name in db.execute(
            select(User.id, User.name).where(User.business_id == business_id, User.id.in_(ids))
        ):
            labels[("user", uid)] = name
    return labels


def _fallback_label(log: AuditLog) -> str | None:
    snap = log.new_value or log.previous_value or {}
    if isinstance(snap, dict):
        for key in ("product_name", "category_name", "category", "name"):
            val = snap.get(key)
            if isinstance(val, str) and val.strip():
                return f"{val} Expense" if log.entity_type == "expense" and key == "category" else val
    if log.entity_type == "daily_status":
        return "Daily Activity"
    return None


@router.get("/audit-logs", response_model=list[AuditLogOut])
def audit_logs(
    user: CurrentUser,
    db: DbSession,
    entity_type: str | None = Query(default=None, max_length=40),
    entity_id: int | None = None,
    limit: int = Query(default=50, ge=1, le=200),
):
    q = select(AuditLog, User.name).outerjoin(User, User.id == AuditLog.user_id).where(
        AuditLog.business_id == user.business_id)
    if entity_type:
        q = q.where(AuditLog.entity_type == entity_type)
    if entity_id is not None:
        q = q.where(AuditLog.entity_id == entity_id)
    rows = db.execute(q.order_by(AuditLog.id.desc()).limit(limit)).all()
    labels = _resolve_audit_labels(db, user.business_id, [log for log, _ in rows])
    result = []
    for log, name in rows:
        out = AuditLogOut.model_validate(log)
        out.user_name = name
        out.entity_label = labels.get((log.entity_type, log.entity_id)) or _fallback_label(log)
        result.append(out)
    return result
