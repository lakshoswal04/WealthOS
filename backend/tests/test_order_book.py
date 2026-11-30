"""The paper order book: stop-loss orders, modifying open orders, the event timeline, the trade book and depth."""

from __future__ import annotations

from app.models import User
from tests.fakes import connect_upstox


def _order(client, auth, **body):
    return client.post("/api/v1/paper/orders", headers=auth, json={
        "instrument": "equity", "symbol": "RELIANCE", "side": "buy", "quantity": 10, "product": "delivery", **body})


def _ltp(client, auth) -> float:
    return client.get("/api/v1/markets/quote/RELIANCE", headers=auth).json()["ltp"]


def test_stop_orders_are_checked_like_a_broker_would(client, auth, market):
    ltp = _ltp(client, auth)
    _order(client, auth)                                          # hold 10 to sell against
    bad = _order(client, auth, side="sell", order_type="sl-m", trigger_price=round(ltp * 1.05, 2))
    assert bad.status_code == 422 and "below the last price" in bad.json()["detail"]
    no_trigger = _order(client, auth, side="sell", order_type="sl-m")
    assert no_trigger.status_code == 422
    sl_bad = _order(client, auth, side="sell", order_type="sl", trigger_price=round(ltp * 0.95, 2), limit_price=round(ltp * 0.97, 2))
    assert sl_bad.status_code == 422 and "at or below the trigger" in sl_bad.json()["detail"]


def test_a_stop_waits_then_triggers_and_fills(client, auth, market, monkeypatch):
    from app.services import paper_trading_service as paper

    ltp = _ltp(client, auth)
    _order(client, auth)
    stop = _order(client, auth, side="sell", order_type="sl-m", trigger_price=round(ltp * 0.97, 2)).json()
    assert stop["status"] == "open" and stop["order_type_label"] == "SL-M"
    assert [e["status"] for e in stop["events"]] == ["placed", "waiting"]

    # The price falls through the trigger: the stop fires and fills at the market.
    real = paper.price
    monkeypatch.setattr(paper, "price", lambda inst, feed: {**real(inst, feed), "ltp": round(ltp * 0.95, 2)})
    orders = client.get("/api/v1/paper/orders", headers=auth).json()["orders"]
    done = next(o for o in orders if o["id"] == stop["id"])
    assert done["status"] == "filled" and done["fill_price"] == round(ltp * 0.95, 2) and done["triggered_at"]
    assert [e["status"] for e in done["events"]][-2:] == ["triggered", "filled"]
    trades = client.get("/api/v1/paper/trades", headers=auth).json()
    assert trades["total"] == 2 and trades["sold"] > 0


def test_open_orders_can_be_modified_and_may_fill_at_once(client, auth, market):
    ltp = _ltp(client, auth)
    resting = _order(client, auth, order_type="limit", limit_price=round(ltp * 0.9, 2)).json()
    assert resting["status"] == "open"
    smaller = client.patch(f"/api/v1/paper/orders/{resting['id']}", headers=auth, json={"quantity": 5}).json()
    assert smaller["quantity"] == 5 and smaller["status"] == "open" and smaller["events"][-1]["status"] == "modified"
    # Raising the limit above the market fills it immediately, at the market price.
    filled = client.patch(f"/api/v1/paper/orders/{resting['id']}", headers=auth, json={"limit_price": round(ltp * 1.02, 2)}).json()
    assert filled["status"] == "filled" and filled["fill_price"] == ltp
    again = client.patch(f"/api/v1/paper/orders/{resting['id']}", headers=auth, json={"quantity": 3})
    assert again.status_code == 422
    market_order = _order(client, auth).json()
    assert client.patch(f"/api/v1/paper/orders/{market_order['id']}", headers=auth, json={"quantity": 2}).status_code == 422


def test_cancel_is_recorded_in_the_timeline(client, auth, market):
    ltp = _ltp(client, auth)
    o = _order(client, auth, order_type="limit", limit_price=round(ltp * 0.9, 2)).json()
    c = client.post(f"/api/v1/paper/orders/{o['id']}/cancel", headers=auth).json()
    assert c["status"] == "cancelled" and c["events"][-1]["status"] == "cancelled"


