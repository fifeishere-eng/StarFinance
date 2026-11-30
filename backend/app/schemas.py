"""Pydantic request/response schemas."""
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Generic, Literal, TypeVar

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

PositiveMoney = Annotated[Decimal, Field(gt=0, max_digits=12, decimal_places=2)]
PaymentMethod = Literal["cash", "bank_transfer", "pos"]
ExpensePaymentMethod = Literal["cash", "bank_transfer", "pos", "other"]


def _clean(value: str | None) -> str | None:
    if value is None:
        return None
    value = value.strip()
    return value or None


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


T = TypeVar("T")


class Page(BaseModel, Generic[T]):
    items: list[T]
    total: int
    page: int
    page_size: int


# ---------------------------------------------------------------- auth / business
class LoginIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=200)


class BusinessOut(ORM):
    id: int
    name: str
    logo_url: str | None
    address: str | None
    currency: str
    timezone: str
    opening_date: date | None


class BusinessUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    logo_url: str | None = Field(default=None, max_length=500)
    address: str | None = Field(default=None, max_length=500)
    opening_date: date | None = None

    @field_validator("name", "logo_url", "address")
    @classmethod
    def _strip(cls, v):
        return _clean(v)


class UserOut(ORM):
    id: int
    name: str
    email: str
    role: str
    daily_reminder_enabled: bool
    business: BusinessOut


class ProfileUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    daily_reminder_enabled: bool | None = None

    @field_validator("name")
    @classmethod
    def _strip(cls, v):
        return _clean(v)


class ChangePasswordIn(BaseModel):
    current_password: str = Field(min_length=1, max_length=200)
    new_password: str = Field(min_length=10, max_length=200)


# ---------------------------------------------------------------- categories
class ProductCategoryIn(BaseModel):
    category_name: str = Field(min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=500)

    @field_validator("category_name")
    @classmethod
    def _strip_name(cls, v):
        v = v.strip()
        if not v:
            raise ValueError("Category name cannot be empty.")
        return v

    @field_validator("description")
    @classmethod
    def _strip_desc(cls, v):
        return _clean(v)


class ProductCategoryUpdate(BaseModel):
    category_name: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=500)

    @field_validator("category_name")
    @classmethod
    def _strip_name(cls, v):
        if v is None:
            return v
        v = v.strip()
        if not v:
            raise ValueError("Category name cannot be empty.")
        return v

    @field_validator("description")
    @classmethod
    def _strip_desc(cls, v):
        return _clean(v)


class CategoryArchiveIn(BaseModel):
    move_products_to: int | None = None


class ProductCategoryOut(ORM):
    id: int
    category_name: str
    description: str | None
    sort_order: int
    is_active: bool
    archived_at: datetime | None
    product_count: int = 0
    active_product_count: int = 0


class ExpenseCategoryOut(ORM):
    id: int
    category_name: str
    is_active: bool


# ---------------------------------------------------------------- products
class ProductCreate(BaseModel):
    product_name: str = Field(min_length=1, max_length=200)
    category_id: int
    selling_price: PositiveMoney
    description: str | None = Field(default=None, max_length=1000)
    image_url: str | None = Field(default=None, max_length=500)
    unit_label: str | None = Field(default=None, max_length=40)

    @field_validator("product_name")
    @classmethod
    def _strip_name(cls, v):
        v = v.strip()
        if not v:
            raise ValueError("Product name cannot be empty.")
        return v

    @field_validator("description", "image_url", "unit_label")
    @classmethod
    def _strip(cls, v):
        return _clean(v)


class ProductUpdate(BaseModel):
    product_name: str | None = Field(default=None, min_length=1, max_length=200)
    category_id: int | None = None
    selling_price: PositiveMoney | None = None
    description: str | None = Field(default=None, max_length=1000)
    image_url: str | None = Field(default=None, max_length=500)
    unit_label: str | None = Field(default=None, max_length=40)
    is_active: bool | None = None

    @field_validator("product_name")
    @classmethod
    def _strip_name(cls, v):
        if v is None:
            return v
        v = v.strip()
        if not v:
            raise ValueError("Product name cannot be empty.")
        return v

    @field_validator("description", "image_url", "unit_label")
    @classmethod
    def _strip(cls, v):
        return _clean(v)


class ConfirmPriceIn(BaseModel):
    """Confirm the existing price (omit selling_price) or replace it with an explicit new one."""

    selling_price: PositiveMoney | None = None


class PriceHistoryOut(ORM):
    id: int
    previous_price: Decimal | None
    new_price: Decimal
    change_type: str
    changed_by: int | None
    changed_by_name: str | None = None
    effective_at: datetime


class ProductOut(ORM):
    id: int
    category_id: int
    category_name: str
    category_is_active: bool = True
    product_code: str | None
    product_name: str
    description: str | None
    selling_price: Decimal
    unit_label: str | None
    image_url: str | None
    is_active: bool
    is_placeholder_price: bool
    archived_at: datetime | None
    has_sales: bool = False
    sellable: bool = False
    created_at: datetime
    updated_at: datetime


# ---------------------------------------------------------------- sales
class SaleItemIn(BaseModel):
    product_id: int
    quantity: int = Field(ge=1, le=100000)


