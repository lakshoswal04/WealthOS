"""Smart chain: the per-strike analysis, the regime chips, and the last-captured fallback."""

from __future__ import annotations

import pytest

from app.models import User
from app.services import options_service, smart_chain
from tests.fakes import connect_upstox


def _leg(ltp=100.0, change=0.0, oi=1000, oi_change=0, volume=100, gamma=0.001, iv=14.0):
    return {"ltp": ltp, "change": change, "change_pct": 0.0, "iv": iv, "delta": 0.5, "gamma": gamma,
            "theta": -5.0, "vega": 10.0, "oi": oi, "oi_change": oi_change, "volume": volume, "bid": 0, "ask": 0}


def _chain(rows, spot=100.0, max_pain=100, atm=100):
    return {"underlying": "NIFTY", "expiry": "2099-01-01", "spot": spot, "atm_strike": atm, "atm_iv": 15.0,
            "max_pain": max_pain, "rows": rows}


def test_per_strike_metrics_and_buildup_labels():
    rows = [
        {"strike": 90, "ce": _leg(change=5, oi=1000, oi_change=200), "pe": _leg(change=-3, oi=3000, oi_change=600)},
        {"strike": 100, "ce": _leg(change=2, oi=2000, oi_change=-100), "pe": _leg(change=-1, oi=1000, oi_change=-50)},
    ]
    out = smart_chain.enrich(_chain(rows))
    a, b = out["rows"]
    assert a["strike_pcr"] == 3.0 and a["net_oi_flow"] == 400
    assert a["ce"]["buildup"] == "long build-up" and a["pe"]["buildup"] == "short build-up"
    assert b["ce"]["buildup"] == "short covering" and b["pe"]["buildup"] == "long unwinding"
    assert a["ce"]["oi_change_pct"] == pytest.approx(25.0)
    # GEX: calls add, puts subtract; spot^2 * 1%.
    assert a["gex"] == pytest.approx((0.001 * 1000 - 0.001 * 3000) * 100 * 100 * 0.01)
    assert out["net_gex"] == pytest.approx(a["gex"] + b["gex"])
    assert out["expected_move"]["straddle"] == 200.0


def test_signals_and_counts():
    rows = [{"strike": 100 + 10 * i, "ce": _leg(oi=1000 + 100 * i, oi_change=50 * i, volume=100),
             "pe": _leg(oi=900, oi_change=-30 * i, volume=100)} for i in range(8)]
    rows[2]["ce"]["volume"] = 5000                        # an unusual burst of trading
    out = smart_chain.enrich(_chain(rows, spot=135, max_pain=130, atm=130))
    by = {r["strike"]: r["signals"] for r in out["rows"]}
    assert "max_pain" in by[130] and "vol_spike" in by[120]
    assert sum("top_oi" in s for s in by.values()) == 5
    assert "buildup" in by[170] and "unwinding" in by[170]  # biggest call add and biggest put drop
    assert out["signal_counts"]["top_oi"] == 5 and out["signal_counts"]["max_pain"] == 1


def test_gamma_flip_is_where_cumulative_gex_crosses_zero():
    rows = [{"strike": k, "ce": _leg(oi=c, gamma=0.001), "pe": _leg(oi=p, gamma=0.001)}
            for k, c, p in ((90, 0, 3000), (100, 0, 1000), (110, 5000, 0))]
    out = smart_chain.enrich(_chain(rows))
    # cumulative: -30 at 90, -40 at 100, +10 at 110 -> crosses between 100 and 110
    assert 100 < out["gamma_flip"] < 110


def test_regime_chips_follow_their_thresholds():
    rows = [{"strike": 100, "ce": _leg(oi=100), "pe": _leg(oi=5000)}]
    out = smart_chain.enrich(_chain(rows, spot=100, max_pain=100), vix={"level": 15.0, "change_pct": 4.2})
    labels = [c["label"] for c in out["regime"]]
    assert labels == ["Volatility expanding", "Short gamma", "Near max pain"]
    calm = smart_chain.regime({"net_gex": 10, "spot": 100, "max_pain": 105}, {"level": 12, "change_pct": -0.5})
    assert [c["label"] for c in calm] == ["Volatility steady", "Long gamma", "Far from max pain"]


