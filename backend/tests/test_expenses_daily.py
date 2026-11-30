"""Expense recording, corrections and the combined daily submission."""
import threading
import uuid
from decimal import Decimal

from tests.conftest import OWNER_EMAIL, OWNER_PASSWORD, _login, _make_client, today
from tests.helpers import days_ago, expense_cats, products_by_name, sell, spend


# ------------------------------------------------------------------ expenses
def test_record_one_expense_in_each_predefined_category(client):
    for cat, amount in [("Packaging", "5000"), ("Salary", "10000"), ("Groceries", "15000"),
                        ("Miscellaneous", "2500.50")]:
        r = spend(client, cat, amount, description=f"{cat} spend", method="cash")
        assert r.status_code == 201, r.text
        e = r.json()
        assert e["category_name_snapshot"] == cat and e["amount"] == f"{Decimal(amount):.2f}"
        assert e["status"] == "active" and e["description"] == f"{cat} spend"
    page = client.get("/expenses").json()
    assert page["total"] == 4


def test_expense_description_and_payment_method_are_optional(client):
    e = spend(client, "Packaging", "100").json()
    assert e["description"] is None and e["payment_method"] is None


def test_expense_validation(client):
    cid = expense_cats(client)["Salary"]
    base = {"category_id": cid, "amount": "100"}
    assert client.post("/expenses", json={**base, "amount": "0"}).status_code == 422
    assert client.post("/expenses", json={**base, "amount": "-50"}).status_code == 422
    assert client.post("/expenses", json={**base, "amount": "abc"}).status_code == 422
    assert client.post("/expenses", json={"amount": "100"}).status_code == 422  # missing category
    assert client.post("/expenses", json={**base, "category_id": 9999}).json()["error"]["code"] == "invalid_category"
    assert client.post("/expenses", json={**base, "payment_method": "crypto"}).status_code == 422
    r = client.post("/expenses", json={**base, "transaction_date": days_ago(-1).isoformat()})
    assert r.status_code == 422 and r.json()["error"]["code"] == "future_date"
    assert client.get("/expenses").json()["total"] == 0


def test_expense_defaults_to_today(client):
    r = client.post("/expenses", json={"category_id": expense_cats(client)["Groceries"], "amount": "10"})
    assert r.json()["transaction_date"] == today().isoformat()


def test_expense_idempotency(client):
    body = {"category_id": expense_cats(client)["Groceries"], "amount": "10", "idempotency_key": uuid.uuid4().hex}
    a, b = client.post("/expenses", json=body), client.post("/expenses", json=body)
    assert a.status_code == 201 and b.status_code == 200 and a.json()["id"] == b.json()["id"]
    assert client.get("/expenses").json()["total"] == 1


def test_expenses_can_exist_without_any_sales(client):
    spend(client, "Groceries", "15000")
    assert client.get("/sales").json()["total"] == 0
    assert client.get("/expenses").json()["total"] == 1


def test_edit_expense_is_audited_and_keeps_snapshot_consistent(client):
    e = spend(client, "Groceries", "15000", description="Flour").json()
    cats = expense_cats(client)
    r = client.patch(f"/expenses/{e['id']}", json={
        "amount": "16500", "category_id": cats["Packaging"], "description": "Boxes",
        "payment_method": "bank_transfer", "transaction_date": days_ago(1).isoformat(), "reason": "Wrong category"})
    assert r.status_code == 200
    u = r.json()
    assert u["amount"] == "16500.00" and u["category_name_snapshot"] == "Packaging"
    assert u["description"] == "Boxes" and u["payment_method"] == "bank_transfer"
    assert u["transaction_date"] == days_ago(1).isoformat()
    audit = client.get("/audit-logs", params={"entity_type": "expense", "entity_id": e["id"]}).json()
    upd = next(a for a in audit if a["action"] == "update")
    assert upd["previous_value"]["amount"] == "15000.00" and upd["new_value"]["amount"] == "16500.00"
    assert upd["previous_value"]["category"] == "Groceries" and upd["new_value"]["category"] == "Packaging"
    assert upd["reason"] == "Wrong category" and upd["user_name"] == "Owner"
    assert client.patch(f"/expenses/{e['id']}", json={"amount": "0"}).status_code == 422


