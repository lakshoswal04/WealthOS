"""My strategies: the rule engine, the plain-English reader, the API, paper deployments and access tokens.

Prices come from the synthetic market in test_signals; no network, no model.
"""

from __future__ import annotations

import pandas as pd
import pytest

from tests.test_signals import UNIVERSE, swing, trained  # noqa: F401 - fixtures

BREAKOUT = {
    "name": "Breakout",
    "universe": {"kind": "symbols", "symbols": ["STK01", "STK02", "STK03", "STK04"]},
    "entry": [{"left": {"name": "close"}, "op": ">", "right": {"name": "highest_high", "period": 20}}],
    "exit": {"any": [{"left": {"name": "close"}, "op": "<", "right": {"name": "sma", "period": 10}}],
             "stop_loss_pct": 5, "max_hold_days": 15},
    "sizing": {"per_trade_pct": 20, "max_positions": 3},
}


def _spec(**changes):
    from app.services.strategy_engine import StrategySpec

    return StrategySpec.model_validate({**BREAKOUT, **changes})


# --------------------------------------------------------------------------- the engine

def test_backtest_fills_at_the_next_open_after_a_signal(swing):  # noqa: F811
    from app.services import live_market_service as live
    from app.services import strategy_engine as se

    spec = _spec()
    result = se.backtest(spec, 2)
    assert result["available"] and result["trades"] > 0
    for t in result["trade_list"]:
        f = live.daily_store.history(t["symbol"])
        day = pd.Timestamp(t["entry_date"])
        prev = f.index[f.index.get_loc(day) - 1]
        # The buy is filled at this session's open plus slippage, never at the signal's own close.
        assert t["entry_price"] == pytest.approx(f.at[day, "open"] * (1 + se.SLIPPAGE), rel=1e-6, abs=0.01)
        entry, _ = se.signals(spec, f)
        assert bool(entry.at[prev])
    d = result["disclosures"]
    assert d["warmup_sessions"] >= 20 and d["window"]["sessions"] > 20
    assert d["fee_pct_per_side"] == pytest.approx(0.1) and d["slippage_pct"] == pytest.approx(0.05)


def test_stops_and_time_limits_are_respected(swing):  # noqa: F811
    from app.services import strategy_engine as se

    result = se.backtest(_spec(exit={"stop_loss_pct": 3, "max_hold_days": 4}), 2)
    closed = [t for t in result["trade_list"] if t["exit_date"]]
    assert closed
    assert all(t["sessions"] <= 4 for t in closed)
    assert {t["reason"] for t in closed} <= {"stop", "time limit"}


def test_a_strategy_that_never_trades_keeps_its_capital(swing):  # noqa: F811
    from app.services import strategy_engine as se

    never = _spec(entry=[{"left": {"name": "rsi"}, "op": "<", "right": {"name": "number", "value": -1}}])
    result = se.backtest(never, 2)
    assert result["trades"] == 0 and result["final_value"] == pytest.approx(se.START_CAPITAL)


def test_rules_need_an_exit_and_known_stocks(swing):  # noqa: F811
    from pydantic import ValidationError

    from app.services import strategy_engine as se

    with pytest.raises(ValidationError):
        _spec(exit={})
    with pytest.raises(se.StrategyError):
        se.backtest(_spec(universe={"kind": "symbols", "symbols": ["NOTREAL"]}), 2)
    with pytest.raises(se.StrategyError):
        se.backtest(_spec(), 3)
    rules = se.describe(_spec())
    assert rules["entry"].startswith("Buy when Close is above the 20-day highest high")
    assert any("5% below" in e for e in rules["exits"])


# --------------------------------------------------------------------------- plain English

def test_pattern_reader_turns_a_description_into_rules(swing):  # noqa: F811
    from app.services import strategy_parser as sp

    out = sp.parse("Buy STK01 and STK05 when RSI is below 30 and price is above the 50-day average. "
                   "Sell when RSI goes above 60, stop loss 6%, 25% per trade")
    assert out["source"] == "rules"
    spec = out["spec"]
    assert spec["universe"] == {"kind": "symbols", "symbols": ["STK01", "STK05"], "sector": None}
    assert {c["left"]["name"] for c in spec["entry"]} == {"rsi", "close"}
    assert spec["exit"]["stop_loss_pct"] == 6 and spec["exit"]["any"][0]["right"]["value"] == 60
    assert spec["sizing"]["per_trade_pct"] == 25

    sector = sp.parse("buy beta stocks on a golden cross")
    assert sector["spec"]["universe"]["kind"] == "sector" and sector["spec"]["universe"]["sector"] == "Beta"
    assert sector["notes"]                       # no exit given: a default was added and said so
    with pytest.raises(sp.ParseError):
        sp.parse("make me rich quickly please")


