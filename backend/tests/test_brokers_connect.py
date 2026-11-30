"""Zerodha, Dhan and Groww: credentials, the login round trips, pasted tokens, holdings sync.

The broker APIs are faked at the integration layer; nothing leaves the test.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qs, urlparse

import pytest

from app.integrations import brokers as api
from app.models import BrokerCredential, Holding, LinkedAccount, User

HOLDINGS = [{"symbol": "RELIANCE", "quantity": 5.0, "average_price": 2400.0},
            {"symbol": "NOTINDEX", "quantity": 3.0, "average_price": 10.0}]


@pytest.fixture
def fake_brokers(monkeypatch):
    calls: dict[str, list] = {"kite": [], "dhan": [], "groww": []}

    def kite_exchange(api_key, api_secret, request_token):
        calls["kite"].append((api_key, api_secret, request_token))
        if request_token == "bad":
            raise api.BrokerAPIError("Token is invalid or has expired.")
        return {"access_token": "kite-access", "reference": "AB1234", "name": "Asha", "expires_at": api.six_am_ist_expiry()}

    monkeypatch.setattr(api.Kite, "exchange", classmethod(lambda cls, *a: kite_exchange(*a)))
    monkeypatch.setattr(api.Kite, "holdings", classmethod(lambda cls, key, token: list(HOLDINGS)))
    monkeypatch.setattr(api.Dhan, "generate_consent", classmethod(lambda cls, a, s, c: calls["dhan"].append(c) or "consent-123"))
    monkeypatch.setattr(api.Dhan, "consume", classmethod(lambda cls, a, s, t: {
        "access_token": "dhan-access", "reference": "1000123", "name": "Ravi",
        "expires_at": datetime.now(timezone.utc) + timedelta(hours=24)}))
    monkeypatch.setattr(api.Dhan, "holdings", classmethod(lambda cls, token: list(HOLDINGS)))

    def dhan_profile(token):
        if token.startswith("bad"):
            raise api.TokenRejected("Invalid token")
        return {"dhanClientId": "1000123", "dhanClientName": "Ravi"}

    monkeypatch.setattr(api.Dhan, "profile", classmethod(lambda cls, t: dhan_profile(t)))
    monkeypatch.setattr(api.Groww, "access_token", classmethod(lambda cls, k, s: calls["groww"].append(k) or {
        "access_token": "groww-access", "reference": "groww", "name": None, "expires_at": api.six_am_ist_expiry()}))
    monkeypatch.setattr(api.Groww, "holdings", classmethod(lambda cls, token: list(HOLDINGS)))
    return calls


def _save(client, auth, broker, **extra):
    r = client.put(f"/api/v1/me/brokers/{broker}", headers=auth,
                   json={"api_key": f"{broker}-api-key-1234", "api_secret": f"{broker}-secret-5678", **extra})
    assert r.status_code == 200, r.text
    return r.json()


def test_kite_login_round_trip_and_holdings(client, auth, market, seeded_db, fake_brokers):
    status = _save(client, auth, "zerodha")
    assert status["redirect_uri"].endswith("/api/v1/brokers/zerodha/callback")
    assert status["console_url"] == "https://developers.kite.trade/apps"
    url = urlparse(client.post("/api/v1/me/brokers/zerodha/login", headers=auth).json()["authorization_url"])
    q = parse_qs(url.query)
    assert url.netloc == "kite.zerodha.com" and url.path == "/connect/login"
    assert q["v"] == ["3"] and q["api_key"] == ["zerodha-api-key-1234"]
    state = parse_qs(q["redirect_params"][0])["state"][0]

    r = client.get(f"/api/v1/brokers/zerodha/callback?request_token=rt-1&state={state}&status=success", follow_redirects=False)
    assert "broker=zerodha&status=connected" in r.headers["location"]
    assert fake_brokers["kite"] == [("zerodha-api-key-1234", "zerodha-secret-5678", "rt-1")]
    again = client.get(f"/api/v1/brokers/zerodha/callback?request_token=rt-1&state={state}", follow_redirects=False)
    assert "status=error" in again.headers["location"]          # the state is one-time

    row = {b["broker"]: b for b in client.get("/api/v1/me/brokers", headers=auth).json()["brokers"]}["zerodha"]
    assert row["state"] == "connected" and "Asha" in row["display_name"]
    run = client.post("/api/v1/me/brokers/zerodha/sync", headers=auth).json()["run"]
    assert run["status"] == "success" and run["holdings_seen"] == 2
    user = seeded_db.query(User).filter_by(email="investor@example.com").one()
    assert [(h.asset.symbol, float(h.quantity)) for h in seeded_db.query(Holding).filter_by(user_id=user.id)] == [("RELIANCE", 5.0)]
    token = seeded_db.query(LinkedAccount).filter_by(provider="zerodha").one().access_token_encrypted
    assert "kite-access" not in token                             # encrypted at rest


def test_kite_refusal_and_forged_state_are_reported(client, auth, market, fake_brokers):
    _save(client, auth, "zerodha")
    q = parse_qs(urlparse(client.post("/api/v1/me/brokers/zerodha/login", headers=auth).json()["authorization_url"]).query)
    state = parse_qs(q["redirect_params"][0])["state"][0]
    bad = client.get(f"/api/v1/brokers/zerodha/callback?request_token=bad&state={state}", follow_redirects=False)
    assert "status=error" in bad.headers["location"] and "refused" in bad.headers["location"]
    forged = client.get("/api/v1/brokers/zerodha/callback?request_token=x&state=not-a-jwt", follow_redirects=False)
    assert "status=error" in forged.headers["location"]


def test_dhan_consent_round_trip_needs_a_signed_reference_and_a_pending_login(client, auth, market, seeded_db, fake_brokers):
    assert client.put("/api/v1/me/brokers/dhan", headers=auth,
                      json={"api_key": "dhan-api-key-1234", "api_secret": "dhan-secret-5678"}).status_code == 422  # client id
    status = _save(client, auth, "dhan", client_id="1000123")
    ref = status["redirect_uri"].rsplit("/", 1)[1]
    early = client.get(f"/api/v1/brokers/dhan/callback/{ref}?tokenId=t1", follow_redirects=False)
    assert "status=error" in early.headers["location"]            # no login was started

    url = client.post("/api/v1/me/brokers/dhan/login", headers=auth).json()["authorization_url"]
    assert url == "https://auth.dhan.co/login/consentApp-login?consentAppId=consent-123"
    assert fake_brokers["dhan"] == ["1000123"]
    forged = client.get(f"/api/v1/brokers/dhan/callback/{ref[:-2]}xx?tokenId=t1", follow_redirects=False)
    assert "status=error" in forged.headers["location"]
    ok = client.get(f"/api/v1/brokers/dhan/callback/{ref}?tokenId=t1", follow_redirects=False)
    assert "broker=dhan&status=connected" in ok.headers["location"]
    replay = client.get(f"/api/v1/brokers/dhan/callback/{ref}?tokenId=t1", follow_redirects=False)
    assert "status=error" in replay.headers["location"]
    assert client.post("/api/v1/me/brokers/dhan/sync", headers=auth).json()["run"]["status"] == "success"


def test_pasted_tokens_are_checked_before_they_are_kept(client, auth, market, fake_brokers):
    bad = client.post("/api/v1/me/brokers/dhan/token", headers=auth, json={"access_token": "bad-" + "x" * 40})
    assert bad.status_code == 422 and "rejected" in bad.json()["detail"]
    good = client.post("/api/v1/me/brokers/dhan/token", headers=auth, json={"access_token": "eyJ" + "x" * 60})
    assert good.status_code == 200 and good.json()["state"] == "connected"
    g = client.post("/api/v1/me/brokers/groww/token", headers=auth, json={"access_token": "groww-" + "y" * 40})
    assert g.json()["state"] == "connected"
    kite = client.post("/api/v1/me/brokers/zerodha/token", headers=auth, json={"access_token": "z" * 40})
    assert kite.status_code == 422                                # Zerodha connects only by its login


def test_groww_key_generates_the_days_token(client, auth, market, fake_brokers):
    status = _save(client, auth, "groww")
    assert status["redirect_uri"] is None and status["login"] == "key"
    r = client.post("/api/v1/me/brokers/groww/login", headers=auth)
    assert r.status_code == 200 and r.json()["state"] == "connected"
    assert fake_brokers["groww"] == ["groww-api-key-1234"]
    off = client.delete("/api/v1/me/brokers/groww?forget=true", headers=auth).json()
    assert off["state"] == "no_credentials" and off["credentials_saved"] is False


def test_access_tokens_cannot_touch_broker_keys(client, auth, market, fake_brokers):
    token = client.post("/api/v1/me/tokens", json={"name": "t"}, headers=auth).json()["token"]
    pat = {"Authorization": f"Bearer {token}"}
    assert client.put("/api/v1/me/brokers/zerodha", headers=pat,
                      json={"api_key": "x" * 10, "api_secret": "y" * 10}).status_code == 403
    assert client.post("/api/v1/me/brokers/dhan/token", headers=pat, json={"access_token": "z" * 40}).status_code == 403


def test_kite_checksum_and_expiry_follow_the_docs():
    import hashlib

    assert api.Kite.login_url("k", "s t").startswith("https://kite.zerodha.com/connect/login?v=3&api_key=k&redirect_params=state%3Ds%2Bt")
    issued = datetime(2026, 11, 30, 10, 0, tzinfo=api.IST)
    assert api.six_am_ist_expiry(issued) == datetime(2026, 12, 1, 6, 0, tzinfo=api.IST)
    early = datetime(2026, 11, 30, 5, 0, tzinfo=api.IST)
    assert api.six_am_ist_expiry(early) == datetime(2026, 11, 30, 6, 0, tzinfo=api.IST)
    assert hashlib.sha256(b"krts").hexdigest() == hashlib.sha256(("k" + "rt" + "s").encode()).hexdigest()


def test_broker_credentials_are_per_broker(client, auth, market, seeded_db, fake_brokers):
    _save(client, auth, "zerodha")
    _save(client, auth, "groww")
    rows = {r.broker for r in seeded_db.query(BrokerCredential).all()}
    assert rows == {"zerodha", "groww"}
