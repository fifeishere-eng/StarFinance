"""Product categories and products."""
from typing import Literal

from fastapi import APIRouter, Query, Response
from sqlalchemy import select

from app.deps import CurrentUser, DbSession
from app.models import ExpenseCategory
from app.schemas import (
    CategoryArchiveIn,
    ConfirmPriceIn,
    ExpenseCategoryOut,
    PriceHistoryOut,
    ProductCategoryIn,
    ProductCategoryOut,
    ProductCategoryUpdate,
    ProductCreate,
    ProductOut,
    ProductUpdate,
)
from app.services import catalogue as svc

router = APIRouter(tags=["catalogue"])


# ------------------------------------------------------------------ product categories
@router.get("/product-categories", response_model=list[ProductCategoryOut])
def list_categories(user: CurrentUser, db: DbSession, include_archived: bool = False):
    return svc.list_categories(db, user.business_id, include_archived)


@router.post("/product-categories", response_model=ProductCategoryOut, status_code=201)
def create_category(data: ProductCategoryIn, user: CurrentUser, db: DbSession):
    return svc.category_out(db, svc.create_category(db, user, data))


@router.patch("/product-categories/{category_id}", response_model=ProductCategoryOut)
def update_category(category_id: int, data: ProductCategoryUpdate, user: CurrentUser, db: DbSession):
    return svc.category_out(db, svc.update_category(db, user, category_id, data))


@router.post("/product-categories/{category_id}/archive", response_model=ProductCategoryOut)
def archive_category(category_id: int, user: CurrentUser, db: DbSession, data: CategoryArchiveIn | None = None):
    target = data.move_products_to if data else None
    return svc.category_out(db, svc.archive_category(db, user, category_id, target))


@router.post("/product-categories/{category_id}/restore", response_model=ProductCategoryOut)
def restore_category(category_id: int, user: CurrentUser, db: DbSession):
    return svc.category_out(db, svc.restore_category(db, user, category_id))


@router.delete("/product-categories/{category_id}", status_code=204)
def delete_category(category_id: int, user: CurrentUser, db: DbSession):
    svc.delete_category(db, user, category_id)
    return Response(status_code=204)


# ------------------------------------------------------------------ expense categories (read-only)
@router.get("/expense-categories", response_model=list[ExpenseCategoryOut])
def list_expense_categories(user: CurrentUser, db: DbSession):
    return db.scalars(
        select(ExpenseCategory)
        .where(ExpenseCategory.business_id == user.business_id, ExpenseCategory.is_active.is_(True))
        .order_by(ExpenseCategory.sort_order, ExpenseCategory.id)
    ).all()


# ------------------------------------------------------------------ products
@router.get("/products", response_model=list[ProductOut])
def list_products(
    user: CurrentUser,
    db: DbSession,
    category_id: int | None = None,
    status: Literal["active", "archived", "all"] = "active",
    q: str | None = Query(default=None, max_length=100),
    sellable_only: bool = False,
):
    return svc.list_products(db, user.business_id, category_id, status, q, sellable_only)


@router.post("/products", response_model=ProductOut, status_code=201)
def create_product(data: ProductCreate, user: CurrentUser, db: DbSession):
    p = svc.create_product(db, user, data)
    return svc.product_out(p, False)


@router.get("/products/{product_id}", response_model=ProductOut)
def get_product(product_id: int, user: CurrentUser, db: DbSession):
    p = svc.get_product(db, user.business_id, product_id)
    return svc.product_out(p, svc.product_has_sales(db, p.id))


@router.patch("/products/{product_id}", response_model=ProductOut)
def update_product(product_id: int, data: ProductUpdate, user: CurrentUser, db: DbSession):
    p = svc.update_product(db, user, product_id, data)
    return svc.product_out(p, svc.product_has_sales(db, p.id))


@router.delete("/products/{product_id}", status_code=204)
def delete_product(product_id: int, user: CurrentUser, db: DbSession):
    svc.delete_product(db, user, product_id)
    return Response(status_code=204)


@router.post("/products/{product_id}/archive", response_model=ProductOut)
def archive_product(product_id: int, user: CurrentUser, db: DbSession):
    p = svc.archive_product(db, user, product_id)
    return svc.product_out(p, svc.product_has_sales(db, p.id))


@router.post("/products/{product_id}/restore", response_model=ProductOut)
def restore_product(product_id: int, user: CurrentUser, db: DbSession):
    p = svc.restore_product(db, user, product_id)
    return svc.product_out(p, svc.product_has_sales(db, p.id))


@router.post("/products/{product_id}/confirm-price", response_model=ProductOut)
def confirm_price(product_id: int, user: CurrentUser, db: DbSession, data: ConfirmPriceIn | None = None):
    p = svc.confirm_price(db, user, product_id, data or ConfirmPriceIn())
    return svc.product_out(p, svc.product_has_sales(db, p.id))


@router.get("/products/{product_id}/price-history", response_model=list[PriceHistoryOut])
def price_history(product_id: int, user: CurrentUser, db: DbSession):
    return svc.price_history(db, user.business_id, product_id)
