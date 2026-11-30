"""Product category and product management."""
from datetime import datetime, timezone
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from app.errors import AppError, bad_request, conflict, not_found
from app.models import Product, ProductCategory, ProductPriceHistory, SalesEntryItem, User
from app.schemas import (
    ConfirmPriceIn,
    PriceHistoryOut,
    ProductCategoryIn,
    ProductCategoryOut,
    ProductCategoryUpdate,
    ProductCreate,
    ProductOut,
    ProductUpdate,
)
from app.services.accounting import money
from app.services.audit import log_audit


def _now() -> datetime:
    return datetime.now(timezone.utc)


# ------------------------------------------------------------------ categories
def get_category(db: Session, business_id: int, category_id: int) -> ProductCategory:
    cat = db.scalar(
        select(ProductCategory).where(ProductCategory.id == category_id, ProductCategory.business_id == business_id)
    )
    if cat is None:
        raise not_found("Category")
    return cat


def _category_name_taken(db: Session, business_id: int, name: str, exclude_id: int | None = None) -> bool:
    q = select(ProductCategory.id).where(
        ProductCategory.business_id == business_id, func.lower(ProductCategory.category_name) == name.lower()
    )
    if exclude_id:
        q = q.where(ProductCategory.id != exclude_id)
    return db.scalar(q) is not None


def category_out(db: Session, cat: ProductCategory) -> ProductCategoryOut:
    counts = db.execute(
        select(func.count(Product.id), func.count(Product.id).filter(Product.is_active.is_(True))).where(
            Product.category_id == cat.id
        )
    ).one()
    out = ProductCategoryOut.model_validate(cat)
    out.product_count, out.active_product_count = counts
    return out


def list_categories(db: Session, business_id: int, include_archived: bool = False) -> list[ProductCategoryOut]:
    q = select(ProductCategory).where(ProductCategory.business_id == business_id)
    if not include_archived:
        q = q.where(ProductCategory.is_active.is_(True))
    cats = db.scalars(q.order_by(ProductCategory.sort_order, ProductCategory.id)).all()
    count_rows = db.execute(
        select(
            Product.category_id,
            func.count(Product.id),
            func.count(Product.id).filter(Product.is_active.is_(True)),
        )
        .where(Product.business_id == business_id)
        .group_by(Product.category_id)
    ).all()
    counts = {cid: (total, active) for cid, total, active in count_rows}
    result = []
    for cat in cats:
        out = ProductCategoryOut.model_validate(cat)
        out.product_count, out.active_product_count = counts.get(cat.id, (0, 0))
        result.append(out)
    return result


def create_category(db: Session, user: User, data: ProductCategoryIn) -> ProductCategory:
    if _category_name_taken(db, user.business_id, data.category_name):
        raise conflict("category_exists", "A category with this name already exists.")
    next_order = (
        db.scalar(select(func.coalesce(func.max(ProductCategory.sort_order), 0)).where(
            ProductCategory.business_id == user.business_id)) or 0
    ) + 1
    cat = ProductCategory(
        business_id=user.business_id,
        category_name=data.category_name,
        description=data.description,
        sort_order=next_order,
    )
    db.add(cat)
    db.flush()
    log_audit(db, user, user.business_id, "product_category", cat.id, "create", None,
              {"category_name": cat.category_name})
    db.commit()
    return cat


def update_category(db: Session, user: User, category_id: int, data: ProductCategoryUpdate) -> ProductCategory:
    cat = get_category(db, user.business_id, category_id)
    before = {"category_name": cat.category_name, "description": cat.description}
    fields = data.model_dump(exclude_unset=True)
    if "category_name" in fields and fields["category_name"] is not None:
        if _category_name_taken(db, user.business_id, fields["category_name"], cat.id):
            raise conflict("category_exists", "A category with this name already exists.")
        cat.category_name = fields["category_name"]
    if "description" in fields:
        cat.description = fields["description"]
    after = {"category_name": cat.category_name, "description": cat.description}
    if before != after:
        log_audit(db, user, user.business_id, "product_category", cat.id, "update", before, after)
    db.commit()
    return cat


def archive_category(db: Session, user: User, category_id: int, move_products_to: int | None) -> ProductCategory:
    cat = get_category(db, user.business_id, category_id)
    active_products = db.scalars(
        select(Product).where(Product.category_id == cat.id, Product.is_active.is_(True))
    ).all()
    if active_products:
        if move_products_to is None:
            raise conflict(
                "category_has_active_products",
                "This category still has active products. Move them to another category or archive them first.",
                {"active_products": len(active_products)},
            )
        target = get_category(db, user.business_id, move_products_to)
        if target.id == cat.id or not target.is_active:
            raise bad_request("invalid_target", "Choose a different, active category to move the products to.")
        for p in active_products:
            log_audit(db, user, user.business_id, "product", p.id, "update",
                      {"category_id": cat.id}, {"category_id": target.id}, "Category archived")
            p.category_id = target.id
    cat.is_active = False
    cat.archived_at = _now()
    log_audit(db, user, user.business_id, "product_category", cat.id, "archive",
              {"is_active": True}, {"is_active": False})
    db.commit()
    return cat


