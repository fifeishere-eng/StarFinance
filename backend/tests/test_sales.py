"""Sales recording: calculations, payments, historical snapshots, idempotency, corrections, voiding."""
import uuid
from decimal import Decimal

from tests.conftest import today
from tests.helpers import categories_by_name, days_ago, products_by_name, sell

MIXED = {"Oreo Banana Bread": 3, "Classic Vanilla Cupcakes": 4, "Oreo Milkshake": 2}  # PRD example = 21,000


def test_single_product_sale_calculates_subtotal_and_total(client):
    r = sell(client, {"Oreo Banana Bread": 3})
    assert r.status_code == 201
    s = r.json()
    assert s["total_amount"] == "9000.00"
    item = s["items"][0]
    assert item["quantity"] == 3 and item["unit_price_snapshot"] == "3000.00" and item["subtotal"] == "9000.00"
    assert item["product_name_snapshot"] == "Oreo Banana Bread"
    assert item["category_name_snapshot"] == "Banana Bread"
    assert s["status"] == "active" and s["created_by_name"] == "Owner"


def test_multiple_products_across_categories(client):
    s = sell(client, MIXED).json()
    assert s["total_amount"] == "21000.00"
    assert s["item_count"] == 3 and s["unit_count"] == 9
    by_name = {i["product_name_snapshot"]: i for i in s["items"]}
    assert by_name["Oreo Banana Bread"]["subtotal"] == "9000.00"
    assert by_name["Classic Vanilla Cupcakes"]["subtotal"] == "6000.00"
    assert by_name["Oreo Milkshake"]["subtotal"] == "6000.00"
    assert by_name["Classic Vanilla Cupcakes"]["category_name_snapshot"] == "Cupcakes"


def test_selling_price_comes_from_catalogue_not_client(client):
    prods = products_by_name(client)
    body = {"items": [{"product_id": prods["Oreo Banana Bread"]["id"], "quantity": 1, "unit_price": "1"}],
            "total_amount": "1.00"}
    r = client.post("/sales", json=body)
    assert r.status_code == 201
    assert r.json()["total_amount"] == "3000.00"  # client-provided price/total ignored


def test_expected_total_mismatch_is_rejected(client):
    r = sell(client, {"Oreo Banana Bread": 1}, expected_total="2000")
    assert r.status_code == 409 and r.json()["error"]["code"] == "total_mismatch"
    assert client.get("/sales").json()["total"] == 0
    assert sell(client, {"Oreo Banana Bread": 1}, expected_total="3000").status_code == 201


def test_quantity_validation(client):
    pid = products_by_name(client)["Oreo Banana Bread"]["id"]
    for bad in (0, -1, 1.5, "abc", 10**7):
        r = client.post("/sales", json={"items": [{"product_id": pid, "quantity": bad}]})
        assert r.status_code == 422, bad
    assert client.post("/sales", json={"items": []}).status_code == 422
    assert client.post("/sales", json={"items": [{"product_id": 99999, "quantity": 1}]}).json()["error"]["code"] \
        == "product_not_found"


def test_duplicate_product_lines_are_merged(client):
    pid = products_by_name(client)["Oreo Banana Bread"]["id"]
    r = client.post("/sales", json={"items": [{"product_id": pid, "quantity": 1}, {"product_id": pid, "quantity": 2}]})
    s = r.json()
    assert len(s["items"]) == 1 and s["items"][0]["quantity"] == 3 and s["total_amount"] == "9000.00"


def test_future_date_rejected(client):
    r = sell(client, {"Oreo Banana Bread": 1}, on=days_ago(-1))
    assert r.status_code == 422 and r.json()["error"]["code"] == "future_date"


# ------------------------------------------------------------------ payments
def test_full_payment_breakdown(client):
    s = sell(client, MIXED, payments=[
        {"payment_method": "cash", "amount": "8000"},
        {"payment_method": "bank_transfer", "amount": "10000"},
        {"payment_method": "pos", "amount": "3000"}]).json()
    assert s["amount_received"] == "21000.00" and s["outstanding_amount"] == "0.00"
    assert s["payment_status"] == "paid"
    assert s["payment_methods"] == ["bank_transfer", "cash", "pos"]
    assert len(s["payments"]) == 3


