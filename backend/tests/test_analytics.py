"""Analytics endpoints: overview, trends, category/product/expense breakdowns, weekly & monthly summaries."""
from datetime import date, timedelta

from tests.conftest import today
from tests.helpers import categories_by_name, days_ago, products_by_name, sell, spend


def test_overview_empty_state(client):
    r = client.get("/analytics/overview", params={"period": "this_month"})
    assert r.status_code == 200
    body = r.json()
    assert body["has_data"] is False
    assert body["has_any_data"] is False
    assert body["current"]["total_sales"] == "0.00"
    assert body["current"]["total_expenses"] == "0.00"
    assert body["current"]["amount_received"] == "0.00"
    assert body["current"]["outstanding_sales"] == "0.00"
    assert body["current"]["sales_less_expenses"] == "0.00"
    assert body["current"]["recorded_cash_movement"] == "0.00"
    # Undefined percentage change when previous period is zero
    assert body["changes"]["total_sales"] is None
    assert body["changes"]["total_expenses"] is None


def test_overview_totals_changes_and_void_exclusion(client):
    # Yesterday (previous period for period=today): 10,000 sales, 4,000 expenses
    sell(client, {"Classic Banana Bread": 4}, on=days_ago(1), payments=[{"payment_method": "cash", "amount": "10000"}])
    spend(client, "Groceries", "4000", on=days_ago(1), method="cash")

    # Today: 21,000 sales (15,000 paid, 6,000 outstanding), 5,000 known-method expense + 2,000 unknown-method expense
    sell(
        client,
        {"Oreo Banana Bread": 3, "Classic Vanilla Cupcakes": 4, "Oreo Milkshake": 2},
        on=today(),
        payments=[
            {"payment_method": "cash", "amount": "10000"},
            {"payment_method": "bank_transfer", "amount": "5000"},
        ],
    )
    spend(client, "Packaging", "5000", on=today(), method="cash")
    spend(client, "Miscellaneous", "2000", on=today())

    # Voided sale and voided expense today must NOT affect analytics
    v_sale = sell(client, {"Biscoff Milkshake": 2}, on=today(), payments=[{"payment_method": "pos", "amount": "7000"}]).json()
    client.post(f"/sales/{v_sale['id']}/void", json={"reason": "Test void"})
    v_exp = spend(client, "Salary", "9000", on=today(), method="bank_transfer").json()
    client.post(f"/expenses/{v_exp['id']}/void", json={"reason": "Test void"})

    r = client.get("/analytics/overview", params={"period": "today"})
    assert r.status_code == 200
    body = r.json()
    assert body["has_data"] is True and body["has_any_data"] is True
    cur = body["current"]
    assert cur["total_sales"] == "21000.00"
    assert cur["total_expenses"] == "7000.00"
    assert cur["amount_received"] == "15000.00"
    assert cur["outstanding_sales"] == "6000.00"
    assert cur["sales_less_expenses"] == "14000.00"
    # Recorded cash movement = 15,000 known customer payments - 5,000 known expense payments
    assert cur["recorded_cash_movement"] == "10000.00"
    assert cur["sales_count"] == 1 and cur["expense_count"] == 2

    prev = body["previous"]
    assert prev["total_sales"] == "10000.00" and prev["total_expenses"] == "4000.00"
    # +110.0% sales, +75.0% expenses
    assert body["changes"]["total_sales"] == "110.0"
    assert body["changes"]["total_expenses"] == "75.0"


def test_later_payment_counts_on_received_on_date(client):
    # Sale dated 5 days ago, paid today
    s = sell(client, {"Oreo Banana Bread": 2}, on=days_ago(5), payment_recorded=True).json()
    assert client.post(
        f"/sales/{s['id']}/payments",
        json={"payment_method": "bank_transfer", "amount": "6000", "received_on": today().isoformat()},
    ).status_code == 201

    ov_today = client.get("/analytics/overview", params={"period": "today"}).json()
    assert ov_today["current"]["total_sales"] == "0.00"
    assert ov_today["current"]["amount_received"] == "6000.00"
    assert ov_today["has_data"] is True

    ov_sale_day = client.get(
        "/analytics/overview",
        params={"period": "custom", "start": days_ago(5).isoformat(), "end": days_ago(5).isoformat()},
    ).json()
    assert ov_sale_day["current"]["total_sales"] == "6000.00"
    assert ov_sale_day["current"]["amount_received"] == "0.00"
    assert ov_sale_day["current"]["outstanding_sales"] == "0.00"


def test_sales_trend_day_and_week_granularity(client):
    start = days_ago(10)
    end = today()
    sell(client, {"Oreo Banana Bread": 2}, on=start)
    spend(client, "Groceries", "1500", on=days_ago(5))
    sell(client, {"Vanilla Milkshake": 1}, on=end)

    day_res = client.get(
        "/analytics/sales-trend",
        params={"period": "custom", "start": start.isoformat(), "end": end.isoformat(), "granularity": "day"},
    )
    assert day_res.status_code == 200
    pts = day_res.json()["points"]
    assert len(pts) == 11
    assert pts[0]["sales"] == "6000.00" and pts[0]["expenses"] == "0.00"
    assert pts[5]["sales"] == "0.00" and pts[5]["expenses"] == "1500.00"
    assert pts[-1]["sales"] == "2500.00"

    wk_res = client.get(
        "/analytics/sales-trend",
        params={"period": "custom", "start": start.isoformat(), "end": end.isoformat(), "granularity": "week"},
    )
    assert wk_res.status_code == 200
    wk_pts = wk_res.json()["points"]
    assert wk_res.json()["granularity"] == "week"
    assert sum(float(p["sales"]) for p in wk_pts) == 8500.0
    assert sum(float(p["expenses"]) for p in wk_pts) == 1500.0


