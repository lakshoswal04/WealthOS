"""WealthOS as an MCP server: the models, market data, strategies and paper account inside Claude or ChatGPT.

Runs locally over stdio. It talks to the WealthOS API with a personal access
token, so it can do what you can in the app: read the model picks, the regime
and quotes, describe and backtest strategies, and paper trade. It cannot
change your password, manage tokens or touch broker keys, and nothing it does
reaches a real broker.

Configure it with two environment variables:

    WEALTHOS_API_URL   e.g. http://127.0.0.1:8010 or your deployed API
    WEALTHOS_TOKEN     wos_..., from WealthOS → Settings → AI assistants

Run ``python wealthos_mcp.py`` (stdio). See README.md for the Claude Desktop config.
"""

from __future__ import annotations

import os
from typing import Any, Literal

import httpx
from mcp.server.mcpserver import MCPServer
from mcp.types import ToolAnnotations

API_URL = os.environ.get("WEALTHOS_API_URL", "http://127.0.0.1:8010").rstrip("/")
TOKEN = os.environ.get("WEALTHOS_TOKEN", "")
TIMEOUT = float(os.environ.get("WEALTHOS_TIMEOUT", "60"))

READ = ToolAnnotations(readOnlyHint=True, openWorldHint=False)
WRITE = ToolAnnotations(readOnlyHint=False, destructiveHint=False, openWorldHint=False)

server = MCPServer(
    name="WealthOS",
    title="WealthOS — NSE models and paper trading",
    version="1.0.0",
    instructions=(
        "WealthOS ranks NIFTY 100 stocks with machine-learning swing models, tracks the market regime, "
        "backtests strategies people describe in plain English, and runs a paper-trading account at real NSE "
        "prices. Everything is research and paper trading, not investment advice: quote figures exactly as the "
        "tools return them, describe ranges as ranges, and never call a backtest a prediction. Orders are paper "
        "orders; place one only after the user has seen the preview and said yes."),
)


class WealthOSError(RuntimeError):
    """The API refused or failed; the message is safe to show the user."""


_client: httpx.Client | None = None


def client() -> httpx.Client:
    global _client
    if not TOKEN:
        raise WealthOSError("WEALTHOS_TOKEN is not set. Create a token in WealthOS → Settings → AI assistants "
                            "and add it to this server's environment.")
    if _client is None:
        _client = httpx.Client(base_url=f"{API_URL}/api/v1", timeout=TIMEOUT,
                               headers={"Authorization": f"Bearer {TOKEN}", "User-Agent": "wealthos-mcp/1.0"})
    return _client


def call(method: str, path: str, **kwargs: Any) -> Any:
    try:
        r = client().request(method, path, **kwargs)
    except httpx.HTTPError as exc:
        raise WealthOSError(f"Could not reach WealthOS at {API_URL}: {exc}") from None
    if r.status_code == 401:
        raise WealthOSError("WealthOS rejected the token. It may have been revoked; create a new one in Settings.")
    if r.status_code >= 400:
        try:
            detail = r.json().get("detail")
        except ValueError:
            detail = r.text[:300]
        raise WealthOSError(f"WealthOS said: {detail or r.status_code}")
    return r.json() if r.content else None


def _trim_backtest(bt: dict) -> dict:
    keep = ("rules", "symbols", "capital", "final_value", "total_return_pct", "annualized_return_pct",
            "max_drawdown_pct", "sharpe_ratio", "benchmark_return_pct", "benchmark_max_drawdown_pct", "trades",
            "open_positions", "win_rate_pct", "avg_trade_pct", "avg_hold_sessions", "disclosures", "disclaimer")
    out = {k: bt.get(k) for k in keep}
    out["recent_trades"] = (bt.get("trade_list") or [])[:10]
    return out


# --------------------------------------------------------------------------- market and models

@server.tool(annotations=READ)
def get_model_picks(limit: int = 10) -> dict:
    """Today's NIFTY 100 ranking from the WealthOS swing models: rank, sector, an 80% range for the next
    10 sessions, volatility-based stop and target, and the top reasons for each score. Research signals."""
    data = call("GET", "/signals", params={"limit": max(1, min(limit, 60))})
    return {k: data.get(k) for k in ("as_of", "horizon_sessions", "universe_size", "regime", "picks", "disclaimer")}