def test_partial_payment_and_outstanding_balance(client):
    s = sell(client, MIXED, payments=[{"payment_method": "cash", "amount": "5000"}]).json()
    assert s["amount_received"] == "5000.00" and s["outstanding_amount"] == "16000.00"
    assert s["payment_status"] == "partial"


def test_unpaid_credit_vs_payment_not_recorded(client):
    credit = sell(client, {"Oreo Banana Bread": 1}, payment_recorded=True).json()
    assert credit["payment_status"] == "unpaid" and credit["outstanding_amount"] == "3000.00"
    assert credit["payments"] == []
    unrecorded = sell(client, {"Oreo Banana Bread": 1}).json()
    # not assumed paid: balance is outstanding and labelled as unrecorded
    assert unrecorded["payment_status"] == "unrecorded" and unrecorded["outstanding_amount"] == "3000.00"


def test_payment_exceeding_total_is_rejected(client):
    r = sell(client, {"Oreo Banana Bread": 1}, payments=[{"payment_method": "cash", "amount": "3000.01"}])
    assert r.status_code == 422 and r.json()["error"]["code"] == "payment_exceeds_total"
    assert client.get("/sales").json()["total"] == 0
    r = sell(client, {"Oreo Banana Bread": 1}, payments=[{"payment_method": "cash", "amount": "2000"},
                                                          {"payment_method": "pos", "amount": "1500"}])
    assert r.status_code == 422  # multiple payments are summed


def test_invalid_payment_inputs(client):
    for p in ({"payment_method": "cash", "amount": "0"}, {"payment_method": "cash", "amount": "-5"},
              {"payment_method": "bitcoin", "amount": "5"}):
        assert sell(client, {"Oreo Banana Bread": 1}, payments=[p]).status_code == 422


def test_later_payment_is_recorded_against_original_sale(client):
    s = sell(client, MIXED, payments=[{"payment_method": "cash", "amount": "5000"}], on=days_ago(3)).json()
    r = client.post(f"/sales/{s['id']}/payments", json={"payment_method": "bank_transfer", "amount": "6000"})
    assert r.status_code == 201
    updated = r.json()
    assert updated["id"] == s["id"]  # same sales entry, not a new sale
    assert updated["amount_received"] == "11000.00" and updated["outstanding_amount"] == "10000.00"
    assert updated["payment_status"] == "partial"
    later = updated["payments"][-1]
    assert later["received_on"] == today().isoformat()  # own payment date
    assert later["payment_method"] == "bank_transfer"
    assert updated["transaction_date"] == days_ago(3).isoformat()
    assert len(client.get(f"/sales/{s['id']}/payments").json()) == 2
    # settle the rest
    r = client.post(f"/sales/{s['id']}/payments", json={"payment_method": "cash", "amount": "10000"})
    assert r.json()["payment_status"] == "paid" and r.json()["outstanding_amount"] == "0.00"


def test_later_payment_cannot_exceed_outstanding(client):
    s = sell(client, MIXED, payments=[{"payment_method": "cash", "amount": "20000"}]).json()
    r = client.post(f"/sales/{s['id']}/payments", json={"payment_method": "cash", "amount": "1000.01"})
    assert r.status_code == 422 and r.json()["error"]["code"] == "payment_exceeds_outstanding"
    assert client.get(f"/sales/{s['id']}").json()["amount_received"] == "20000.00"


def test_voiding_a_payment_restores_the_outstanding_balance(client):
    s = sell(client, MIXED, payments=[{"payment_method": "cash", "amount": "21000"}]).json()
    pid = s["payments"][0]["id"]
    r = client.post(f"/sales/{s['id']}/payments/{pid}/void", json={"reason": "Typo"})
    assert r.status_code == 200
    v = r.json()
    assert v["amount_received"] == "0.00" and v["outstanding_amount"] == "21000.00"
    assert v["payments"][0]["status"] == "voided"
    assert client.post(f"/sales/{s['id']}/payments/{pid}/void").status_code == 409
    audit = client.get("/audit-logs", params={"entity_type": "payment", "entity_id": pid}).json()
    assert {a["action"] for a in audit} == {"create", "void"} or {a["action"] for a in audit} == {"void"}