class SaleItemUpdate(BaseModel):
    """Existing item: send id (+ quantity). New item: send product_id (+ quantity)."""

    id: int | None = None
    product_id: int | None = None
    quantity: int = Field(ge=1, le=100000)


class PaymentIn(BaseModel):
    payment_method: PaymentMethod
    amount: PositiveMoney
    received_on: date | None = None


class SaleCreate(BaseModel):
    transaction_date: date | None = None
    items: list[SaleItemIn] = Field(min_length=1)
    payments: list[PaymentIn] = []
    # True when the owner explicitly answered the payment question (even "unpaid / credit").
    payment_recorded: bool | None = None
    expected_total: Decimal | None = Field(default=None, ge=0)
    notes: str | None = Field(default=None, max_length=1000)
    idempotency_key: str | None = Field(default=None, min_length=8, max_length=100)

    @field_validator("notes")
    @classmethod
    def _strip(cls, v):
        return _clean(v)


class SaleUpdate(BaseModel):
    transaction_date: date | None = None
    items: list[SaleItemUpdate] | None = Field(default=None, min_length=1)
    notes: str | None = Field(default=None, max_length=1000)
    reason: str | None = Field(default=None, max_length=500)

    @field_validator("notes", "reason")
    @classmethod
    def _strip(cls, v):
        return _clean(v)


class VoidIn(BaseModel):
    reason: str | None = Field(default=None, max_length=500)

    @field_validator("reason")
    @classmethod
    def _strip(cls, v):
        return _clean(v)


class SaleItemOut(ORM):
    id: int
    product_id: int
    category_id: int
    product_name_snapshot: str
    category_name_snapshot: str
    quantity: int
    unit_price_snapshot: Decimal
    subtotal: Decimal


class PaymentOut(ORM):
    id: int
    sales_entry_id: int
    payment_method: str
    amount: Decimal
    received_at: datetime
    received_on: date
    status: str


class SaleOut(BaseModel):
    id: int
    transaction_date: date
    total_amount: Decimal
    amount_received: Decimal
    outstanding_amount: Decimal
    payment_status: Literal["paid", "partial", "unpaid", "unrecorded"]
    payment_methods: list[str]
    status: str
    notes: str | None
    item_count: int
    unit_count: int
    items: list[SaleItemOut]
    payments: list[PaymentOut]
    created_at: datetime
    created_by_name: str | None
    voided_at: datetime | None
    void_reason: str | None


# ---------------------------------------------------------------- expenses
class ExpenseCreate(BaseModel):
    category_id: int
    amount: PositiveMoney
    description: str | None = Field(default=None, max_length=500)
    payment_method: ExpensePaymentMethod | None = None
    transaction_date: date | None = None
    idempotency_key: str | None = Field(default=None, min_length=8, max_length=100)

    @field_validator("description")
    @classmethod
    def _strip(cls, v):
        return _clean(v)


class ExpenseUpdate(BaseModel):
    category_id: int | None = None
    amount: PositiveMoney | None = None
    description: str | None = Field(default=None, max_length=500)
    payment_method: ExpensePaymentMethod | None = None
    transaction_date: date | None = None
    reason: str | None = Field(default=None, max_length=500)

    @field_validator("description", "reason")
    @classmethod
    def _strip(cls, v):
        return _clean(v)


class ExpenseOut(ORM):
    id: int
    category_id: int
    category_name_snapshot: str
    amount: Decimal
    description: str | None
    payment_method: str | None
    transaction_date: date
    status: str
    created_at: datetime
    created_by_name: str | None = None
    voided_at: datetime | None
    void_reason: str | None


# ---------------------------------------------------------------- daily activity
class DailySubmitSales(BaseModel):
    items: list[SaleItemIn] = Field(min_length=1)
    payments: list[PaymentIn] = []
    payment_recorded: bool | None = None
    expected_total: Decimal | None = Field(default=None, ge=0)
    notes: str | None = Field(default=None, max_length=1000)


class DailyExpenseIn(BaseModel):
    category_id: int
    amount: PositiveMoney
    description: str | None = Field(default=None, max_length=500)
    payment_method: ExpensePaymentMethod | None = None

    @field_validator("description")
    @classmethod
    def _strip(cls, v):
        return _clean(v)


class DailySubmitIn(BaseModel):
    transaction_date: date | None = None
    idempotency_key: str = Field(min_length=8, max_length=64)
    sales: DailySubmitSales | None = None
    expenses: list[DailyExpenseIn] = []


class DailySubmitOut(BaseModel):
    transaction_date: date
    duplicate: bool
    sales_entry: SaleOut | None
    expenses: list[ExpenseOut]
    total_sales: Decimal
    total_expenses: Decimal
    amount_received: Decimal
    outstanding_sales: Decimal
    sales_less_expenses: Decimal


class DailyActivityOut(BaseModel):
    transaction_date: date
    status: Literal["pending", "submitted", "no_activity"]
    sales_count: int
    expense_count: int
    confirmed_at: datetime | None


class ConfirmNoActivityIn(BaseModel):
    transaction_date: date | None = None


class AuditLogOut(ORM):
    id: int
    entity_type: str
    entity_id: int
    entity_label: str | None = None
    action: str
    previous_value: dict | None
    new_value: dict | None
    reason: str | None
    user_name: str | None = None
    created_at: datetime
