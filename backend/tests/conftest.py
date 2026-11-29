"""Test fixtures.

Tests run against a dedicated ``wealthos_test`` database so a test run can
never touch development data. Each test gets a clean schema and its own
client.
"""

from __future__ import annotations

import math
import os
from datetime import date, timedelta

import pandas as pd
import pytest

# Point the application at the test database before any app module is
# imported, since settings are read once at import time.
#
# TEST_DATABASE_URL exists for environments where the default does not reach a
# server: a CI runner's Postgres wants postgres:postgres credentials, while a
# development machine authenticates the OS user with no password at all. It is
# deliberately a separate variable from DATABASE_URL -- reading DATABASE_URL
# here would let a shell that happens to export a development database send
# the drop_all below at real data.
_DEFAULT_TEST_DATABASE_URL = "postgresql+psycopg://localhost:5432/wealthos_test"
_test_database_url = os.environ.get("TEST_DATABASE_URL") or _DEFAULT_TEST_DATABASE_URL

# The guard that makes the override safe. Every fixture below drops and
# recreates the whole schema, so a URL that is not unmistakably a test database
# has to stop the run rather than empty something irreplaceable.
if not _test_database_url.rsplit("/", 1)[-1].split("?")[0].endswith("_test"):
    raise RuntimeError(
        f"refusing to run tests against {_test_database_url!r}: the database "
        "name must end with '_test', because every test drops the schema"
    )

os.environ["DATABASE_URL"] = _test_database_url
os.environ["JWT_SECRET_KEY"] = "test-only-secret-not-used-anywhere-else"
# Every price in a test comes from the seeded simulator, never the network.
os.environ["LIVE_MARKET_ENABLED"] = "false"
os.environ["BROKER_SANDBOX_ENABLED"] = "true"
# Never call a real language model from the tests: they would spend the
# developer's API quota and make results depend on the network. Tests that
# exercise a provider patch in a fake client and set their own key.
os.environ["GEMINI_API_KEY"] = ""
os.environ["ANTHROPIC_API_KEY"] = ""
os.environ["LLM_PROVIDER"] = "auto"

from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import create_engine  # noqa: E402
from sqlalchemy.orm import sessionmaker  # noqa: E402

from app.db.base import Base  # noqa: E402
from app.db.session import get_db  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Asset, MarketPrice  # noqa: E402
from app.services.market_service import market_cache  # noqa: E402

TEST_DATABASE_URL = os.environ["DATABASE_URL"]
engine = create_engine(TEST_DATABASE_URL, poolclass=None)
TestSession = sessionmaker(bind=engine, autocommit=False, autoflush=False, expire_on_commit=False)


@pytest.fixture(scope="function")
def db():
    """A clean schema per test."""
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    market_cache.invalidate()
    session = TestSession()
    try:
        yield session
    finally:
        session.close()
        market_cache.invalidate()