def restore_category(db: Session, user: User, category_id: int) -> ProductCategory:
    cat = get_category(db, user.business_id, category_id)
    cat.is_active = True
    cat.archived_at = None
    log_audit(db, user, user.business_id, "product_category", cat.id, "restore",
              {"is_active": False}, {"is_active": True})
    db.commit()
    return cat


def delete_category(db: Session, user: User, category_id: int) -> None:
    cat = get_category(db, user.business_id, category_id)
    has_products = db.scalar(select(func.count(Product.id)).where(Product.category_id == cat.id))
    has_history = db.scalar(select(func.count(SalesEntryItem.id)).where(SalesEntryItem.category_id == cat.id))
    if has_products or has_history:
        raise conflict(
            "category_in_use",
            "This category has products or sales history and cannot be deleted. Archive it instead.",
        )
    log_audit(db, user, user.business_id, "product_category", cat.id, "delete",
              {"category_name": cat.category_name}, None)
    db.delete(cat)
    db.commit()


# ------------------------------------------------------------------ products
def get_product(db: Session, business_id: int, product_id: int) -> Product:
    product = db.scalar(
        select(Product)
        .options(joinedload(Product.category))
        .where(Product.id == product_id, Product.business_id == business_id)
    )
    if product is None:
        raise not_found("Product")
    return product


def is_sellable(p: Product) -> bool:
    return bool(p.is_active and not p.is_placeholder_price and p.category.is_active)


def product_out(p: Product, has_sales: bool) -> ProductOut:
    return ProductOut(
        id=p.id,
        category_id=p.category_id,
        category_name=p.category.category_name,
        category_is_active=p.category.is_active,
        product_code=p.product_code,
        product_name=p.product_name,
        description=p.description,
        selling_price=p.selling_price,
        unit_label=p.unit_label,
        image_url=p.image_url,
        is_active=p.is_active,
        is_placeholder_price=p.is_placeholder_price,
        archived_at=p.archived_at,
        has_sales=has_sales,
        sellable=is_sellable(p),
        created_at=p.created_at,
        updated_at=p.updated_at,
    )


def product_has_sales(db: Session, product_id: int) -> bool:
    return db.scalar(select(func.count(SalesEntryItem.id)).where(SalesEntryItem.product_id == product_id)) > 0


def list_products(
    db: Session,
    business_id: int,
    category_id: int | None = None,
    status: str = "active",
    q: str | None = None,
    sellable_only: bool = False,
) -> list[ProductOut]:
    query = (
        select(Product)
        .join(ProductCategory)
        .options(joinedload(Product.category))
        .where(Product.business_id == business_id)
    )
    if category_id:
        query = query.where(Product.category_id == category_id)
    if status == "active":
        query = query.where(Product.is_active.is_(True))
    elif status == "archived":
        query = query.where(Product.is_active.is_(False))
    if q:
        query = query.where(Product.product_name.ilike(f"%{q.strip()}%"))
    if sellable_only:
        query = query.where(
            Product.is_active.is_(True),
            Product.is_placeholder_price.is_(False),
            ProductCategory.is_active.is_(True),
        )
    products = db.scalars(query.order_by(ProductCategory.sort_order, ProductCategory.id, Product.id)).all()
    sold_ids = set(
        db.scalars(select(SalesEntryItem.product_id).where(SalesEntryItem.product_id.in_([p.id for p in products])).distinct())
    ) if products else set()
    return [product_out(p, p.id in sold_ids) for p in products]


def _name_taken(db: Session, business_id: int, name: str, exclude_id: int | None = None) -> bool:
    q = select(Product.id).where(Product.business_id == business_id, func.lower(Product.product_name) == name.lower())
    if exclude_id:
        q = q.where(Product.id != exclude_id)
    return db.scalar(q) is not None


def _require_active_category(db: Session, business_id: int, category_id: int) -> ProductCategory:
    try:
        cat = get_category(db, business_id, category_id)
    except AppError:
        raise bad_request("invalid_category", "Please select a valid product category.")
    if not cat.is_active:
        raise bad_request("invalid_category", "That category is archived. Choose an active category.")
    return cat


def _snapshot(p: Product) -> dict:
    return {
        "product_name": p.product_name,
        "category_id": p.category_id,
        "selling_price": p.selling_price,
        "description": p.description,
        "unit_label": p.unit_label,
        "image_url": p.image_url,
        "is_active": p.is_active,
        "is_placeholder_price": p.is_placeholder_price,
    }


