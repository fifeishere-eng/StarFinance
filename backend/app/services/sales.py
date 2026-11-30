"""Sales entries, items, payments, corrections and voiding."""
from datetime import date, datetime, timezone
from decimal import Decimal

from sqlalchemy import exists, func, select
from sqlalchemy.orm import Session, selectinload

from app.errors import bad_request, conflict, not_found
from app.models import Business, Payment, Product, SalesEntry, SalesEntryItem, User
from app.schemas import (
    PaymentIn,
    PaymentOut,
    SaleItemIn,
    SaleItemOut,
    SaleItemUpdate,
    SaleOut,
    SaleUpdate,
)
from app.services import accounting as acc
from app.services.audit import log_audit
from app.services.periods import business_today


def _now() -> datetime:
    return datetime.now(timezone.utc)


# ---------------------------------------------------------------- validation helpers
def resolve_date(business: Business, d: date | None) -> date:
    today = business_today(business)
    d = d or today
    if d > today:
        raise bad_request("future_date", "Transactions cannot be dated in the future.")
    return d


def _sellable_product(db: Session, business_id: int, product_id: int) -> Product:
    p = db.scalar(
        select(Product)
        .options(selectinload(Product.category))
        .where(Product.id == product_id, Product.business_id == business_id)
    )
    if p is None:
        raise bad_request("product_not_found", "One of the selected products no longer exists.")
    if not p.is_active or not p.category.is_active:
        raise bad_request("product_unavailable", f"{p.product_name} is archived and cannot be sold.")
    if p.is_placeholder_price:
        raise bad_request(
            "price_not_confirmed",
            f"Confirm the price of {p.product_name} in Products before recording sales.",
            {"product_id": p.id},
        )
    return p


def _new_item(product: Product, quantity: int) -> SalesEntryItem:
    return SalesEntryItem(
        product_id=product.id,
        category_id=product.category_id,
        product_name_snapshot=product.product_name,
        category_name_snapshot=product.category.category_name,
        quantity=quantity,
        unit_price_snapshot=product.selling_price,
        subtotal=acc.line_subtotal(quantity, product.selling_price),
    )


def _merge_quantities(items: list[SaleItemIn]) -> dict[int, int]:
    merged: dict[int, int] = {}
    for it in items:
        merged[it.product_id] = merged.get(it.product_id, 0) + it.quantity
    return merged


def recompute_totals(sale: SalesEntry) -> None:
    sale.total_amount = acc.total_sales(i.subtotal for i in sale.items)
    sale.amount_received = acc.total_received(p.amount for p in sale.payments if p.status == "active")
    sale.outstanding_amount = acc.outstanding(sale.total_amount, sale.amount_received)


# ---------------------------------------------------------------- queries
def get_sale(db: Session, business_id: int, sale_id: int) -> SalesEntry:
    sale = db.scalar(
        select(SalesEntry)
        .options(selectinload(SalesEntry.items), selectinload(SalesEntry.payments), selectinload(SalesEntry.creator))
        .where(SalesEntry.id == sale_id, SalesEntry.business_id == business_id)
    )
    if sale is None:
        raise not_found("Sale")
    return sale


def find_by_key(db: Session, business_id: int, key: str) -> SalesEntry | None:
    return db.scalar(
        select(SalesEntry)
        .options(selectinload(SalesEntry.items), selectinload(SalesEntry.payments), selectinload(SalesEntry.creator))
        .where(SalesEntry.business_id == business_id, SalesEntry.idempotency_key == key)
    )


def payment_status(sale: SalesEntry) -> str:
    if sale.total_amount > 0 and sale.outstanding_amount == 0:
        return "paid"
    if sale.amount_received > 0:
        return "partial"
    return "unpaid" if sale.payment_recorded else "unrecorded"


def sale_out(sale: SalesEntry) -> SaleOut:
    methods = sorted({p.payment_method for p in sale.payments if p.status == "active"})
    return SaleOut(
        id=sale.id,
        transaction_date=sale.transaction_date,
        total_amount=sale.total_amount,
        amount_received=sale.amount_received,
        outstanding_amount=sale.outstanding_amount,
        payment_status=payment_status(sale),
        payment_methods=methods,
        status=sale.status,
        notes=sale.notes,
        item_count=len(sale.items),
        unit_count=sum(i.quantity for i in sale.items),
        items=[SaleItemOut.model_validate(i) for i in sale.items],
        payments=[PaymentOut.model_validate(p) for p in sale.payments],
        created_at=sale.created_at,
        created_by_name=sale.creator.name if sale.creator else None,
        voided_at=sale.voided_at,
        void_reason=sale.void_reason,
    )