def test_revenue_by_category_and_product_with_reclassification(client):
    cats = categories_by_name(client)
    sell(client, {"Oreo Banana Bread": 2, "Classic Vanilla Cupcakes": 4}, on=days_ago(1))  # 6000 + 6000 = 12000
    # Reclassify Oreo Banana Bread into Cookies, then sell 1 more today
    pid = products_by_name(client)["Oreo Banana Bread"]["id"]
    client.patch(f"/products/{pid}", json={"category_id": cats["Cookies"]["id"]})
    sell(client, {"Oreo Banana Bread": 1}, on=today())  # 3000 in Cookies

    params = {"period": "custom", "start": days_ago(1).isoformat(), "end": today().isoformat()}
    cat_res = client.get("/analytics/revenue-by-category", params=params)
    assert cat_res.status_code == 200
    cat_body = cat_res.json()
    assert cat_body["total_revenue"] == "15000.00"
    assert cat_body["total_units"] == 7
    rows_by_name = {r["category_name"]: r for r in cat_body["rows"]}
    # All 5 active categories present, including zero-revenue ones
    assert len(rows_by_name) == 5
    assert rows_by_name["Banana Bread"]["revenue"] == "6000.00" and rows_by_name["Banana Bread"]["percentage"] == "40.0"
    assert rows_by_name["Cupcakes"]["revenue"] == "6000.00" and rows_by_name["Cupcakes"]["percentage"] == "40.0"
    assert rows_by_name["Cookies"]["revenue"] == "3000.00" and rows_by_name["Cookies"]["percentage"] == "20.0"
    assert rows_by_name["Milkshakes"]["revenue"] == "0.00"

    # Unfiltered product breakdown merges reclassified product across period
    prod_all = client.get("/analytics/revenue-by-product", params={**params, "sort": "revenue_desc"}).json()
    assert prod_all["total_revenue"] == "15000.00"
    assert len(prod_all["rows"]) == 2
    assert prod_all["rows"][0]["product_name"] == "Oreo Banana Bread"
    assert prod_all["rows"][0]["revenue"] == "9000.00" and prod_all["rows"][0]["units"] == 3
    assert prod_all["rows"][0]["pct_of_total"] == "60.0"

    # Filtered by category_id shows only sales in that category
    prod_cookies = client.get(
        "/analytics/revenue-by-product",
        params={**params, "category_id": cats["Cookies"]["id"], "sort": "units_asc"},
    ).json()
    assert prod_cookies["category_name"] == "Cookies"
    assert prod_cookies["category_revenue"] == "3000.00"
    assert len(prod_cookies["rows"]) == 1
    assert prod_cookies["rows"][0]["units"] == 1
    assert prod_cookies["rows"][0]["pct_of_category"] == "100.0"


def test_expenses_by_category_returns_all_four_categories(client):
    spend(client, "Groceries", "6000", on=today())
    spend(client, "Packaging", "4000", on=today())
    spend(client, "Groceries", "3000", on=days_ago(1))

    r = client.get("/analytics/expenses-by-category", params={"period": "today"})
    assert r.status_code == 200
    body = r.json()
    assert body["total_expenses"] == "10000.00"
    by_name = {row["category_name"]: row for row in body["rows"]}
    assert list(by_name) == ["Packaging", "Salary", "Groceries", "Miscellaneous"]
    assert by_name["Groceries"]["amount"] == "6000.00"
    assert by_name["Groceries"]["percentage"] == "60.0"
    assert by_name["Groceries"]["previous_amount"] == "3000.00"
    assert by_name["Groceries"]["change_pct"] == "100.0"
    assert by_name["Packaging"]["amount"] == "4000.00" and by_name["Packaging"]["change_pct"] is None
    assert by_name["Salary"]["amount"] == "0.00"


def test_weekly_and_monthly_summaries(client):
    d = today()
    # Record a sale and expense today
    sell(client, {"Oreo Banana Bread": 4}, on=d, payments=[{"payment_method": "cash", "amount": "12000"}])
    spend(client, "Packaging", "3000", on=d, method="cash")

    wk = client.get("/analytics/weekly-summary", params={"week_of": d.isoformat()})
    assert wk.status_code == 200
    w = wk.json()
    assert w["has_data"] is True
    assert w["current"]["total_sales"] == "12000.00"
    assert w["current"]["total_expenses"] == "3000.00"
    assert w["best_sales_day"] == {"date": d.isoformat(), "amount": "12000.00"}
    assert w["highest_expense_day"] == {"date": d.isoformat(), "amount": "3000.00"}
    assert w["top_category"]["category_name"] == "Banana Bread"
    assert w["top_product"]["product_name"] == "Oreo Banana Bread"
    assert len(w["trend"]) == 7

    mon_str = f"{d.year:04d}-{d.month:02d}"
    mo = client.get("/analytics/monthly-summary", params={"month": mon_str})
    assert mo.status_code == 200
    m = mo.json()
    assert m["current"]["total_sales"] == "12000.00"
    assert m["top_product"]["product_name"] == "Oreo Banana Bread"

    # Invalid month pattern / out of range rejected
    assert client.get("/analytics/monthly-summary", params={"month": "2026-13"}).status_code == 422
    assert client.get("/analytics/monthly-summary", params={"month": "1999-01"}).status_code == 422


def test_custom_period_validation(client):
    r = client.get("/analytics/overview", params={"period": "custom"})
    assert r.status_code == 422 and r.json()["error"]["code"] == "invalid_period"
    r2 = client.get(
        "/analytics/overview",
        params={"period": "custom", "start": today().isoformat(), "end": (today() - timedelta(days=2)).isoformat()},
    )
    assert r2.status_code == 422 and r2.json()["error"]["code"] == "invalid_period"
