"""The MCP server's tools against a fake WealthOS API (no network)."""

from __future__ import annotations

import asyncio
import json

import httpx
import pytest

import wealthos_mcp as w


@pytest.fixture
def api(monkeypatch):
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        assert request.headers["authorization"] == "Bearer wos_test"
        path = request.url.path.removeprefix("/api/v1")
        if path == "/signals/regime":
            return httpx.Response(200, json={"available": True, "state": "normal", "history": [1, 2]})
        if path == "/markets/quote/TCS":
            return httpx.Response(200, json={"symbol": "TCS", "ltp": 2500.0})
        if path == "/my-strategies/parse":
            return httpx.Response(200, json={"spec": {"name": "x"}, "rules": {}, "source": "rules", "notes": []})
        if path == "/my-strategies/backtest":
            return httpx.Response(200, json={"total_return_pct": 4.2, "equity_curve": [1] * 300,
                                             "trade_list": [{"n": i} for i in range(40)], "disclosures": {}})
        if path == "/paper/orders" and request.method == "POST":
            return httpx.Response(200, json={"status": "filled", **json.loads(request.content)})
        if path == "/signals":
            return httpx.Response(401, json={"detail": "Could not validate credentials"})
        return httpx.Response(422, json={"detail": "Choose at least one stock."})

    monkeypatch.setattr(w, "TOKEN", "wos_test")
    monkeypatch.setattr(w, "_client", httpx.Client(base_url="http://wealthos.test/api/v1",
                                                   headers={"Authorization": "Bearer wos_test"},
                                                   transport=httpx.MockTransport(handler)))
    return seen


def test_every_tool_is_registered():
    names = {t.name for t in asyncio.run(w.server.list_tools())}
    assert {"get_model_picks", "backtest_strategy", "place_paper_order", "save_strategy"} <= names


def test_regime_drops_the_history(api):
    assert w.get_market_regime() == {"available": True, "state": "normal"}


def test_backtest_is_trimmed_for_the_model(api):
    out = w.backtest_strategy(description="buy TCS on a golden cross")
    assert out["total_return_pct"] == 4.2 and "equity_curve" not in out and len(out["recent_trades"]) == 10


def test_paper_orders_preview_before_they_place(api):
    preview = w.place_paper_order("tcs", "buy", 2)
    assert preview["preview"] is True and preview["estimated_value"] == 5000.0
    assert not any(r.method == "POST" for r in api)
    placed = w.place_paper_order("TCS", "buy", 2, confirm=True)
    assert placed["status"] == "filled" and placed["product"] == "delivery"


def test_errors_are_readable(api):
    with pytest.raises(w.WealthOSError, match="token"):
        w.get_model_picks()
    with pytest.raises(w.WealthOSError, match="at least one stock"):
        w.list_my_strategies()


def test_missing_token_says_where_to_get_one(monkeypatch):
    monkeypatch.setattr(w, "TOKEN", "")
    monkeypatch.setattr(w, "_client", None)
    with pytest.raises(w.WealthOSError, match="Settings"):
        w.get_quote("TCS")
