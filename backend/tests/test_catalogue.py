"""Product categories, products, price management, archiving and deletion."""
from tests.helpers import categories_by_name, expense_cats, products_by_name, sell


# ------------------------------------------------------------------ seed data
def test_seeded_categories_and_products(fresh_client):
    cats = categories_by_name(fresh_client)
    assert list(cats) == ["Banana Bread", "Cookies", "Cupcakes", "Rice Krispie Treats", "Milkshakes"]
    assert {n: c["product_count"] for n, c in cats.items()} == {
        "Banana Bread": 4, "Cookies": 3, "Cupcakes": 2, "Rice Krispie Treats": 2, "Milkshakes": 3}
    prods = products_by_name(fresh_client)
    assert len(prods) == 14
    for p in prods.values():
        assert p["category_id"] == cats[p["category_name"]]["id"]  # real FK relationship
        assert p["is_placeholder_price"] is True
        assert p["sellable"] is False  # placeholder prices are not usable for sales
    assert prods["Oreo Banana Bread"]["selling_price"] == "3000.00"
    assert prods["Oreo Banana Bread"]["category_name"] == "Banana Bread"
    assert prods["Biscoff Milkshake"]["selling_price"] == "3500.00"


def test_each_menu_item_is_an_independent_product(fresh_client):
    prods = products_by_name(fresh_client)
    bread = [n for n, p in prods.items() if p["category_name"] == "Banana Bread"]
    assert sorted(bread) == sorted(["Classic Banana Bread", "Oreo Banana Bread",
                                    "Chocolate Swirl Banana Bread", "Oreo Swirl Madness"])


def test_expense_categories_are_exactly_the_four_predefined(client):
    assert list(expense_cats(client)) == ["Packaging", "Salary", "Groceries", "Miscellaneous"]


def test_seed_is_idempotent(db, seeded):
    from app.models import Product, ProductCategory
    from app.seed import seed_catalogue

    seed_catalogue(db, seeded)
    db.commit()
    assert db.query(ProductCategory).count() == 5
    assert db.query(Product).count() == 14


# ------------------------------------------------------------------ placeholder prices
def test_placeholder_product_cannot_be_sold_until_confirmed(fresh_client):
    r = sell(fresh_client, {"Oreo Banana Bread": 1})
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "price_not_confirmed"

    pid = products_by_name(fresh_client)["Oreo Banana Bread"]["id"]
    r = fresh_client.post(f"/products/{pid}/confirm-price")  # explicit confirm of existing price
    assert r.status_code == 200
    assert r.json()["is_placeholder_price"] is False and r.json()["sellable"] is True
    assert sell(fresh_client, {"Oreo Banana Bread": 1}).status_code == 201


def test_confirm_price_with_replacement_records_history(fresh_client):
    pid = products_by_name(fresh_client)["Classic Banana Bread"]["id"]
    r = fresh_client.post(f"/products/{pid}/confirm-price", json={"selling_price": "2800"})
    assert r.status_code == 200
    assert r.json()["selling_price"] == "2800.00" and r.json()["is_placeholder_price"] is False
    hist = fresh_client.get(f"/products/{pid}/price-history").json()
    assert [h["change_type"] for h in hist] == ["change", "initial"]
    assert hist[0]["previous_price"] == "2500.00" and hist[0]["new_price"] == "2800.00"


def test_confirming_same_price_is_recorded_as_confirmation(fresh_client):
    pid = products_by_name(fresh_client)["Red Velvet Cookies"]["id"]
    fresh_client.post(f"/products/{pid}/confirm-price", json={"selling_price": "1800"})
    hist = fresh_client.get(f"/products/{pid}/price-history").json()
    assert hist[0]["change_type"] == "confirmed" and hist[0]["new_price"] == "1800.00"
    logs = fresh_client.get("/audit-logs", params={"entity_type": "product", "entity_id": pid}).json()
    assert logs[0]["action"] == "price_confirmed"
    assert logs[0]["entity_label"] == "Red Velvet Cookies"


def test_sellable_only_filter_hides_unconfirmed(fresh_client):
    assert fresh_client.get("/products", params={"sellable_only": True}).json() == []