def create_product(db: Session, user: User, data: ProductCreate) -> Product:
    _require_active_category(db, user.business_id, data.category_id)
    if _name_taken(db, user.business_id, data.product_name):
        raise conflict("product_exists", "A product with this name already exists.")
    price = money(data.selling_price)
    product = Product(
        business_id=user.business_id,
        category_id=data.category_id,
        product_name=data.product_name,
        description=data.description,
        selling_price=price,
        unit_label=data.unit_label,
        image_url=data.image_url,
        is_active=True,
        is_placeholder_price=False,  # the owner typed this price, so it is a confirmed price
    )
    db.add(product)
    db.flush()
    db.add(ProductPriceHistory(product_id=product.id, previous_price=None, new_price=price,
                               change_type="initial", changed_by=user.id))
    log_audit(db, user, user.business_id, "product", product.id, "create", None, _snapshot(product))
    db.commit()
    return get_product(db, user.business_id, product.id)


def update_product(db: Session, user: User, product_id: int, data: ProductUpdate) -> Product:
    product = get_product(db, user.business_id, product_id)
    fields = data.model_dump(exclude_unset=True)
    before = _snapshot(product)

    if "product_name" in fields and fields["product_name"] is not None:
        if _name_taken(db, user.business_id, fields["product_name"], product.id):
            raise conflict("product_exists", "A product with this name already exists.")
        product.product_name = fields["product_name"]
    if "category_id" in fields and fields["category_id"] is not None and fields["category_id"] != product.category_id:
        _require_active_category(db, user.business_id, fields["category_id"])
        product.category_id = fields["category_id"]
    for f in ("description", "unit_label", "image_url"):
        if f in fields:
            setattr(product, f, fields[f])
    if "is_active" in fields and fields["is_active"] is not None and fields["is_active"] != product.is_active:
        if fields["is_active"]:
            _require_active_category(db, user.business_id, product.category_id)
            product.is_active, product.archived_at = True, None
        else:
            product.is_active, product.archived_at = False, _now()
    if "selling_price" in fields and fields["selling_price"] is not None:
        _apply_price(db, user, product, money(fields["selling_price"]))

    db.flush()
    db.refresh(product)
    after = _snapshot(product)
    if before != after:
        log_audit(db, user, user.business_id, "product", product.id, "update", before, after)
    db.commit()
    return get_product(db, user.business_id, product.id)


def _apply_price(db: Session, user: User, product: Product, new_price: Decimal) -> None:
    old = product.selling_price
    if new_price == old and not product.is_placeholder_price:
        return
    change_type = "confirmed" if new_price == old else "change"
    db.add(ProductPriceHistory(product_id=product.id, previous_price=old, new_price=new_price,
                               change_type=change_type, changed_by=user.id))
    product.selling_price = new_price
    product.is_placeholder_price = False
    log_audit(db, user, user.business_id, "product", product.id, "price_" + change_type,
              {"selling_price": old}, {"selling_price": new_price})


def confirm_price(db: Session, user: User, product_id: int, data: ConfirmPriceIn) -> Product:
    product = get_product(db, user.business_id, product_id)
    new_price = money(data.selling_price) if data.selling_price is not None else product.selling_price
    _apply_price(db, user, product, new_price)
    db.commit()
    return get_product(db, user.business_id, product.id)


def archive_product(db: Session, user: User, product_id: int) -> Product:
    product = get_product(db, user.business_id, product_id)
    if product.is_active:
        product.is_active, product.archived_at = False, _now()
        log_audit(db, user, user.business_id, "product", product.id, "archive",
                  {"is_active": True}, {"is_active": False})
    db.commit()
    return get_product(db, user.business_id, product.id)


def restore_product(db: Session, user: User, product_id: int) -> Product:
    product = get_product(db, user.business_id, product_id)
    if not product.is_active:
        _require_active_category(db, user.business_id, product.category_id)
        product.is_active, product.archived_at = True, None
        log_audit(db, user, user.business_id, "product", product.id, "restore",
                  {"is_active": False}, {"is_active": True})
    db.commit()
    return get_product(db, user.business_id, product.id)


def delete_product(db: Session, user: User, product_id: int) -> None:
    product = get_product(db, user.business_id, product_id)
    if product_has_sales(db, product.id):
        raise conflict(
            "product_has_sales",
            "This product has sales history, so it cannot be deleted. Archive it instead.",
        )
    log_audit(db, user, user.business_id, "product", product.id, "delete", _snapshot(product), None)
    for h in list(product.price_history):
        db.delete(h)
    db.delete(product)
    db.commit()


def price_history(db: Session, business_id: int, product_id: int) -> list[PriceHistoryOut]:
    product = get_product(db, business_id, product_id)
    rows = db.scalars(
        select(ProductPriceHistory)
        .options(joinedload(ProductPriceHistory.user))
        .where(ProductPriceHistory.product_id == product.id)
        .order_by(ProductPriceHistory.id.desc())
    ).all()
    result = []
    for r in rows:
        out = PriceHistoryOut.model_validate(r)
        out.changed_by_name = r.user.name if r.user else None
        result.append(out)
    return result