# ------------------------------------------------------------------ historical protection
def test_historical_price_is_preserved_after_price_change(client):
    first = sell(client, {"Oreo Banana Bread": 2}, on=days_ago(2)).json()
    pid = products_by_name(client)["Oreo Banana Bread"]["id"]
    assert client.patch(f"/products/{pid}", json={"selling_price": "3500"}).status_code == 200
    second = sell(client, {"Oreo Banana Bread": 2}).json()
    old = client.get(f"/sales/{first['id']}").json()
    assert old["items"][0]["unit_price_snapshot"] == "3000.00" and old["total_amount"] == "6000.00"
    assert second["items"][0]["unit_price_snapshot"] == "3500.00" and second["total_amount"] == "7000.00"


def test_historical_category_and_name_preserved_after_reclassification_and_rename(client):
    cats = categories_by_name(client)
    first = sell(client, {"Oreo Banana Bread": 1}).json()
    pid = products_by_name(client)["Oreo Banana Bread"]["id"]
    client.patch(f"/products/{pid}", json={"category_id": cats["Cookies"]["id"], "product_name": "Oreo Loaf"})
    old = client.get(f"/sales/{first['id']}").json()["items"][0]
    assert old["category_name_snapshot"] == "Banana Bread"
    assert old["category_id"] == cats["Banana Bread"]["id"]
    assert old["product_name_snapshot"] == "Oreo Banana Bread"
    new = sell(client, {"Oreo Loaf": 1}).json()["items"][0]
    assert new["category_name_snapshot"] == "Cookies"


def test_archived_product_remains_in_history(client):
    s = sell(client, {"Red Velvet Cookies": 2}).json()
    pid = products_by_name(client)["Red Velvet Cookies"]["id"]
    client.post(f"/products/{pid}/archive")
    got = client.get(f"/sales/{s['id']}").json()
    assert got["items"][0]["product_name_snapshot"] == "Red Velvet Cookies"
    assert got["total_amount"] == "3600.00"


# ------------------------------------------------------------------ idempotency
def test_duplicate_submission_with_same_key_creates_one_record(client):
    prods = products_by_name(client)
    body = {"items": [{"product_id": prods["Oreo Banana Bread"]["id"], "quantity": 2}],
            "idempotency_key": uuid.uuid4().hex}
    first = client.post("/sales", json=body)
    second = client.post("/sales", json=body)
    assert first.status_code == 201 and second.status_code == 200
    assert first.json()["id"] == second.json()["id"]
    assert client.get("/sales").json()["total"] == 1


def test_multiple_sales_on_same_date_are_allowed(client):
    a = sell(client, {"Oreo Banana Bread": 1}).json()
    b = sell(client, {"Oreo Banana Bread": 1}).json()
    assert a["id"] != b["id"]
    assert client.get("/sales").json()["total"] == 2


# ------------------------------------------------------------------ corrections / void / audit
def test_edit_sale_quantity_keeps_snapshot_price_and_logs_audit(client):
    s = sell(client, {"Oreo Banana Bread": 3}, payments=[{"payment_method": "cash", "amount": "3000"}]).json()
    pid = products_by_name(client)["Oreo Banana Bread"]["id"]
    client.patch(f"/products/{pid}", json={"selling_price": "4000"})  # price changes after the sale
    item_id = s["items"][0]["id"]
    r = client.patch(f"/sales/{s['id']}", json={"items": [{"id": item_id, "quantity": 5}], "reason": "Miscount"})
    assert r.status_code == 200
    e = r.json()
    assert e["items"][0]["quantity"] == 5
    assert e["items"][0]["unit_price_snapshot"] == "3000.00"  # original price kept
    assert e["total_amount"] == "15000.00" and e["outstanding_amount"] == "12000.00"
    audit = client.get("/audit-logs", params={"entity_type": "sales_entry", "entity_id": s["id"]}).json()
    upd = next(a for a in audit if a["action"] == "update")
    assert upd["previous_value"]["total_amount"] == "9000.00" and upd["new_value"]["total_amount"] == "15000.00"
    assert upd["reason"] == "Miscount" and upd["user_name"] == "Owner" and upd["created_at"]


def test_edit_sale_add_and_remove_items(client):
    s = sell(client, {"Oreo Banana Bread": 1, "Vanilla Milkshake": 1}).json()
    milk_id = next(i["id"] for i in s["items"] if i["product_name_snapshot"] == "Vanilla Milkshake")
    cookie = products_by_name(client)["Red Velvet Cookies"]["id"]
    r = client.patch(f"/sales/{s['id']}", json={"items": [
        {"id": milk_id, "quantity": 2}, {"product_id": cookie, "quantity": 3}]})
    e = r.json()
    names = {i["product_name_snapshot"]: i for i in e["items"]}
    assert set(names) == {"Vanilla Milkshake", "Red Velvet Cookies"}  # Oreo Banana Bread removed
    assert e["total_amount"] == str(Decimal("2500") * 2 + Decimal("1800") * 3) + ".00"