def list_sales(
    db: Session,
    business_id: int,
    *,
    start: date | None = None,
    end: date | None = None,
    status: str | None = None,
    product_id: int | None = None,
    category_id: int | None = None,
    payment_method: str | None = None,
    payment_status_filter: str | None = None,
    page: int = 1,
    page_size: int = 20,
) -> tuple[list[SalesEntry], int]:
    conds = [SalesEntry.business_id == business_id]
    if start:
        conds.append(SalesEntry.transaction_date >= start)
    if end:
        conds.append(SalesEntry.transaction_date <= end)
    if status:
        conds.append(SalesEntry.status == status)
    if product_id:
        conds.append(exists().where(SalesEntryItem.sales_entry_id == SalesEntry.id, SalesEntryItem.product_id == product_id))
    if category_id:
        conds.append(exists().where(SalesEntryItem.sales_entry_id == SalesEntry.id, SalesEntryItem.category_id == category_id))
    if payment_method:
        conds.append(exists().where(Payment.sales_entry_id == SalesEntry.id, Payment.payment_method == payment_method,
                                    Payment.status == "active"))
    if payment_status_filter == "paid":
        conds.append(SalesEntry.outstanding_amount == 0)
    elif payment_status_filter == "partial":
        conds.append((SalesEntry.amount_received > 0) & (SalesEntry.outstanding_amount > 0))
    elif payment_status_filter == "unpaid":
        conds.append((SalesEntry.amount_received == 0) & SalesEntry.payment_recorded.is_(True))
    elif payment_status_filter == "unrecorded":
        conds.append((SalesEntry.amount_received == 0) & SalesEntry.payment_recorded.is_(False))
    total = db.scalar(select(func.count(SalesEntry.id)).where(*conds)) or 0
    rows = db.scalars(
        select(SalesEntry)
        .options(selectinload(SalesEntry.items), selectinload(SalesEntry.payments), selectinload(SalesEntry.creator))
        .where(*conds)
        .order_by(SalesEntry.transaction_date.desc(), SalesEntry.id.desc())
        .limit(page_size)
        .offset((page - 1) * page_size)
    ).all()
    return list(rows), total


def sale_snapshot(sale: SalesEntry) -> dict:
    return {
        "transaction_date": sale.transaction_date,
        "total_amount": sale.total_amount,
        "amount_received": sale.amount_received,
        "outstanding_amount": sale.outstanding_amount,
        "status": sale.status,
        "notes": sale.notes,
        "items": [
            {
                "id": i.id,
                "product": i.product_name_snapshot,
                "category": i.category_name_snapshot,
                "quantity": i.quantity,
                "unit_price": i.unit_price_snapshot,
                "subtotal": i.subtotal,
            }
            for i in sale.items
        ],
    }


# ---------------------------------------------------------------- create
def create_sale(
    db: Session,
    user: User,
    business: Business,
    *,
    transaction_date: date | None,
    items: list[SaleItemIn],
    payments: list[PaymentIn],
    payment_recorded: bool | None,
    expected_total: Decimal | None = None,
    notes: str | None = None,
    idempotency_key: str | None = None,
) -> SalesEntry:
    """Build and flush a sale. Does NOT commit, so it can join a larger atomic submission.
    All totals are calculated here from catalogue prices; client-sent totals are never trusted."""
    sale_date = resolve_date(business, transaction_date)
    quantities = _merge_quantities(items)
    sale = SalesEntry(
        business_id=business.id,
        transaction_date=sale_date,
        notes=notes,
        idempotency_key=idempotency_key,
        created_by=user.id,
        total_amount=Decimal("0"),
        amount_received=Decimal("0"),
        outstanding_amount=Decimal("0"),
    )
    for product_id, qty in quantities.items():
        product = _sellable_product(db, business.id, product_id)
        sale.items.append(_new_item(product, qty))
    sale.total_amount = acc.total_sales(i.subtotal for i in sale.items)

    if expected_total is not None and acc.money(expected_total) != sale.total_amount:
        raise conflict(
            "total_mismatch",
            "Product prices changed while you were recording this sale. Please review the new total.",
            {"calculated_total": str(sale.total_amount)},
        )

    today = business_today(business)
    paid = Decimal("0")
    for p in payments:
        received_on = p.received_on or sale_date
        if received_on > today:
            raise bad_request("future_date", "A payment cannot be dated in the future.")
        paid += p.amount
        sale.payments.append(
            Payment(
                business_id=business.id,
                payment_method=p.payment_method,
                amount=acc.money(p.amount),
                received_on=received_on,
                status="active",
                created_by=user.id,
            )
        )
    if acc.money(paid) > sale.total_amount:
        raise bad_request(
            "payment_exceeds_total",
            "Payments cannot exceed the total sale amount. Please correct the payment amounts.",
            {"total": str(sale.total_amount), "payments": str(acc.money(paid))},
        )
    sale.payment_recorded = bool(payments) if payment_recorded is None else (payment_recorded or bool(payments))
    sale.amount_received = acc.total_received(p.amount for p in sale.payments)
    sale.outstanding_amount = acc.outstanding(sale.total_amount, sale.amount_received)

    db.add(sale)
    db.flush()
    log_audit(db, user, business.id, "sales_entry", sale.id, "create", None, sale_snapshot(sale))
    return sale


