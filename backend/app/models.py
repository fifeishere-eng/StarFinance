"""SQLAlchemy models. Monetary values are fixed-precision NUMERIC(14, 2)."""
from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base

Money = Numeric(14, 2)
JSONType = JSON().with_variant(JSONB(), "postgresql")

PAYMENT_METHODS = ("cash", "bank_transfer", "pos")  # customer payments
EXPENSE_PAYMENT_METHODS = ("cash", "bank_transfer", "pos", "other")
RECORD_STATUSES = ("active", "voided")
DAILY_STATUSES = ("pending", "submitted", "no_activity")


def _in(column: str, values: tuple[str, ...]) -> str:
    return f"{column} IN ({', '.join(repr(v) for v in values)})"


class TimestampMixin:
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )


class Business(TimestampMixin, Base):
    __tablename__ = "businesses"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(200))
    logo_url: Mapped[str | None] = mapped_column(String(500))
    address: Mapped[str | None] = mapped_column(String(500))
    currency: Mapped[str] = mapped_column(String(3), default="NGN", server_default="NGN")
    timezone: Mapped[str] = mapped_column(String(64), default="Africa/Lagos", server_default="Africa/Lagos")
    opening_date: Mapped[date | None] = mapped_column(Date)


class User(TimestampMixin, Base):
    __tablename__ = "users"
    __table_args__ = (CheckConstraint(_in("role", ("owner", "admin")), name="ck_users_role"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    business_id: Mapped[int] = mapped_column(ForeignKey("businesses.id"), index=True)
    name: Mapped[str] = mapped_column(String(200))
    email: Mapped[str] = mapped_column(String(320), unique=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    role: Mapped[str] = mapped_column(String(20), default="owner", server_default="owner")
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    # Preference only: the MVP stores it but does not deliver push/email reminders.
    daily_reminder_enabled: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    password_changed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    business: Mapped[Business] = relationship()


class ProductCategory(TimestampMixin, Base):
    __tablename__ = "product_categories"

    id: Mapped[int] = mapped_column(primary_key=True)
    business_id: Mapped[int] = mapped_column(ForeignKey("businesses.id"), index=True)
    category_name: Mapped[str] = mapped_column(String(120))
    description: Mapped[str | None] = mapped_column(String(500))
    sort_order: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    products: Mapped[list[Product]] = relationship(back_populates="category")


Index(
    "uq_product_categories_business_name",
    ProductCategory.business_id,
    func.lower(ProductCategory.category_name),
    unique=True,
)


class Product(TimestampMixin, Base):
    __tablename__ = "products"
    __table_args__ = (
        CheckConstraint("selling_price > 0", name="ck_products_price_positive"),
        UniqueConstraint("business_id", "product_code", name="uq_products_business_code"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    business_id: Mapped[int] = mapped_column(ForeignKey("businesses.id"), index=True)
    category_id: Mapped[int] = mapped_column(ForeignKey("product_categories.id"), index=True)
    product_code: Mapped[str | None] = mapped_column(String(20))
    product_name: Mapped[str] = mapped_column(String(200))
    description: Mapped[str | None] = mapped_column(String(1000))
    selling_price: Mapped[Decimal] = mapped_column(Money)
    unit_label: Mapped[str | None] = mapped_column(String(40))
    image_url: Mapped[str | None] = mapped_column(String(500))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    is_placeholder_price: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    category: Mapped[ProductCategory] = relationship(back_populates="products")
    price_history: Mapped[list[ProductPriceHistory]] = relationship(
        back_populates="product", order_by="ProductPriceHistory.id.desc()"
    )


Index("uq_products_business_name", Product.business_id, func.lower(Product.product_name), unique=True)


class ProductPriceHistory(Base):
    __tablename__ = "product_price_history"

    id: Mapped[int] = mapped_column(primary_key=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"), index=True)
    previous_price: Mapped[Decimal | None] = mapped_column(Money)
    new_price: Mapped[Decimal] = mapped_column(Money)
    # 'initial' | 'change' | 'confirmed' (owner confirmed the existing placeholder price)
    change_type: Mapped[str] = mapped_column(String(20), default="change")
    changed_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    effective_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    product: Mapped[Product] = relationship(back_populates="price_history")
    user: Mapped[User | None] = relationship()


class SalesEntry(TimestampMixin, Base):
    __tablename__ = "sales_entries"
    __table_args__ = (
        CheckConstraint(_in("status", RECORD_STATUSES), name="ck_sales_entries_status"),
        CheckConstraint("total_amount >= 0", name="ck_sales_entries_total"),
        CheckConstraint("amount_received >= 0", name="ck_sales_entries_received"),
        CheckConstraint("outstanding_amount >= 0", name="ck_sales_entries_outstanding"),
        UniqueConstraint("business_id", "idempotency_key", name="uq_sales_entries_idempotency"),
        Index("ix_sales_entries_business_date", "business_id", "transaction_date"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    business_id: Mapped[int] = mapped_column(ForeignKey("businesses.id"))
    transaction_date: Mapped[date] = mapped_column(Date)
    total_amount: Mapped[Decimal] = mapped_column(Money)
    amount_received: Mapped[Decimal] = mapped_column(Money, default=Decimal("0"))
    outstanding_amount: Mapped[Decimal] = mapped_column(Money)
    # True when the owner explicitly supplied payment info (including "Unpaid / Credit").
    payment_recorded: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    status: Mapped[str] = mapped_column(String(10), default="active", server_default="active")
    notes: Mapped[str | None] = mapped_column(String(1000))
    idempotency_key: Mapped[str | None] = mapped_column(String(100))
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    voided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    voided_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    void_reason: Mapped[str | None] = mapped_column(String(500))

    items: Mapped[list[SalesEntryItem]] = relationship(
        back_populates="sales_entry", cascade="all, delete-orphan", order_by="SalesEntryItem.id"
    )
    payments: Mapped[list[Payment]] = relationship(
        back_populates="sales_entry", cascade="all, delete-orphan", order_by="Payment.id"
    )
    creator: Mapped[User | None] = relationship(foreign_keys=[created_by])


class SalesEntryItem(Base):
    __tablename__ = "sales_entry_items"
    __table_args__ = (
        CheckConstraint("quantity > 0", name="ck_sales_entry_items_quantity"),
        CheckConstraint("unit_price_snapshot > 0", name="ck_sales_entry_items_price"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    sales_entry_id: Mapped[int] = mapped_column(ForeignKey("sales_entries.id", ondelete="CASCADE"), index=True)
    # RESTRICT: a product that has ever been sold can never be physically deleted.
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id", ondelete="RESTRICT"), index=True)
    category_id: Mapped[int] = mapped_column(ForeignKey("product_categories.id", ondelete="RESTRICT"), index=True)
    product_name_snapshot: Mapped[str] = mapped_column(String(200))
    category_name_snapshot: Mapped[str] = mapped_column(String(120))
    quantity: Mapped[int] = mapped_column(Integer)
    unit_price_snapshot: Mapped[Decimal] = mapped_column(Money)
    subtotal: Mapped[Decimal] = mapped_column(Money)

    sales_entry: Mapped[SalesEntry] = relationship(back_populates="items")


class Payment(Base):
    __tablename__ = "payments"
    __table_args__ = (
        CheckConstraint("amount > 0", name="ck_payments_amount"),
        CheckConstraint(_in("payment_method", PAYMENT_METHODS), name="ck_payments_method"),
        CheckConstraint(_in("status", RECORD_STATUSES), name="ck_payments_status"),
        Index("ix_payments_business_received_on", "business_id", "received_on"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    business_id: Mapped[int] = mapped_column(ForeignKey("businesses.id"))
    sales_entry_id: Mapped[int] = mapped_column(ForeignKey("sales_entries.id", ondelete="CASCADE"), index=True)
    payment_method: Mapped[str] = mapped_column(String(20))
    amount: Mapped[Decimal] = mapped_column(Money)
    # received_at is the audit timestamp; received_on is the business-local date used for reporting.
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    received_on: Mapped[date] = mapped_column(Date)
    status: Mapped[str] = mapped_column(String(10), default="active", server_default="active")
    voided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    sales_entry: Mapped[SalesEntry] = relationship(back_populates="payments")


class ExpenseCategory(TimestampMixin, Base):
    __tablename__ = "expense_categories"

    id: Mapped[int] = mapped_column(primary_key=True)
    business_id: Mapped[int] = mapped_column(ForeignKey("businesses.id"), index=True)
    category_name: Mapped[str] = mapped_column(String(120))
    sort_order: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")


Index(
    "uq_expense_categories_business_name",
    ExpenseCategory.business_id,
    func.lower(ExpenseCategory.category_name),
    unique=True,
)


class Expense(TimestampMixin, Base):
    __tablename__ = "expenses"
    __table_args__ = (
        CheckConstraint("amount > 0", name="ck_expenses_amount"),
        CheckConstraint(_in("status", RECORD_STATUSES), name="ck_expenses_status"),
        CheckConstraint(
            "payment_method IS NULL OR " + _in("payment_method", EXPENSE_PAYMENT_METHODS),
            name="ck_expenses_method",
        ),
        UniqueConstraint("business_id", "idempotency_key", name="uq_expenses_idempotency"),
        Index("ix_expenses_business_date", "business_id", "transaction_date"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    business_id: Mapped[int] = mapped_column(ForeignKey("businesses.id"))
    category_id: Mapped[int] = mapped_column(ForeignKey("expense_categories.id", ondelete="RESTRICT"), index=True)
    category_name_snapshot: Mapped[str] = mapped_column(String(120))
    amount: Mapped[Decimal] = mapped_column(Money)
    description: Mapped[str | None] = mapped_column(String(500))
    payment_method: Mapped[str | None] = mapped_column(String(20))
    transaction_date: Mapped[date] = mapped_column(Date)
    status: Mapped[str] = mapped_column(String(10), default="active", server_default="active")
    idempotency_key: Mapped[str | None] = mapped_column(String(100))
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    voided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    voided_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    void_reason: Mapped[str | None] = mapped_column(String(500))

    creator: Mapped[User | None] = relationship(foreign_keys=[created_by])


class AuditLog(Base):
    __tablename__ = "audit_logs"
    __table_args__ = (Index("ix_audit_logs_entity", "business_id", "entity_type", "entity_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    business_id: Mapped[int] = mapped_column(ForeignKey("businesses.id"))
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    entity_type: Mapped[str] = mapped_column(String(40))
    entity_id: Mapped[int] = mapped_column(Integer)
    action: Mapped[str] = mapped_column(String(40))
    previous_value: Mapped[dict | None] = mapped_column(JSONType)
    new_value: Mapped[dict | None] = mapped_column(JSONType)
    reason: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    user: Mapped[User | None] = relationship()


class DailyStatus(Base):
    __tablename__ = "daily_status"
    __table_args__ = (
        UniqueConstraint("business_id", "transaction_date", name="uq_daily_status_business_date"),
        CheckConstraint(_in("status", DAILY_STATUSES), name="ck_daily_status_status"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    business_id: Mapped[int] = mapped_column(ForeignKey("businesses.id"))
    transaction_date: Mapped[date] = mapped_column(Date)
    status: Mapped[str] = mapped_column(String(20), default="pending")
    confirmed_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