def test_edit_cannot_drop_total_below_recorded_payments(client):
    s = sell(client, MIXED, payments=[{"payment_method": "cash", "amount": "21000"}]).json()
    item = s["items"][0]["id"]
    r = client.patch(f"/sales/{s['id']}", json={"items": [{"id": item, "quantity": 1}]})
    assert r.status_code == 422 and r.json()["error"]["code"] == "payments_exceed_total"
    assert client.get(f"/sales/{s['id']}").json()["total_amount"] == "21000.00"  # unchanged


def test_edit_sale_date(client):
    s = sell(client, {"Oreo Banana Bread": 1}).json()
    r = client.patch(f"/sales/{s['id']}", json={"transaction_date": days_ago(1).isoformat()})
    assert r.json()["transaction_date"] == days_ago(1).isoformat()
    assert client.patch(f"/sales/{s['id']}", json={"transaction_date": days_ago(-2).isoformat()}).status_code == 422


def test_void_sale_keeps_record_and_blocks_further_changes(client):
    s = sell(client, {"Oreo Banana Bread": 1}).json()
    r = client.post(f"/sales/{s['id']}/void", json={"reason": "Entered twice"})
    assert r.status_code == 200
    v = r.json()
    assert v["status"] == "voided" and v["void_reason"] == "Entered twice" and v["voided_at"]
    assert v["items"][0]["quantity"] == 1  # not erased
    assert client.get(f"/sales/{s['id']}").status_code == 200
    assert client.post(f"/sales/{s['id']}/void").status_code == 409
    assert client.patch(f"/sales/{s['id']}", json={"notes": "x"}).status_code == 409
    assert client.post(f"/sales/{s['id']}/payments",
                       json={"payment_method": "cash", "amount": "100"}).status_code == 409
    audit = client.get("/audit-logs", params={"entity_type": "sales_entry", "entity_id": s["id"]}).json()
    assert [a["action"] for a in audit] == ["void", "create"]
    assert audit[0]["previous_value"]["status"] == "active" and audit[0]["new_value"]["status"] == "voided"


def test_there_is_no_hard_delete_endpoint_for_sales(client):
    s = sell(client, {"Oreo Banana Bread": 1}).json()
    assert client.delete(f"/sales/{s['id']}").status_code == 405


# ------------------------------------------------------------------ listing / filters
def test_sales_listing_filters_and_pagination(client):
    sell(client, {"Oreo Banana Bread": 1}, on=days_ago(5), payments=[{"payment_method": "cash", "amount": "3000"}])
    sell(client, {"Vanilla Milkshake": 2}, on=days_ago(3), payments=[{"payment_method": "pos", "amount": "1000"}])
    last = sell(client, {"Red Velvet Cookies": 1}, on=days_ago(1), payment_recorded=True).json()
    client.post(f"/sales/{last['id']}/void")
    cats = categories_by_name(client)
    prods = products_by_name(client)

    def q(**p):
        return client.get("/sales", params=p).json()

    assert q()["total"] == 3
    assert [s["transaction_date"] for s in q()["items"]] == sorted(
        [s["transaction_date"] for s in q()["items"]], reverse=True)
    assert q(start=days_ago(4).isoformat(), end=days_ago(2).isoformat())["total"] == 1
    assert q(product_id=prods["Vanilla Milkshake"]["id"])["total"] == 1
    assert q(category_id=cats["Banana Bread"]["id"])["total"] == 1
    assert q(payment_method="pos")["total"] == 1
    assert q(status="voided")["total"] == 1 and q(status="active")["total"] == 2
    assert q(payment_status="paid")["total"] == 1
    assert q(payment_status="partial")["total"] == 1
    assert q(payment_status="unpaid")["total"] == 1
    page = q(page=1, page_size=2)
    assert len(page["items"]) == 2 and page["total"] == 3 and q(page=2, page_size=2)["items"].__len__() == 1


def test_get_unknown_sale_is_404_with_structured_error(client):
    r = client.get("/sales/999999")
    assert r.status_code == 404 and r.json()["error"]["code"] == "not_found"