def test_the_model_path_validates_and_retries(swing, monkeypatch):  # noqa: F811
    from app.services import llm
    from app.services import strategy_parser as sp

    calls = []

    def fake_run(system, history, question, tools, dispatch, max_rounds, max_tokens):
        bad = dispatch("submit_strategy", {**BREAKOUT, "exit": {}})
        assert bad["ok"] is False and bad["errors"]
        good = dispatch("submit_strategy", BREAKOUT)
        calls.append((bad, good))
        return {"answer": ""}

    monkeypatch.setattr(llm, "active", lambda: "gemini")
    monkeypatch.setattr(llm, "run", fake_run)
    out = sp.parse("buy breakouts to a 20-day high in STK01")
    assert out["source"] == "ai" and out["spec"]["name"] == "Breakout" and calls


def test_common_model_slips_are_repaired_before_validation():
    from app.services.strategy_engine import StrategySpec
    from app.services.strategy_parser import normalise

    slipped = {"name": "Banking breakout", "take_profit_pct": 10, "stop_loss_pct": 5, "sizing": None,
               "universe": {"kind": "sector", "sector": "Beta", "symbols": None},
               "exit": [{"left": {"name": "close"}, "op": "<", "right": {"name": "close"}}],
               "entry": [{"left": {"name": "close"}, "op": ">", "right": {"name": "highest_high", "period": 20}}]}
    spec = StrategySpec.model_validate(normalise(slipped))
    assert spec.exit.stop_loss_pct == 5 and spec.exit.take_profit_pct == 10 and spec.exit.any == []
    assert spec.sizing.per_trade_pct == 10


# --------------------------------------------------------------------------- the API and deployments

def test_describe_test_save_deploy_and_run(client, auth, swing):  # noqa: F811
    parsed = client.post("/api/v1/my-strategies/parse", json={"text": "Buy STK01 STK02 STK03 when the price breaks "
                                                                        "out to a 20-day high, stop 5%, after 10 days"},
                         headers=auth)
    assert parsed.status_code == 200, parsed.text
    spec = parsed.json()["spec"]
    assert parsed.json()["rules"]["entry"].startswith("Buy when")

    bt = client.post("/api/v1/my-strategies/backtest", json={"spec": spec, "years": 2}, headers=auth)
    assert bt.status_code == 200 and bt.json()["equity_curve"] and "disclosures" in bt.json()

    saved = client.post("/api/v1/my-strategies", json={"spec": spec, "description": "breakouts"}, headers=auth)
    assert saved.status_code == 201, saved.text
    sid = saved.json()["id"]
    assert saved.json()["last_backtest"]["available"] is True
    assert [s["id"] for s in client.get("/api/v1/my-strategies", headers=auth).json()["strategies"]] == [sid]

    too_much = client.get(f"/api/v1/my-strategies/{sid}/deploy-preview?capital=99000000", headers=auth).json()
    assert too_much["can_deploy"] is False and too_much["problems"]
    preview = client.get(f"/api/v1/my-strategies/{sid}/deploy-preview?capital=200000", headers=auth).json()
    assert preview["can_deploy"] and preview["mode"] == "Paper trading" and preview["warnings"]

    unconfirmed = client.post(f"/api/v1/my-strategies/{sid}/deploy", json={"capital": 200000, "confirm": False}, headers=auth)
    assert unconfirmed.status_code == 422
    dep = client.post(f"/api/v1/my-strategies/{sid}/deploy", json={"capital": 200000, "confirm": True}, headers=auth)
    assert dep.status_code == 201, dep.text
    did = dep.json()["id"]
    again = client.post(f"/api/v1/my-strategies/{sid}/deploy", json={"capital": 50000, "confirm": True}, headers=auth)
    assert again.status_code == 422                                   # one live deployment per strategy

    ran = client.post(f"/api/v1/my-strategies/deployments/{did}/run", headers=auth).json()
    assert ran["result"]["status"] == "done" and (ran["result"]["orders"] or ran["result"]["notes"])
    for o in ran["result"]["orders"]:
        assert o["side"] == "buy" and o["reason"]
    skipped = client.post(f"/api/v1/my-strategies/deployments/{did}/run", headers=auth).json()
    assert skipped["result"]["status"] == "skipped"

    # Orders carry the strategy's tag in the paper order book.
    orders = client.get("/api/v1/paper/orders", headers=auth).json()
    rows = orders.get("orders", orders) if isinstance(orders, dict) else orders
    assert all(o["tag"] == f"strategy:{did}" for o in rows if o.get("tag", "").startswith("strategy"))

    assert client.delete(f"/api/v1/my-strategies/{sid}", headers=auth).status_code == 422   # still deployed
    stopped = client.post(f"/api/v1/my-strategies/deployments/{did}/stop", headers=auth).json()
    assert stopped["status"] == "stopped" and stopped["positions"] == []
    assert client.delete(f"/api/v1/my-strategies/{sid}", headers=auth).status_code == 204


