"""Test fixtures. Tests run against a real PostgreSQL database (schema built from the Alembic
migrations, so migrations are exercised too). Start the dev DB first:  cd devdb && node pg.mjs start
Override with TEST_DATABASE_URL."""
import os
from datetime import date, datetime
from zoneinfo import ZoneInfo

os.environ["ENVIRONMENT"] = "test"
TEST_URL = os.environ.get(
    "TEST_DATABASE_URL", "postgresql+psycopg://starfinance:starfinance@localhost:54329/starfinance_test"
)
os.environ["DATABASE_URL"] = TEST_URL
os.environ["SECRET_KEY"] = "test-secret-key-test-secret-key-test-secret-key"

import pytest  # noqa: E402
from alembic import command  # noqa: E402
from alembic.config import Config  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import text  # noqa: E402

from app.db import SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Product  # noqa: E402
from app.routers.auth import reset_login_throttle  # noqa: E402
from app.security import hash_password  # noqa: E402
from app.seed import seed_business, seed_catalogue, seed_owner  # noqa: E402

OWNER_EMAIL = "owner@example.com"
OWNER_PASSWORD = "correct-horse-battery"
_PASSWORD_HASH = hash_password(OWNER_PASSWORD)
HEADERS = {"X-Requested-With": "StarFinance"}


def today() -> date:
    return datetime.now(ZoneInfo("Africa/Lagos")).date()


@pytest.fixture(scope="session", autouse=True)
def _schema():
    cfg = Config(os.path.join(os.path.dirname(__file__), "..", "alembic.ini"))
    cfg.set_main_option("script_location", os.path.join(os.path.dirname(__file__), "..", "alembic"))
    command.downgrade(cfg, "base")
    command.upgrade(cfg, "head")
    yield


@pytest.fixture(autouse=True)
def _clean_db():
    with engine.begin() as conn:
        tables = conn.execute(
            text("SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename <> 'alembic_version'")
        ).scalars().all()
        conn.execute(text("TRUNCATE " + ", ".join(tables) + " RESTART IDENTITY CASCADE"))
    reset_login_throttle()
    yield


@pytest.fixture
def db():
    with SessionLocal() as session:
        yield session


@pytest.fixture
def seeded(db):
    """Business + catalogue (all 14 prices still PLACEHOLDER) + owner."""
    business = seed_business(db)
    seed_catalogue(db, business)
    seed_owner(db, business, OWNER_EMAIL, "Owner", OWNER_PASSWORD)
    db.commit()
    return business


@pytest.fixture
def confirmed(db, seeded):
    """Same as `seeded` but the owner has confirmed every placeholder price."""
    for p in db.query(Product).all():
        p.is_placeholder_price = False
    db.commit()
    return seeded


def _make_client() -> TestClient:
    return TestClient(app, headers=HEADERS)


@pytest.fixture
def anon():
    return _make_client()


def _login(c: TestClient, email=OWNER_EMAIL, password=OWNER_PASSWORD):
    r = c.post("/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return c


@pytest.fixture
def client(confirmed):
    """Authenticated client with confirmed prices (the normal operating state)."""
    return _login(_make_client())


@pytest.fixture
def fresh_client(seeded):
    """Authenticated client where prices are still unconfirmed placeholders."""
    return _login(_make_client())


@pytest.fixture
def make_second_business(db):
    """Creates another business + owner, returns a logged-in client for it."""
    from app.models import Business

    def _make():
        b = Business(name="Other Bakery", currency="NGN", timezone="Africa/Lagos")
        db.add(b)
        db.flush()
        seed_catalogue(db, b)
        seed_owner(db, b, "other@example.com", "Other", OWNER_PASSWORD)
        for p in db.query(Product).filter(Product.business_id == b.id):
            p.is_placeholder_price = False
        db.commit()
        return _login(_make_client(), "other@example.com", OWNER_PASSWORD)

    return _make