def test_void_expense_keeps_record_and_excludes_from_totals(client):
    e = spend(client, "Salary", "10000").json()
    spend(client, "Groceries", "2000")
    r = client.post(f"/expenses/{e['id']}/void", json={"reason": "Duplicate"})
    assert r.status_code == 200 and r.json()["status"] == "voided"
    assert client.post(f"/expenses/{e['id']}/void").status_code == 409
    assert client.patch(f"/expenses/{e['id']}", json={"amount": "1"}).status_code == 409
    assert client.get(f"/expenses/{e['id']}").status_code == 200  # still accessible for audit
    overview = client.get("/analytics/overview", params={"period": "today"}).json()
    assert overview["current"]["total_expenses"] == "2000.00"
    assert client.delete(f"/expenses/{e['id']}").status_code == 405


def test_expense_filters(client):
    cats = expense_cats(client)
    spend(client, "Groceries", "100", on=days_ago(5), method="cash")
    spend(client, "Salary", "200", on=days_ago(2), method="bank_transfer")
    v = spend(client, "Packaging", "300", on=days_ago(1)).json()
    client.post(f"/expenses/{v['id']}/void")

    def q(**p):
        return client.get("/expenses", params=p).json()["total"]

    assert q() == 3
    assert q(category_id=cats["Salary"]) == 1
    assert q(payment_method="cash") == 1
    assert q(status="voided") == 1
    assert q(start=days_ago(3).isoformat(), end=days_ago(0).isoformat()) == 2


# ------------------------------------------------------------------ daily submission
def _daily_body(client, key=None, **over):
    prods = products_by_name(client)
    cats = expense_cats(client)
    body = {
        "idempotency_key": key or uuid.uuid4().hex,
        "sales": {
            "items": [{"product_id": prods["Oreo Banana Bread"]["id"], "quantity": 3},
                      {"product_id": prods["Classic Vanilla Cupcakes"]["id"], "quantity": 4},
                      {"product_id": prods["Oreo Milkshake"]["id"], "quantity": 2}],
            "payments": [{"payment_method": "cash", "amount": "21000"}],
        },
        "expenses": [{"category_id": cats["Groceries"], "amount": "10000", "description": "Flour, butter"},
                     {"category_id": cats["Packaging"], "amount": "5000"}],
    }
    body.update(over)
    return body


def test_daily_submit_persists_sales_payments_and_expenses_together(client):
    r = client.post("/daily-activity/submit", json=_daily_body(client))
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["duplicate"] is False
    assert d["total_sales"] == "21000.00" and d["total_expenses"] == "15000.00"
    assert d["amount_received"] == "21000.00" and d["outstanding_sales"] == "0.00"
    assert d["sales_less_expenses"] == "6000.00"
    assert len(d["expenses"]) == 2 and d["sales_entry"]["item_count"] == 3
    assert client.get("/sales").json()["total"] == 1 and client.get("/expenses").json()["total"] == 2
    day = client.get("/daily-activity").json()
    assert day["status"] == "submitted" and day["sales_count"] == 1 and day["expense_count"] == 2


def test_daily_submit_retry_does_not_duplicate(client):
    body = _daily_body(client, key="retry-key-12345")
    first = client.post("/daily-activity/submit", json=body).json()
    second = client.post("/daily-activity/submit", json=body).json()
    third = client.post("/daily-activity/submit", json=body).json()
    assert first["duplicate"] is False and second["duplicate"] is True and third["duplicate"] is True
    assert second["sales_entry"]["id"] == first["sales_entry"]["id"]
    assert [e["id"] for e in second["expenses"]] == [e["id"] for e in first["expenses"]]
    assert client.get("/sales").json()["total"] == 1 and client.get("/expenses").json()["total"] == 2