def test_deployments_are_private(client, auth, swing):  # noqa: F811
    saved = client.post("/api/v1/my-strategies", json={"spec": BREAKOUT}, headers=auth).json()
    other = client.post("/api/v1/auth/register", json={"email": "other@example.com", "password": "another-strong-pass",
                                                       "full_name": "Other"}).json()
    other_auth = {"Authorization": f"Bearer {other['access_token']}"}
    assert client.get(f"/api/v1/my-strategies/{saved['id']}", headers=other_auth).status_code == 404
    assert client.get(f"/api/v1/my-strategies/{saved['id']}/deploy-preview", headers=other_auth).status_code == 404


def test_run_due_acts_once_per_close(client, auth, swing, db):  # noqa: F811
    from app.services import strategy_service as svc

    sid = client.post("/api/v1/my-strategies", json={"spec": BREAKOUT}, headers=auth).json()["id"]
    client.post(f"/api/v1/my-strategies/{sid}/deploy", json={"capital": 150000, "confirm": True}, headers=auth)
    first = svc.run_due(db)
    assert first and first[0]["status"] == "done"
    assert svc.run_due(db)[0]["status"] == "skipped"


def test_chat_tool_tests_and_saves_a_described_strategy(client, auth, swing, db):  # noqa: F811
    from app.models import User
    from app.services import chat_service, copilot_tools

    user = db.query(User).first()
    out = copilot_tools.run_tool("test_strategy", db, user, BREAKOUT)
    assert out["strategy_id"] and out["rules"]["entry"] and "total_return_pct" in out
    assert "equity_curve" not in out and "trade_list" not in out
    cards = chat_service._cards([{"tool": "test_strategy", "arguments": BREAKOUT}], [out])
    assert cards[0]["type"] == "strategy"
    bad = copilot_tools.run_tool("test_strategy", db, user, {**BREAKOUT, "exit": {}})
    assert bad["available"] is False and "not valid" in bad["reason"]


# --------------------------------------------------------------------------- access tokens

def test_access_tokens_act_for_the_user_but_cannot_escalate(client, auth, swing):  # noqa: F811
    made = client.post("/api/v1/me/tokens", json={"name": "Claude Desktop"}, headers=auth)
    assert made.status_code == 201
    token = made.json()["token"]
    assert token.startswith("wos_") and made.json()["prefix"] == token[:10]
    as_token = {"Authorization": f"Bearer {token}"}

    assert client.get("/api/v1/my-strategies", headers=as_token).status_code == 200
    assert client.get("/api/v1/paper/portfolio", headers=as_token).status_code == 200
    # Tokens cannot mint tokens, change the password or delete the account.
    assert client.post("/api/v1/me/tokens", json={"name": "x"}, headers=as_token).status_code == 403
    assert client.post("/api/v1/me/password", json={"current_password": "x", "new_password": "y" * 10},
                       headers=as_token).status_code == 403
    assert client.post("/api/v1/me/delete", json={"password": "x"}, headers=as_token).status_code == 403

    listed = client.get("/api/v1/me/tokens", headers=auth).json()["tokens"]
    assert listed[0]["uses"] >= 2 and "token" not in listed[0]
    assert client.delete(f"/api/v1/me/tokens/{listed[0]['id']}", headers=auth).status_code == 204
    assert client.get("/api/v1/my-strategies", headers=as_token).status_code == 401
    assert client.get("/api/v1/my-strategies", headers={"Authorization": "Bearer wos_madeup"}).status_code == 401