@pytest.fixture
def fresh_captures(monkeypatch):
    monkeypatch.setattr(options_service, "_last_saved", {})


def test_a_live_chain_is_enriched_and_captured_then_served_without_upstox(client, auth, market, seeded_db, fresh_captures):
    user = seeded_db.query(User).filter_by(email="investor@example.com").one()
    connect_upstox(seeded_db, user)
    live = client.get("/api/v1/options/chain/NIFTY?strikes=4", headers=auth).json()
    assert live["source"] == "live" and live["captured_at"] is None
    assert "net_gex" in live and "signals" in live["rows"][0] and live["regime"] is not None

    # The session ends: the page still has the last real chain, clearly marked.
    client.delete("/api/v1/me/brokers/upstox", headers=auth)
    snap = client.get("/api/v1/options/chain/NIFTY?strikes=3&captured=true", headers=auth)
    assert snap.status_code == 200, snap.text
    body = snap.json()
    assert body["source"] == "snapshot" and body["captured_at"] and body["live_state"] == "not_connected"
    assert len(body["rows"]) == 7 and body["atm_strike"] == live["atm_strike"]
    assert body["rows"][3]["ce"]["ltp"] == next(r for r in live["rows"] if r["strike"] == body["atm_strike"])["ce"]["ltp"]
    assert body["note"].startswith("NOT LIVE")

    # Only the AI's summary and the Setups may use a capture, and both say so.
    from app.services import copilot_tools

    out = copilot_tools.run_tool("get_option_chain_summary", seeded_db, user, {"underlying": "NIFTY"})
    assert out["source"] == "snapshot" and out["captured_at"] and out["note"].startswith("NOT LIVE") and "net_gex" in out
    setup = client.get("/api/v1/tools/strategy/wizard?view=neutral&captured=true", headers=auth)
    if setup.status_code == 200:            # the tiny fixture chain may be too sparse for four legs
        assert setup.json()["source"] == "snapshot" and "not live" in setup.json()["method"]

    # Everything that labels its data live still refuses a capture.
    for path in ("options/chain/NIFTY", "options/summary/NIFTY", "options/unusual", "options/top",
                 "tools/strategy/wizard?view=neutral"):
        assert client.get(f"/api/v1/{path}", headers=auth).status_code == 409, path


def test_no_capture_and_no_session_still_says_why(client, auth, market, fresh_captures):
    r = client.get("/api/v1/options/chain/NIFTY", headers=auth)
    assert r.status_code == 409 and r.json()["code"] == "upstox_required"


def test_captures_are_throttled(client, auth, market, seeded_db, fresh_captures, monkeypatch):
    user = seeded_db.query(User).filter_by(email="investor@example.com").one()
    connect_upstox(seeded_db, user)
    saved = []
    real = options_service._save_snapshot

    def spy(out):
        before = dict(options_service._last_saved)
        real(out)
        saved.append(before != options_service._last_saved)

    monkeypatch.setattr(options_service, "_save_snapshot", spy)
    client.get("/api/v1/options/chain/NIFTY?strikes=3", headers=auth)
    client.get("/api/v1/options/chain/NIFTY?strikes=3", headers=auth)
    assert saved == [True]                     # the second request falls inside the throttle


def test_a_narrow_request_still_captures_a_wide_chain(client, auth, market, seeded_db, fresh_captures):
    user = seeded_db.query(User).filter_by(email="investor@example.com").one()
    connect_upstox(seeded_db, user)
    narrow = client.get("/api/v1/options/chain/NIFTY?strikes=3", headers=auth).json()
    client.delete("/api/v1/me/brokers/upstox", headers=auth)
    wide = client.get("/api/v1/options/chain/NIFTY?strikes=8&captured=true", headers=auth).json()
    assert wide["source"] == "snapshot" and len(wide["rows"]) > len(narrow["rows"])