@pytest.fixture(scope="function")
def seeded_db(db):
    """A schema populated with a small, fully deterministic market.

    Prices are generated rather than sampled from the real panel so that
    expected values in assertions can be derived by hand.
    """
    assets = [
        Asset(symbol="RELIANCE", name="Reliance Industries", asset_class="equity", sector="Energy"),
        Asset(symbol="TCS", name="Tata Consultancy Services", asset_class="equity", sector="IT"),
        Asset(symbol="INFY", name="Infosys", asset_class="equity", sector="IT"),
        Asset(symbol="GOLDBEES", name="Gold BeES", asset_class="gold", sector="Commodities"),
        Asset(symbol="DEBT", name="Government Securities", asset_class="debt", sector="Sovereign Debt"),
        Asset(symbol="NIFTY50", name="NIFTY 50", asset_class="index", sector="Benchmark"),
        Asset(symbol="OLDCO", name="Delisted Company", asset_class="equity",
              sector="Energy", status="delisted"),
    ]
    db.add_all(assets)
    db.commit()

    # 500 business days ending today. Each asset grows at a fixed daily rate
    # with a deterministic sinusoidal wobble, so every statistic is exactly
    # reproducible across runs.
    #
    # Each asset gets its own period, phase and amplitude. Giving them all
    # the same wobble would make them perfectly correlated, which would erase
    # the diversification effect the risk tests exist to verify.
    dates = pd.bdate_range(end=date.today(), periods=500)
    profiles = {
        # symbol:      (start,   daily drift, wobble period, phase, amplitude)
        "RELIANCE": (1000.0,  0.00040, 23.0, 0.0, 0.020),
        "TCS":      (3000.0,  0.00030, 31.0, 1.1, 0.018),
        "INFY":     (1400.0,  0.00020, 17.0, 2.3, 0.022),
        "GOLDBEES": (  50.0,  0.00030, 41.0, 3.7, 0.015),
        "DEBT":     (  50.0,  0.00020, 59.0, 0.6, 0.003),
        "NIFTY50":  (18000.0, 0.00035, 27.0, 0.4, 0.016),
        "OLDCO":    ( 100.0,  0.00010, 13.0, 2.9, 0.025),
    }
    rows = []
    ids = {a.symbol: a.id for a in db.query(Asset).all()}
    for symbol, (start_price, drift, period, phase, amplitude) in profiles.items():
        for i, when in enumerate(dates):
            wobble = 1.0 + amplitude * math.sin(2 * math.pi * i / period + phase)
            rows.append({
                "asset_id": ids[symbol],
                "date": when.date(),
                "close": start_price * ((1 + drift) ** i) * wobble,
            })
    db.bulk_insert_mappings(MarketPrice, rows)
    db.commit()
    market_cache.invalidate()
    return db


@pytest.fixture(scope="function")
def client(seeded_db):
    """A TestClient wired to the test database."""
    def override_get_db():
        try:
            yield seeded_db
        finally:
            pass

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()


@pytest.fixture
def registered_user(client):
    """A registered account and its auth header."""
    response = client.post("/api/v1/auth/register", json={
        "email": "investor@example.com",
        "password": "a-strong-test-password",
        "full_name": "Test Investor",
        "age": 35,
        "annual_income": 1_500_000,
        "monthly_savings": 40_000,
        "risk_tolerance": "moderate",
        "investment_horizon_years": 20,
    })
    assert response.status_code == 201, response.text
    token = response.json()["access_token"]
    return {"headers": {"Authorization": f"Bearer {token}"}, "token": token}


@pytest.fixture
def second_user(client):
    """A second account, used to prove data cannot cross between users."""
    response = client.post("/api/v1/auth/register", json={
        "email": "other@example.com", "password": "another-strong-password",
    })
    assert response.status_code == 201, response.text
    return {"headers": {"Authorization": f"Bearer {response.json()['access_token']}"}}


@pytest.fixture
def auth(registered_user):
    return registered_user["headers"]


@pytest.fixture
def market(monkeypatch, seeded_db, tmp_path):
    """Deterministic market data: fixture Yahoo quotes, a fixture instrument
    master and a mock Upstox API. Yields the FakeUpstox for assertions."""
    from datetime import datetime as _dt

    from app.integrations.upstox import client as upstox_client
    from app.integrations.upstox.instruments import master
    from app.services import live_market_service as live
    from app.services import market_data, screener_service
    from tests.fakes import FakeUpstox, FixtureMarket, install_master

    frozen = _dt(2026, 11, 25, 11, 0, tzinfo=live.IST)     # a Wednesday, mid-session
    monkeypatch.setattr(live, "now_ist", lambda: frozen)
    monkeypatch.setattr(live, "_daily_path", lambda: tmp_path / "missing.parquet")
    monkeypatch.setattr(live.daily_store, "_frame", None)
    monkeypatch.setattr(live.daily_store, "_mtime", None)
    monkeypatch.setattr(type(screener_service.fundamentals), "_path",
                        property(lambda self: tmp_path / "fundamentals.json"))
    monkeypatch.setattr(screener_service.fundamentals, "_data", {})
    monkeypatch.setattr(live, "provider", FixtureMarket(market_cache.panel(seeded_db)))
    install_master()
    fake = FakeUpstox()
    monkeypatch.setattr(upstox_client, "TRANSPORT", fake.transport())
    for reset in (live.reset_caches, screener_service.reset_cache, market_data.clear_cache):
        reset()
    yield fake
    for reset in (live.reset_caches, screener_service.reset_cache, market_data.clear_cache):
        reset()
    master.load_records([])
    master._day = None