def test_market_depth_needs_upstox_and_reads_five_levels(client, auth, market, seeded_db):
    r = client.get("/api/v1/markets/depth/RELIANCE", headers=auth)
    assert r.status_code == 409 and r.json()["code"] == "upstox_required"
    user = seeded_db.query(User).filter_by(email="investor@example.com").one()
    connect_upstox(seeded_db, user)
    d = client.get("/api/v1/markets/depth/RELIANCE", headers=auth).json()
    assert len(d["bids"]) == 5 and len(d["asks"]) == 5
    assert d["best_bid"] < d["best_ask"] and d["spread"] > 0
    assert d["bids"][0]["price"] > d["bids"][-1]["price"] and d["asks"][0]["price"] < d["asks"][-1]["price"]
    assert d["total_bid_quantity"] == 1500 and 0 < d["imbalance"] < 1


def test_an_index_says_it_has_no_book(client, auth, market, seeded_db):
    user = seeded_db.query(User).filter_by(email="investor@example.com").one()
    connect_upstox(seeded_db, user)
    r = client.get("/api/v1/markets/depth/NIFTY", headers=auth)
    assert r.status_code == 422 and "index" in r.json()["detail"] and "no order book" in r.json()["detail"]


def test_waiting_orders_act_in_the_background(client, auth, market, seeded_db, monkeypatch):
    """The scheduler's step fires a stop with nobody looking at the page."""
    from app.models import PaperOrder
    from app.services import paper_trading_service as paper

    ltp = _ltp(client, auth)
    _order(client, auth)
    stop = _order(client, auth, side="sell", order_type="sl-m", trigger_price=round(ltp * 0.97, 2)).json()
    assert paper.process_all_open_orders(seeded_db) == {"users": 1, "filled": 0}
    real = paper.price
    monkeypatch.setattr(paper, "price", lambda inst, feed: {**real(inst, feed), "ltp": round(ltp * 0.9, 2)})
    assert paper.process_all_open_orders(seeded_db) == {"users": 1, "filled": 1}
    seeded_db.expire_all()
    assert seeded_db.get(PaperOrder, stop["id"]).status == "filled"


def _race(n, work):
    """Run ``work(session)`` in n threads at once, each with its own session; returns results and errors."""
    import threading

    from tests.conftest import TestSession

    gate, out, errors = threading.Barrier(n), [], []

    def go():
        with TestSession() as s:
            try:
                gate.wait(10)
                out.append(work(s))
            except Exception as exc:  # noqa: BLE001
                s.rollback()
                errors.append(exc)

    threads = [threading.Thread(target=go) for _ in range(n)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(30)
    return out, errors


def test_simultaneous_first_requests_create_one_account(client, auth, market, seeded_db):
    from app.models import PaperAccount
    from app.services import paper_trading_service as paper

    user = seeded_db.query(User).filter_by(email="investor@example.com").one()
    seeded_db.query(PaperAccount).filter_by(user_id=user.id).delete()
    seeded_db.commit()
    uid = user.id

    def work(s):
        acct = paper.account(s, s.get(User, uid))
        s.commit()
        return acct.id

    out, errors = _race(6, work)
    assert not errors, errors
    assert len(set(out)) == 1


def test_a_waiting_order_is_filled_exactly_once_under_concurrency(client, auth, market, seeded_db, monkeypatch):
    """Two pages and the scheduler check the same order together: it must not fill twice."""
    import time

    from app.models import PaperAccount, PaperPosition
    from app.services import paper_trading_service as paper

    ltp = _ltp(client, auth)
    _order(client, auth, order_type="limit", limit_price=round(ltp * 0.95, 2), quantity=10)
    user = seeded_db.query(User).filter_by(email="investor@example.com").one()
    uid = user.id
    real = paper.price

    def slow(inst, feed):
        q = {**real(inst, feed), "ltp": round(ltp * 0.9, 2)}
        time.sleep(0.2)                      # widen the window the two checks overlap in
        return q

    monkeypatch.setattr(paper, "price", slow)
    out, errors = _race(4, lambda s: paper.process_open_orders(s, s.get(User, uid)))
    assert not errors, errors
    assert sum(out) == 1
    seeded_db.expire_all()
    pos = seeded_db.query(PaperPosition).filter_by(user_id=uid).one()
    assert pos.quantity == 10
    acct = seeded_db.query(PaperAccount).filter_by(user_id=uid).one()
    assert abs(float(acct.cash) - (1_000_000 - 10 * round(ltp * 0.95, 2))) < 0.01