# ------------------------------------------------------------------ create
def test_create_product(client):
    cats = categories_by_name(client)
    r = client.post("/products", json={
        "product_name": "  Strawberry Banana Bread ", "category_id": cats["Banana Bread"]["id"],
        "selling_price": "3500", "description": "With real strawberries", "unit_label": "loaf"})
    assert r.status_code == 201
    p = r.json()
    assert p["product_name"] == "Strawberry Banana Bread"
    assert p["category_name"] == "Banana Bread"
    assert p["selling_price"] == "3500.00"
    assert p["is_placeholder_price"] is False and p["sellable"] is True and p["unit_label"] == "loaf"
    # appears in its category and in sales selection
    names = [x["product_name"] for x in client.get("/products", params={"sellable_only": True}).json()]
    assert "Strawberry Banana Bread" in names
    assert categories_by_name(client)["Banana Bread"]["product_count"] == 5
    # initial price recorded in history
    hist = client.get(f"/products/{p['id']}/price-history").json()
    assert len(hist) == 1 and hist[0]["change_type"] == "initial" and hist[0]["previous_price"] is None


def test_create_product_validation(client):
    cat = categories_by_name(client)["Cookies"]["id"]
    base = {"product_name": "Lemon Cookies", "category_id": cat, "selling_price": "1700"}
    assert client.post("/products", json={**base, "product_name": "   "}).status_code == 422
    assert client.post("/products", json={**base, "selling_price": "0"}).status_code == 422
    assert client.post("/products", json={**base, "selling_price": "-5"}).status_code == 422
    assert client.post("/products", json={**base, "selling_price": "10.555"}).status_code == 422
    assert client.post("/products", json={**base, "category_id": 99999}).json()["error"]["code"] == "invalid_category"
    assert client.post("/products", json={k: v for k, v in base.items() if k != "category_id"}).status_code == 422
    assert client.post("/products", json=base).status_code == 201
    dup = client.post("/products", json={**base, "product_name": "lemon cookies"})
    assert dup.status_code == 409 and dup.json()["error"]["code"] == "product_exists"


# ------------------------------------------------------------------ edit + price
def test_edit_product_fields_and_category_move(client):
    cats = categories_by_name(client)
    p = products_by_name(client)["Oreo Milkshake"]
    r = client.patch(f"/products/{p['id']}", json={
        "product_name": "Oreo Cookie Milkshake", "category_id": cats["Cupcakes"]["id"],
        "description": "Thick", "unit_label": "cup"})
    assert r.status_code == 200
    out = r.json()
    assert out["product_name"] == "Oreo Cookie Milkshake" and out["category_name"] == "Cupcakes"
    assert out["description"] == "Thick" and out["unit_label"] == "cup"
    audit = client.get("/audit-logs", params={"entity_type": "product", "entity_id": p["id"]}).json()
    upd = next(a for a in audit if a["action"] == "update")
    assert upd["previous_value"]["product_name"] == "Oreo Milkshake"
    assert upd["new_value"]["product_name"] == "Oreo Cookie Milkshake"
    assert upd["user_name"] == "Owner"


def test_price_change_records_previous_new_user_and_date(client):
    p = products_by_name(client)["Oreo Banana Bread"]
    r = client.patch(f"/products/{p['id']}", json={"selling_price": "3500"})
    assert r.status_code == 200 and r.json()["selling_price"] == "3500.00"
    hist = client.get(f"/products/{p['id']}/price-history").json()
    assert hist[0]["previous_price"] == "3000.00" and hist[0]["new_price"] == "3500.00"
    assert hist[0]["changed_by_name"] == "Owner" and hist[0]["effective_at"]
    # reduce it as well
    client.patch(f"/products/{p['id']}", json={"selling_price": "2900"})
    hist = client.get(f"/products/{p['id']}/price-history").json()
    assert [h["new_price"] for h in hist][:2] == ["2900.00", "3500.00"]


def test_rename_to_existing_name_conflicts(client):
    prods = products_by_name(client)
    r = client.patch(f"/products/{prods['Oreo Milkshake']['id']}", json={"product_name": "Vanilla Milkshake"})
    assert r.status_code == 409


# ------------------------------------------------------------------ archive / delete
def test_archive_hides_from_selection_and_can_be_restored(client):
    p = products_by_name(client)["Red Velvet Cookies"]
    r = client.post(f"/products/{p['id']}/archive")
    assert r.status_code == 200 and r.json()["is_active"] is False and r.json()["archived_at"]
    assert "Red Velvet Cookies" not in [x["product_name"] for x in client.get("/products").json()]
    assert "Red Velvet Cookies" not in [x["product_name"]
                                        for x in client.get("/products", params={"sellable_only": True}).json()]
    archived = client.get("/products", params={"status": "archived"}).json()
    assert [x["product_name"] for x in archived] == ["Red Velvet Cookies"]
    assert sell(client, {"Red Velvet Cookies": 1}).json()["error"]["code"] == "product_unavailable"
    r = client.post(f"/products/{p['id']}/restore")
    assert r.json()["is_active"] is True and r.json()["archived_at"] is None
    assert sell(client, {"Red Velvet Cookies": 1}).status_code == 201