# ---------------------------------------------------------------- payments
def add_payment(db: Session, user: User, business: Business, sale_id: int, data: PaymentIn) -> SalesEntry:
    sale = get_sale(db, business.id, sale_id)
    if sale.status != "active":
        raise conflict("sale_voided", "Payments cannot be added to a voided sale.")
    if data.amount > sale.outstanding_amount:
        raise bad_request(
            "payment_exceeds_outstanding",
            "The payment is more than the outstanding balance. Please correct the amount.",
            {"outstanding": str(sale.outstanding_amount)},
        )
    received_on = data.received_on or business_today(business)
    if received_on > business_today(business):
        raise bad_request("future_date", "A payment cannot be dated in the future.")
    before = {"amount_received": sale.amount_received, "outstanding_amount": sale.outstanding_amount}
    payment = Payment(
        business_id=business.id,
        sales_entry_id=sale.id,
        payment_method=data.payment_method,
        amount=acc.money(data.amount),
        received_on=received_on,
        status="active",
        created_by=user.id,
    )
    sale.payments.append(payment)
    sale.payment_recorded = True
    db.flush()
    recompute_totals(sale)
    log_audit(db, user, business.id, "payment", payment.id, "create", before,
              {"sales_entry_id": sale.id, "amount": payment.amount, "payment_method": payment.payment_method,
               "received_on": payment.received_on, "amount_received": sale.amount_received,
               "outstanding_amount": sale.outstanding_amount})
    db.commit()
    return get_sale(db, business.id, sale.id)


def void_payment(db: Session, user: User, business: Business, sale_id: int, payment_id: int,
                 reason: str | None) -> SalesEntry:
    sale = get_sale(db, business.id, sale_id)
    payment = next((p for p in sale.payments if p.id == payment_id), None)
    if payment is None:
        raise not_found("Payment")
    if payment.status == "voided":
        raise conflict("already_voided", "This payment has already been voided.")
    before = {"amount": payment.amount, "status": payment.status, "amount_received": sale.amount_received,
              "outstanding_amount": sale.outstanding_amount}
    payment.status, payment.voided_at = "voided", _now()
    recompute_totals(sale)
    db.flush()
    log_audit(db, user, business.id, "payment", payment.id, "void", before,
              {"status": "voided", "amount_received": sale.amount_received,
               "outstanding_amount": sale.outstanding_amount}, reason)
    db.commit()
    return get_sale(db, business.id, sale.id)


# ---------------------------------------------------------------- correction / void
def update_sale(db: Session, user: User, business: Business, sale_id: int, data: SaleUpdate) -> SalesEntry:
    sale = get_sale(db, business.id, sale_id)
    if sale.status != "active":
        raise conflict("sale_voided", "A voided sale cannot be edited.")
    before = sale_snapshot(sale)
    fields = data.model_dump(exclude_unset=True)

    if fields.get("transaction_date"):
        sale.transaction_date = resolve_date(business, fields["transaction_date"])
    if "notes" in fields:
        sale.notes = fields["notes"]

    if data.items is not None:
        existing = {i.id: i for i in sale.items}
        keep_ids: set[int] = set()
        new_items: list[SalesEntryItem] = []
        for it in data.items:
            if it.id is not None:
                item = existing.get(it.id)
                if item is None:
                    raise bad_request("invalid_item", "One of the sale items does not belong to this sale.")
                if it.id in keep_ids:
                    raise bad_request("invalid_item", "A sale item was listed more than once.")
                keep_ids.add(it.id)
                item.quantity = it.quantity  # historical price + category snapshots are preserved
                item.subtotal = acc.line_subtotal(it.quantity, item.unit_price_snapshot)
            elif it.product_id is not None:
                product = _sellable_product(db, business.id, it.product_id)
                new_items.append(_new_item(product, it.quantity))
            else:
                raise bad_request("invalid_item", "Each item needs an id or a product_id.")
        for item in list(sale.items):
            if item.id not in keep_ids:
                sale.items.remove(item)
        sale.items.extend(new_items)

    recompute_totals(sale)
    if sale.amount_received > sale.total_amount:
        raise bad_request(
            "payments_exceed_total",
            "The corrected total is lower than the payments already recorded. Void or correct those payments first.",
        )
    db.flush()
    log_audit(db, user, business.id, "sales_entry", sale.id, "update", before, sale_snapshot(sale), data.reason)
    db.commit()
    return get_sale(db, business.id, sale.id)


def void_sale(db: Session, user: User, business: Business, sale_id: int, reason: str | None) -> SalesEntry:
    sale = get_sale(db, business.id, sale_id)
    if sale.status == "voided":
        raise conflict("already_voided", "This sale has already been voided.")
    before = sale_snapshot(sale)
    sale.status = "voided"
    sale.voided_at, sale.voided_by, sale.void_reason = _now(), user.id, reason
    db.flush()
    log_audit(db, user, business.id, "sales_entry", sale.id, "void", before, {"status": "voided"}, reason)
    db.commit()
    return get_sale(db, business.id, sale.id)
