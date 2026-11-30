"""Cross-business tenant isolation and production config guardrails."""
import pytest
from pydantic import ValidationError

from app.config import Settings
from tests.helpers import categories_by_name, products_by_name, sell, spend


def test_cross_business_isolation(client, make_second_business):
    other = make_second_business()

    # Business A creates a sale, expense, product, and category
    sale_a = sell(client, {"Oreo Banana Bread": 2}, payments=[{"payment_method": "cash", "amount": "3000"}]).json()
    exp_a = spend(client, "Groceries", "4500", description="Secret A").json()
    prod_a = products_by_name(client)["Oreo Banana Bread"]
    cat_a = categories_by_name(client)["Banana Bread"]
    pay_a = sale_a["payments"][0]

    # Business B sees zero sales, zero expenses, zero analytics totals, and cannot access A's IDs
    assert other.get("/sales").json()["total"] == 0
    assert other.get("/expenses").json()["total"] == 0
    assert other.get("/analytics/overview", params={"period": "this_month"}).json()["has_any_data"] is False

    # Reading or mutating A's resources from B returns 404 or 422 (never 200)
    assert other.get(f"/sales/{sale_a['id']}").status_code == 404
    assert other.patch(f"/sales/{sale_a['id']}", json={"notes": "hijack"}).status_code == 404
    assert other.post(f"/sales/{sale_a['id']}/void").status_code == 404
    assert other.post(f"/sales/{sale_a['id']}/payments", json={"payment_method": "cash", "amount": "100"}).status_code == 404
    assert other.post(f"/sales/{sale_a['id']}/payments/{pay_a['id']}/void").status_code == 404

    assert other.get(f"/expenses/{exp_a['id']}").status_code == 404
    assert other.patch(f"/expenses/{exp_a['id']}", json={"amount": "1"}).status_code == 404
    assert other.post(f"/expenses/{exp_a['id']}/void").status_code == 404

    assert other.get(f"/products/{prod_a['id']}").status_code == 404
    assert other.patch(f"/products/{prod_a['id']}", json={"selling_price": "1"}).status_code == 404
    assert other.post(f"/products/{prod_a['id']}/archive").status_code == 404
    assert other.delete(f"/products/{prod_a['id']}").status_code == 404

    assert other.patch(f"/product-categories/{cat_a['id']}", json={"category_name": "Hacked"}).status_code == 404
    assert other.post(f"/product-categories/{cat_a['id']}/archive").status_code == 404
    assert other.delete(f"/product-categories/{cat_a['id']}").status_code == 404

    # B cannot sell A's product ID
    r = other.post("/sales", json={"items": [{"product_id": prod_a["id"], "quantity": 1}]})
    assert r.status_code == 422 and r.json()["error"]["code"] == "product_not_found"

    # B's audit logs do not leak A's entries
    other_logs = other.get("/audit-logs").json()
    assert all(log["entity_id"] != sale_a["id"] or log["entity_type"] != "sales_entry" for log in other_logs)


def test_production_settings_enforce_strong_secret_and_secure_cookie():
    with pytest.raises(ValidationError):
        Settings(environment="production", secret_key="short", cookie_secure=True)
    with pytest.raises(ValidationError):
        Settings(environment="production", secret_key="a" * 40, cookie_secure=False)
    ok = Settings(environment="production", secret_key="a" * 40, cookie_secure=True)
    assert ok.environment == "production"
    assert ok.sqlalchemy_url.startswith("postgresql+psycopg://")