def test_unused_product_can_be_deleted_permanently(client):
    p = products_by_name(client)["Biscoff Milkshake"]
    assert client.delete(f"/products/{p['id']}").status_code == 204
    assert client.get(f"/products/{p['id']}").status_code == 404
    assert "Biscoff Milkshake" not in products_by_name(client)


def test_product_with_sales_cannot_be_deleted_only_archived(client):
    assert sell(client, {"Classic Banana Bread": 2}).status_code == 201
    p = products_by_name(client)["Classic Banana Bread"]
    assert p["has_sales"] is True
    r = client.delete(f"/products/{p['id']}")
    assert r.status_code == 409 and r.json()["error"]["code"] == "product_has_sales"
    assert client.get(f"/products/{p['id']}").status_code == 200
    assert client.post(f"/products/{p['id']}/archive").status_code == 200
    # historical sale is intact
    sale = client.get("/sales").json()["items"][0]
    assert sale["items"][0]["product_name_snapshot"] == "Classic Banana Bread"


def test_product_search(client):
    names = [p["product_name"] for p in client.get("/products", params={"q": "milkshake"}).json()]
    assert sorted(names) == ["Biscoff Milkshake", "Oreo Milkshake", "Vanilla Milkshake"]


# ------------------------------------------------------------------ categories
def test_create_and_rename_category(client):
    r = client.post("/product-categories", json={"category_name": "Pies", "description": "Sweet pies"})
    assert r.status_code == 201 and r.json()["product_count"] == 0
    cid = r.json()["id"]
    assert client.post("/product-categories", json={"category_name": "pies"}).status_code == 409
    r = client.patch(f"/product-categories/{cid}", json={"category_name": "Pastries"})
    assert r.status_code == 200 and r.json()["category_name"] == "Pastries"
    assert client.patch(f"/product-categories/{cid}", json={"category_name": "Cookies"}).status_code == 409


def test_category_with_products_cannot_be_deleted_or_archived_without_reassignment(client):
    cats = categories_by_name(client)
    cookies = cats["Cookies"]["id"]
    r = client.delete(f"/product-categories/{cookies}")
    assert r.status_code == 409 and r.json()["error"]["code"] == "category_in_use"
    r = client.post(f"/product-categories/{cookies}/archive")
    assert r.status_code == 409 and r.json()["error"]["code"] == "category_has_active_products"


def test_archive_category_with_safe_reassignment(client):
    cats = categories_by_name(client)
    r = client.post(f"/product-categories/{cats['Cupcakes']['id']}/archive",
                    json={"move_products_to": cats["Cookies"]["id"]})
    assert r.status_code == 200 and r.json()["is_active"] is False
    prods = products_by_name(client)
    assert prods["Chocolate Cupcakes"]["category_name"] == "Cookies"
    assert "Cupcakes" not in [c["category_name"] for c in client.get("/product-categories").json()]
    # archived category no longer accepts new products
    r = client.post("/products", json={"product_name": "X", "category_id": cats["Cupcakes"]["id"],
                                       "selling_price": "100"})
    assert r.status_code == 422
    # and can be restored
    assert client.post(f"/product-categories/{cats['Cupcakes']['id']}/restore").json()["is_active"] is True


def test_empty_category_can_be_deleted_but_not_one_with_history(client):
    cid = client.post("/product-categories", json={"category_name": "Temp"}).json()["id"]
    assert client.delete(f"/product-categories/{cid}").status_code == 204
    # category with sales history: move all products away, then deletion must still be refused
    cats = categories_by_name(client)
    sell(client, {"Vanilla Milkshake": 1})
    ms = cats["Milkshakes"]["id"]
    for name in ("Vanilla Milkshake", "Oreo Milkshake", "Biscoff Milkshake"):
        pid = products_by_name(client)[name]["id"]
        client.patch(f"/products/{pid}", json={"category_id": cats["Cookies"]["id"]})
    r = client.delete(f"/product-categories/{ms}")
    assert r.status_code == 409 and r.json()["error"]["code"] == "category_in_use"