@server.tool(annotations=READ)
def get_market_regime() -> dict:
    """The market regime (calm, normal or stress) from a hidden-Markov model on NIFTY and India VIX, with
    its probabilities and how much of a book the models would invest at this level."""
    data = call("GET", "/signals/regime")
    data.pop("history", None)
    return data


@server.tool(annotations=READ)
def get_quote(symbol: str) -> dict:
    """The latest (usually 15-minute delayed) quote for an NSE stock or index, e.g. RELIANCE or NIFTY."""
    return call("GET", f"/markets/quote/{symbol.strip().upper()}")


@server.tool(annotations=READ)
def search_stocks(query: str) -> dict:
    """Find NIFTY 100 stocks and indices by symbol or company name."""
    return call("GET", "/markets/search", params={"q": query})


# --------------------------------------------------------------------------- strategies

@server.tool(annotations=READ)
def draft_strategy(description: str) -> dict:
    """Turn a plain-English trading idea into WealthOS rules (entry conditions, exits, sizing, universe),
    returned with a plain-English reading so the user can check them. Tests and saves nothing."""
    return call("POST", "/my-strategies/parse", json={"text": description})


@server.tool(annotations=READ)
def backtest_strategy(description: str | None = None, strategy_id: int | None = None,
                      years: Literal[1, 2, 5] = 2) -> dict:
    """Backtest a strategy on NSE daily prices, with fees, slippage and a next-open fill. Give either a
    plain-English description or the id of a saved strategy. Returns returns, drawdown, win rate, the
    benchmark, the last trades and the test's disclosures. Past results, not a forecast."""
    if strategy_id is not None:
        spec = call("GET", f"/my-strategies/{strategy_id}")["spec"]
    elif description:
        spec = call("POST", "/my-strategies/parse", json={"text": description})["spec"]
    else:
        raise WealthOSError("Give a description or a strategy_id.")
    return _trim_backtest(call("POST", "/my-strategies/backtest", json={"spec": spec, "years": years}))


@server.tool(annotations=WRITE)
def save_strategy(description: str) -> dict:
    """Draft rules from a description and save them to the user's My strategies in WealthOS, where they can
    be edited and deployed on paper. Returns the saved strategy with its 2-year backtest summary."""
    parsed = call("POST", "/my-strategies/parse", json={"text": description})
    return call("POST", "/my-strategies", json={"spec": parsed["spec"], "description": description})


@server.tool(annotations=READ)
def list_my_strategies() -> dict:
    """The user's saved strategies: rules, last backtest summary, and whether each is deployed on paper."""
    return call("GET", "/my-strategies")


@server.tool(annotations=READ)
def list_paper_deployments() -> dict:
    """Strategies running on paper: status, capital, value, P&L, open positions and their latest runs."""
    return call("GET", "/my-strategies/deployments")


# --------------------------------------------------------------------------- the paper account

@server.tool(annotations=READ)
def get_paper_portfolio() -> dict:
    """The user's paper account: cash, holdings with P&L, and open positions."""
    data = call("GET", "/paper/portfolio")
    data.pop("weekly_activity", None)
    for h in data.get("holdings", []):
        h.pop("sparkline", None)
    return data


@server.tool(annotations=WRITE)
def place_paper_order(symbol: str, side: Literal["buy", "sell"], quantity: int, confirm: bool = False) -> dict:
    """A market order for an NSE stock in the user's PAPER account (simulated; never sent to a broker).
    Call first with confirm=false to get a preview at the current price, show it to the user, and only call
    again with confirm=true after they agree."""
    symbol = symbol.strip().upper()
    if quantity <= 0:
        raise WealthOSError("Quantity must be at least 1.")
    if not confirm:
        quote = call("GET", f"/markets/quote/{symbol}")
        price = quote.get("ltp")
        return {"preview": True, "symbol": symbol, "side": side, "quantity": quantity, "price": price,
                "estimated_value": round(price * quantity, 2) if price else None, "account": "paper",
                "next_step": "Show this to the user. Call again with confirm=true only if they agree."}
    return call("POST", "/paper/orders", json={"instrument": "equity", "symbol": symbol, "side": side,
                                                "quantity": quantity, "order_type": "market", "product": "delivery"})


def main() -> None:
    server.run("stdio")


if __name__ == "__main__":
    main()
