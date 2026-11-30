"""Idempotent seed data. Run with:  python -m app.seed

Seeds the business, the 5 product categories, the 14 starter products (flagged as
PLACEHOLDER prices), the 4 expense categories and, if OWNER_EMAIL / OWNER_PASSWORD are
set, the owner account. Safe to run repeatedly.
"""
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db import SessionLocal
from app.models import Business, ExpenseCategory, Product, ProductCategory, ProductPriceHistory, User
from app.security import hash_password

PRODUCT_CATALOGUE: list[tuple[str, list[tuple[str, str, str]]]] = [
    ("Banana Bread", [
        ("BB-001", "Classic Banana Bread", "2500"),
        ("BB-002", "Oreo Banana Bread", "3000"),
        ("BB-003", "Chocolate Swirl Banana Bread", "3000"),
        ("BB-004", "Oreo Swirl Madness", "3500"),
    ]),
    ("Cookies", [
        ("CK-001", "Classic Chocolate Chip Cookies", "1500"),
        ("CK-002", "Double Chocolate Cookies", "1800"),
        ("CK-003", "Red Velvet Cookies", "1800"),
    ]),
    ("Cupcakes", [
        ("CP-001", "Classic Vanilla Cupcakes", "1500"),
        ("CP-002", "Chocolate Cupcakes", "1800"),
    ]),
    ("Rice Krispie Treats", [
        ("RK-001", "Classic Marshmallow Rice Krispie Squares", "1500"),
        ("RK-002", "Chocolate Drizzle Rice Krispie Squares", "1800"),
    ]),
    ("Milkshakes", [
        ("MS-001", "Vanilla Milkshake", "2500"),
        ("MS-002", "Oreo Milkshake", "3000"),
        ("MS-003", "Biscoff Milkshake", "3500"),
    ]),
]

EXPENSE_CATEGORY_NAMES = ["Packaging", "Salary", "Groceries", "Miscellaneous"]


def seed_business(db: Session) -> Business:
    s = get_settings()
    business = db.scalar(select(Business).order_by(Business.id).limit(1))
    if business is None:
        business = Business(name=s.business_name, currency=s.business_currency, timezone=s.business_timezone)
        db.add(business)
        db.flush()
    return business


def seed_catalogue(db: Session, business: Business) -> None:
    for order, (cat_name, products) in enumerate(PRODUCT_CATALOGUE, start=1):
        category = db.scalar(
            select(ProductCategory).where(
                ProductCategory.business_id == business.id,
                func.lower(ProductCategory.category_name) == cat_name.lower(),
            )
        )
        if category is None:
            category = ProductCategory(business_id=business.id, category_name=cat_name, sort_order=order)
            db.add(category)
            db.flush()
        for code, name, price in products:
            exists = db.scalar(
                select(Product.id).where(
                    Product.business_id == business.id, func.lower(Product.product_name) == name.lower()
                )
            )
            if exists:
                continue
            product = Product(
                business_id=business.id,
                category_id=category.id,
                product_code=code,
                product_name=name,
                selling_price=Decimal(price),
                is_placeholder_price=True,  # NOT a confirmed business price
                is_active=True,
            )
            db.add(product)
            db.flush()
            db.add(ProductPriceHistory(product_id=product.id, previous_price=None,
                                       new_price=product.selling_price, change_type="initial"))
    for order, name in enumerate(EXPENSE_CATEGORY_NAMES, start=1):
        exists = db.scalar(
            select(ExpenseCategory.id).where(
                ExpenseCategory.business_id == business.id, func.lower(ExpenseCategory.category_name) == name.lower()
            )
        )
        if not exists:
            db.add(ExpenseCategory(business_id=business.id, category_name=name, sort_order=order))
    db.flush()


def seed_owner(db: Session, business: Business, email: str, name: str, password: str) -> User:
    user = db.scalar(select(User).where(func.lower(User.email) == email.lower()))
    if user is None:
        user = User(business_id=business.id, name=name, email=email.lower(), password_hash=hash_password(password),
                    role="owner")
        db.add(user)
        db.flush()
    return user


def main() -> None:
    s = get_settings()
    with SessionLocal() as db:
        business = seed_business(db)
        seed_catalogue(db, business)
        if s.owner_email and s.owner_password:
            if s.environment == "production" and len(s.owner_password) < 12:
                raise SystemExit("OWNER_PASSWORD must be at least 12 characters in production.")
            seed_owner(db, business, s.owner_email, s.owner_name, s.owner_password)
            print(f"Owner account ready: {s.owner_email}")
        else:
            print("OWNER_EMAIL / OWNER_PASSWORD not set: skipped creating the owner account.")
        db.commit()
    print("Seed complete: 5 product categories, 14 products (placeholder prices), 4 expense categories.")


if __name__ == "__main__":
    main()