def test_daily_submit_concurrent_double_tap_creates_one_set(client):
    body = _daily_body(client, key="race-key-98765")
    results, errors = [], []

    def worker():
        try:
            c = _login(_make_client(), OWNER_EMAIL, OWNER_PASSWORD)
            results.append(c.post("/daily-activity/submit", json=body))
        except Exception as e:  # pragma: no cover
            errors.append(e)

    threads = [threading.Thread(target=worker) for _ in range(5)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert not errors
    assert all(r.status_code == 200 for r in results), [r.text for r in results if r.status_code != 200]
    assert len({r.json()["sales_entry"]["id"] for r in results}) == 1
    assert client.get("/sales").json()["total"] == 1 and client.get("/expenses").json()["total"] == 2


def test_daily_submit_is_atomic(client):
    body = _daily_body(client)
    body["sales"]["items"].append({"product_id": 99999, "quantity": 1})  # invalid -> whole submit fails
    r = client.post("/daily-activity/submit", json=body)
    assert r.status_code == 422
    assert client.get("/sales").json()["total"] == 0
    assert client.get("/expenses").json()["total"] == 0  # expenses rolled back too
    body2 = _daily_body(client)
    body2["expenses"].append({"category_id": 99999, "amount": "10"})  # bad expense -> sales rolled back
    assert client.post("/daily-activity/submit", json=body2).status_code == 422
    assert client.get("/sales").json()["total"] == 0 and client.get("/expenses").json()["total"] == 0


def test_expense_only_day_creates_no_artificial_sales(client):
    cats = expense_cats(client)
    body = {"idempotency_key": uuid.uuid4().hex, "sales": None,
            "expenses": [{"category_id": cats["Salary"], "amount": "10000"}]}
    d = client.post("/daily-activity/submit", json=body).json()
    assert d["sales_entry"] is None and d["total_sales"] == "0.00"
    assert d["total_expenses"] == "10000.00" and d["sales_less_expenses"] == "-10000.00"
    assert client.get("/sales").json()["total"] == 0


def test_daily_submit_requires_something_to_record(client):
    r = client.post("/daily-activity/submit", json={"idempotency_key": uuid.uuid4().hex, "expenses": []})
    assert r.status_code == 422 and r.json()["error"]["code"] == "nothing_to_record"


def test_daily_submit_with_outstanding_sales(client):
    body = _daily_body(client)
    body["sales"]["payments"] = [{"payment_method": "cash", "amount": "8000"}]
    d = client.post("/daily-activity/submit", json=body).json()
    assert d["amount_received"] == "8000.00" and d["outstanding_sales"] == "13000.00"


def test_daily_submit_rejects_unconfirmed_prices(fresh_client):
    prods = products_by_name(fresh_client)
    body = {"idempotency_key": uuid.uuid4().hex,
            "sales": {"items": [{"product_id": prods["Oreo Banana Bread"]["id"], "quantity": 1}]}}
    r = fresh_client.post("/daily-activity/submit", json=body)
    assert r.status_code == 422 and r.json()["error"]["code"] == "price_not_confirmed"


def test_multiple_submissions_on_same_business_date(client):
    a = client.post("/daily-activity/submit", json=_daily_body(client)).json()
    b = client.post("/daily-activity/submit", json=_daily_body(client)).json()
    assert a["sales_entry"]["id"] != b["sales_entry"]["id"]
    assert client.get("/sales").json()["total"] == 2 and client.get("/expenses").json()["total"] == 4


def test_no_activity_confirmation(client):
    assert client.get("/daily-activity").json()["status"] == "pending"
    r = client.post("/daily-activity/confirm-no-activity", json={})
    assert r.status_code == 200 and r.json()["status"] == "no_activity"
    assert client.get("/daily-activity").json()["status"] == "no_activity"
    assert client.get("/sales").json()["total"] == 0  # no zero-value transactions created
    spend(client, "Groceries", "10")
    assert client.get("/daily-activity").json()["status"] == "submitted"
    assert client.post("/daily-activity/confirm-no-activity", json={}).status_code == 409
