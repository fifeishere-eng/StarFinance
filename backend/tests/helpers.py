"""Test helpers."""
import uuid
from datetime import date, timedelta

from tests.conftest import today


def products_by_name(client) -> dict:
    r = client.get("/products", params={"status": "all"})
    assert r.status_code == 200
    return {p["product_name"]: p for p in r.json()}


def categories_by_name(client) -> dict:
    r = client.get("/product-categories", params={"include_archived": True})
    return {c["category_name"]: c for c in r.json()}


def expense_cats(client) -> dict:
    return {c["category_name"]: c["id"] for c in client.get("/expense-categories").json()}


def sell(client, items: dict[str, int], *, payments=None, on: date | None = None, payment_recorded=None, **kw):
    """items: {product_name: qty}. Returns the response."""
    prods = products_by_name(client)
    body = {
        "items": [{"product_id": prods[n]["id"], "quantity": q} for n, q in items.items()],
        "payments": payments or [],
        "transaction_date": (on or today()).isoformat(),
        "idempotency_key": uuid.uuid4().hex,
    }
    if payment_recorded is not None:
        body["payment_recorded"] = payment_recorded
    body.update(kw)
    return client.post("/sales", json=body)


def spend(client, category: str, amount: str, *, on: date | None = None, method=None, description=None):
    body = {
        "category_id": expense_cats(client)[category],
        "amount": amount,
        "transaction_date": (on or today()).isoformat(),
    }
    if method:
        body["payment_method"] = method
    if description:
        body["description"] = description
    return client.post("/expenses", json=body)


def days_ago(n: int) -> date:
    return today() - timedelta(days=n)
