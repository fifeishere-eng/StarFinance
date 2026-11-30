"""Authentication and session security."""
import pytest

from tests.conftest import HEADERS, OWNER_EMAIL, OWNER_PASSWORD, _login, _make_client


def test_login_success_returns_user_and_httponly_cookie(confirmed, anon):
    r = anon.post("/auth/login", json={"email": OWNER_EMAIL, "password": OWNER_PASSWORD})
    assert r.status_code == 200
    body = r.json()
    assert body["email"] == OWNER_EMAIL
    assert body["business"]["name"] == "Star Treats"
    assert body["business"]["currency"] == "NGN"
    assert body["business"]["timezone"] == "Africa/Lagos"
    assert "password" not in str(body).lower().replace("daily_reminder", "")
    cookie = r.headers["set-cookie"].lower()
    assert "httponly" in cookie
    assert "samesite=lax" in cookie
    # the token is never returned in the body (so the SPA can never put it in localStorage)
    assert "token" not in body


def test_me_requires_session_and_returns_profile(confirmed, anon):
    assert anon.get("/auth/me").status_code == 401
    _login(anon)
    r = anon.get("/auth/me")
    assert r.status_code == 200 and r.json()["role"] == "owner"


def test_wrong_password_uses_consistent_error_structure(confirmed, anon):
    r = anon.post("/auth/login", json={"email": OWNER_EMAIL, "password": "nope"})
    assert r.status_code == 401
    err = r.json()["error"]
    assert err["code"] == "invalid_credentials"
    assert "message" in err and "details" in err


def test_unknown_email_gives_same_error(confirmed, anon):
    r = anon.post("/auth/login", json={"email": "nobody@example.com", "password": "whatever-123"})
    assert r.status_code == 401 and r.json()["error"]["code"] == "invalid_credentials"


def test_passwords_are_hashed_with_argon2(db, seeded):
    from app.models import User

    user = db.query(User).one()
    assert user.password_hash.startswith("$argon2")
    assert OWNER_PASSWORD not in user.password_hash


@pytest.mark.parametrize(
    "method,path",
    [
        ("get", "/products"), ("get", "/product-categories"), ("get", "/expense-categories"),
        ("get", "/sales"), ("get", "/expenses"), ("get", "/analytics/overview"),
        ("get", "/analytics/revenue-by-category"), ("get", "/daily-activity"), ("get", "/audit-logs"),
        ("get", "/business"), ("post", "/sales"), ("post", "/expenses"),
    ],
)
def test_protected_endpoints_reject_anonymous(confirmed, anon, method, path):
    r = getattr(anon, method)(path, **({"json": {}} if method == "post" else {}))
    assert r.status_code == 401
    assert r.json()["error"]["code"] == "unauthorized"


def test_logout_ends_session(confirmed, anon):
    _login(anon)
    assert anon.get("/products").status_code == 200
    assert anon.post("/auth/logout").status_code == 200
    assert anon.get("/products").status_code == 401


def test_tampered_token_rejected(confirmed, anon):
    _login(anon)
    anon.cookies.set("sf_session", "not.a.jwt")
    assert anon.get("/auth/me").status_code == 401


def test_state_changing_requests_need_csrf_header(confirmed):
    from fastapi.testclient import TestClient
    from app.main import app

    c = TestClient(app)  # no X-Requested-With header
    r = c.post("/auth/login", json={"email": OWNER_EMAIL, "password": OWNER_PASSWORD})
    assert r.status_code == 200  # login itself is unauthenticated
    r = c.post("/product-categories", json={"category_name": "Pies"})
    assert r.status_code == 403 and r.json()["error"]["code"] == "csrf_failed"
    r = c.post("/product-categories", json={"category_name": "Pies"}, headers=HEADERS)
    assert r.status_code == 201


def test_login_is_throttled_after_repeated_failures(confirmed, anon):
    for _ in range(5):
        assert anon.post("/auth/login", json={"email": OWNER_EMAIL, "password": "bad"}).status_code == 401
    r = anon.post("/auth/login", json={"email": OWNER_EMAIL, "password": OWNER_PASSWORD})
    assert r.status_code == 429


def test_change_password_signs_out_other_sessions(confirmed):
    a, b = _login(_make_client()), _login(_make_client())
    r = a.post("/auth/change-password", json={"current_password": OWNER_PASSWORD, "new_password": "a-brand-new-pass-1"})
    assert r.status_code == 200
    assert a.get("/auth/me").status_code == 200  # current device stays signed in
    assert b.get("/auth/me").status_code == 401  # other device is signed out
    fresh = _make_client()
    assert fresh.post("/auth/login", json={"email": OWNER_EMAIL, "password": OWNER_PASSWORD}).status_code == 401
    assert fresh.post("/auth/login", json={"email": OWNER_EMAIL, "password": "a-brand-new-pass-1"}).status_code == 200


def test_change_password_validates_current_and_length(client):
    assert client.post("/auth/change-password",
                       json={"current_password": "wrong", "new_password": "a-brand-new-pass-1"}).status_code == 422
    assert client.post("/auth/change-password",
                       json={"current_password": OWNER_PASSWORD, "new_password": "short"}).status_code == 422


def test_profile_and_business_updates(client):
    r = client.patch("/auth/me", json={"name": "Ada", "daily_reminder_enabled": True})
    assert r.status_code == 200 and r.json()["name"] == "Ada" and r.json()["daily_reminder_enabled"] is True
    r = client.patch("/business", json={"name": "Star Treats Lagos", "address": "12 Bakery Lane"})
    assert r.status_code == 200 and r.json()["name"] == "Star Treats Lagos"
    assert r.json()["currency"] == "NGN"  # not editable via this endpoint


def test_validation_errors_are_structured(client):
    r = client.post("/product-categories", json={"category_name": "   "})
    assert r.status_code == 422
    err = r.json()["error"]
    assert err["code"] == "validation_error"
    assert err["details"][0]["field"] == "category_name"
