"""Market depth: the best five bids and offers, from the user's Upstox session.

Upstox's full market quote carries five levels of depth on each side for
stocks and F&O contracts. Without a session there is no depth at all (Yahoo
has none), so this raises `OptionsUnavailable` and the UI says why.
"""

from __future__ import annotations

from app.integrations.upstox.instruments import master
from app.services import live_market_service as live
from app.services import paper_trading_service as paper
from app.services.market_data import Feed, OptionsUnavailable


def _levels(rows) -> list[dict]:
    out = []
    for r in rows or []:
        try:
            price, qty = float(r.get("price") or 0), int(r.get("quantity") or 0)
        except (TypeError, ValueError):
            continue
        if price > 0 and qty > 0:
            out.append({"price": round(price, 2), "quantity": qty, "orders": int(r.get("orders") or 0)})
    return out


def depth(feed: Feed, symbol: str, option_type: str | None = None, strike: float | None = None,
          expiry: str | None = None) -> dict:
    instrument = "option" if option_type else "equity"
    info = live.instrument_info(symbol.upper().strip())
    if instrument == "equity" and info is not None and info["kind"] == "index":
        raise paper.OrderRejected(f"{symbol.upper()} is an index: it is not traded itself, so it has no order book. "
                                  "Pick one of its option contracts.")
    inst = paper.resolve(instrument, symbol, option_type, strike, expiry)
    feed.require()
    if inst.instrument == "option":
        contract = master.contract(inst.underlying, inst.expiry, float(inst.strike), inst.option_type)
        if contract is None:
            raise OptionsUnavailable(f"{inst.symbol} is not in the Upstox instrument list.", "no_master")
        raw = feed.contract_quotes([contract]).get(contract.instrument_key) or {}
    else:
        raw = feed.quotes([inst.symbol]).get(inst.symbol) or {}
    d = raw.get("depth") or {}
    bids, asks = _levels(d.get("buy")), _levels(d.get("sell"))
    ltp = float(raw.get("last_price") or 0) or None
    best_bid, best_ask = (bids[0]["price"] if bids else None), (asks[0]["price"] if asks else None)
    spread = round(best_ask - best_bid, 2) if best_bid and best_ask else None
    total_bid = int(raw.get("total_buy_quantity") or sum(b["quantity"] for b in bids))
    total_ask = int(raw.get("total_sell_quantity") or sum(a["quantity"] for a in asks))
    return {
        "symbol": inst.symbol, "instrument": inst.instrument, "ltp": ltp,
        "bids": bids, "asks": asks, "best_bid": best_bid, "best_ask": best_ask, "spread": spread,
        "spread_pct": round(spread / ltp * 100, 3) if spread and ltp else None,
        "total_bid_quantity": total_bid, "total_ask_quantity": total_ask,
        "imbalance": round(total_bid / (total_bid + total_ask), 3) if (total_bid + total_ask) else None,
        "source": "live", "as_of": live.now_ist().isoformat(timespec="seconds"),
        "note": "Top five bids and offers from Upstox. Paper orders still fill at the last traded price.",
    }
