"""My strategies: the library, paper deployments, and their after-close runs.

A deployment trades the strategy's rules on paper with its own capital and a
ledger of what it bought. After each completed session the scheduler reads
the rules on that session's close (``strategy_engine.latest_signals``): held
positions are checked against the stop, target, time limit and sell
conditions, then new entries are bought while there is room. Orders go
through the same paper engine as manual trades, tagged with the strategy, so
they appear in the order book and nothing reaches a broker.
"""

from __future__ import annotations

import logging
from datetime import date, datetime, timezone

import pandas as pd
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import Alert, StrategyDeployment, StrategyRun, User, UserStrategy
from app.models.enums import AlertSeverity, AlertType
from app.services import live_market_service as live
from app.services import paper_trading_service as paper
from app.services import strategy_engine as engine
from app.services.market_data import feed_for

log = logging.getLogger("wealthos.strategy")

MIN_CAPITAL = 10_000.0
MAX_STRATEGIES = 50
SUMMARY_KEYS = ("total_return_pct", "annualized_return_pct", "max_drawdown_pct", "sharpe_ratio",
                "benchmark_return_pct", "trades", "win_rate_pct", "avg_hold_sessions")


class StrategyNotFound(LookupError):
    pass


def tag_for(dep: StrategyDeployment) -> str:
    return f"strategy:{dep.id}"


# --------------------------------------------------------------------------- the library

def _get(db: Session, user: User, strategy_id: int) -> UserStrategy:
    row = db.get(UserStrategy, strategy_id)
    if row is None or row.user_id != user.id:
        raise StrategyNotFound("No such strategy.")
    return row


def _summary(spec: engine.StrategySpec) -> dict | None:
    try:
        bt = engine.backtest(spec, 2)
    except engine.StrategyError as exc:
        return {"available": False, "reason": str(exc)}
    return {"available": True, "years": 2, **{k: bt[k] for k in SUMMARY_KEYS},
            "window": bt["disclosures"]["window"], "tested_at": datetime.now(timezone.utc).isoformat()}


def _active_deployment(db: Session, strategy_id: int) -> StrategyDeployment | None:
    return db.scalars(select(StrategyDeployment).where(StrategyDeployment.strategy_id == strategy_id,
                                                       StrategyDeployment.status != "stopped")
                      .order_by(StrategyDeployment.id.desc())).first()


def strategy_dict(db: Session, row: UserStrategy) -> dict:
    spec = engine.StrategySpec.model_validate(row.spec)
    dep = _active_deployment(db, row.id)
    return {"id": row.id, "name": row.name, "description": row.description, "spec": row.spec,
            "rules": engine.describe(spec), "last_backtest": row.last_backtest,
            "deployment": {"id": dep.id, "status": dep.status} if dep else None,
            "created_at": row.created_at.isoformat() if row.created_at else None,
            "updated_at": row.updated_at.isoformat() if row.updated_at else None}


def list_strategies(db: Session, user: User) -> list[dict]:
    rows = db.scalars(select(UserStrategy).where(UserStrategy.user_id == user.id)
                      .order_by(UserStrategy.updated_at.desc(), UserStrategy.id.desc())).all()
    return [strategy_dict(db, r) for r in rows]


def get(db: Session, user: User, strategy_id: int) -> dict:
    return strategy_dict(db, _get(db, user, strategy_id))


def create(db: Session, user: User, spec: engine.StrategySpec, description: str | None = None) -> dict:
    count = len(db.scalars(select(UserStrategy.id).where(UserStrategy.user_id == user.id)).all())
    if count >= MAX_STRATEGIES:
        raise engine.StrategyError(f"You can keep up to {MAX_STRATEGIES} strategies; delete one first.")
    engine.resolve_symbols(spec.universe)
    row = UserStrategy(user_id=user.id, name=spec.name, description=(description or None),
                       spec=spec.model_dump(), last_backtest=_summary(spec))
    db.add(row)
    db.commit()
    db.refresh(row)
    return strategy_dict(db, row)


def update(db: Session, user: User, strategy_id: int, spec: engine.StrategySpec, description: str | None = None) -> dict:
    row = _get(db, user, strategy_id)
    engine.resolve_symbols(spec.universe)
    row.name, row.spec, row.last_backtest = spec.name, spec.model_dump(), _summary(spec)
    if description is not None:
        row.description = description or None
    db.commit()
    db.refresh(row)
    return strategy_dict(db, row)


def delete(db: Session, user: User, strategy_id: int) -> None:
    row = _get(db, user, strategy_id)
    dep = _active_deployment(db, row.id)
    if dep is not None:
        raise engine.StrategyError("Stop its paper deployment before deleting the strategy.")
    db.delete(row)
    db.commit()


# --------------------------------------------------------------------------- deploying on paper

def _available_cash(db: Session, user: User) -> float:
    return float(paper.portfolio(db, user, feed=None)["available"])


def deploy_preview(db: Session, user: User, strategy_id: int, capital: float) -> dict:
    """Everything the confirmation card shows. Places nothing."""
    row = _get(db, user, strategy_id)
    spec = engine.StrategySpec.model_validate(row.spec)
    rules = engine.describe(spec)
    available = _available_cash(db, user)
    problems = []
    if capital < MIN_CAPITAL:
        problems.append(f"Use at least ₹{MIN_CAPITAL:,.0f}.")
    if capital > available:
        problems.append(f"Your paper account has ₹{available:,.0f} available.")
    if _active_deployment(db, row.id) is not None:
        problems.append("This strategy is already deployed. Stop that deployment first.")
    warnings = [
        "Runs on paper only: every order is simulated at real NSE prices and nothing reaches a broker.",
        "It acts once after each market close, at the latest available (delayed) price, while the backtest fills at the next open.",
        "Positions it opens merge with any you hold by hand in the same stocks; it only sells shares it bought.",
    ]
    bt = row.last_backtest or {}
    if bt.get("available") and (bt.get("total_return_pct") or 0) < 0:
        warnings.insert(0, f"Its last 2-year backtest lost {abs(bt['total_return_pct']):.1f}%.")
    return {
        "strategy": {"id": row.id, "name": row.name},
        "mode": "Paper trading",
        "capital": round(capital, 2),
        "available_cash": round(available, 2),
        "per_trade_amount": round(capital * spec.sizing.per_trade_pct / 100, 2),
        "max_positions": spec.sizing.max_positions,
        "timeframe": "Daily, after the close",
        "universe": rules["universe"],
        "entry": rules["entry"],
        "exits": rules["exits"],
        "sizing": rules["sizing"],
        "last_backtest": bt or None,
        "warnings": warnings,
        "problems": problems,
        "can_deploy": not problems,
    }


def deploy(db: Session, user: User, strategy_id: int, capital: float) -> dict:
    preview = deploy_preview(db, user, strategy_id, capital)
    if not preview["can_deploy"]:
        raise engine.StrategyError(" ".join(preview["problems"]))
    row = _get(db, user, strategy_id)
    dep = StrategyDeployment(user_id=user.id, strategy_id=row.id, status="running", capital=float(capital),
                             cash=float(capital), positions={}, spec=row.spec)
    db.add(dep)
    db.commit()
    db.refresh(dep)
    return deployment_dict(db, dep)


def _get_deployment(db: Session, user: User, deployment_id: int) -> StrategyDeployment:
    dep = db.get(StrategyDeployment, deployment_id)
    if dep is None or dep.user_id != user.id:
        raise StrategyNotFound("No such deployment.")
    return dep


def _price(sym: str, feed, fallback: float | None) -> float | None:
    q = live.get_quote(sym, feed)
    if q is not None and q.ltp:
        return float(q.ltp)
    return float(fallback) if fallback else None


def _value(dep: StrategyDeployment, feed) -> tuple[float, list[dict]]:
    rows, total = [], float(dep.cash)
    for sym, p in (dep.positions or {}).items():
        price = _price(sym, feed, p.get("last_close") or p["entry_price"])
        value = (price or 0) * p["qty"]
        total += value
        rows.append({"symbol": sym, "quantity": p["qty"], "entry_price": p["entry_price"], "entry_date": p["entry_date"],
                     "price": round(price, 2) if price else None, "value": round(value, 2),
                     "return_pct": round((price / p["entry_price"] - 1) * 100, 2) if price else None,
                     "sessions": p.get("sessions", 0)})
    return total, rows


def deployment_dict(db: Session, dep: StrategyDeployment, feed=None, runs_limit: int = 20) -> dict:
    user = db.get(User, dep.user_id)
    feed = feed if feed is not None else feed_for(db, user)
    value, positions = _value(dep, feed)
    runs = db.scalars(select(StrategyRun).where(StrategyRun.deployment_id == dep.id)
                      .order_by(StrategyRun.run_on.desc(), StrategyRun.id.desc()).limit(runs_limit)).all()
    row = db.get(UserStrategy, dep.strategy_id)
    return {
        "id": dep.id, "strategy_id": dep.strategy_id, "strategy_name": row.name if row else None,
        "status": dep.status, "capital": dep.capital, "cash": round(dep.cash, 2), "value": round(value, 2),
        "pnl": round(value - dep.capital, 2), "pnl_pct": round((value / dep.capital - 1) * 100, 2) if dep.capital else None,
        "positions": positions, "rules": engine.describe(engine.StrategySpec.model_validate(dep.spec)),
        "last_run_on": str(dep.last_run_on) if dep.last_run_on else None,
        "created_at": dep.created_at.isoformat() if dep.created_at else None,
        "runs": [{"id": r.id, "run_on": str(r.run_on), "mode": r.mode, "orders": r.orders or [], "notes": r.notes or [],
                  "value": r.value} for r in runs],
    }


def list_deployments(db: Session, user: User) -> list[dict]:
    rows = db.scalars(select(StrategyDeployment).where(StrategyDeployment.user_id == user.id)
                      .order_by(StrategyDeployment.id.desc())).all()
    feed = feed_for(db, user)
    return [deployment_dict(db, d, feed, runs_limit=3) for d in rows]


def get_deployment(db: Session, user: User, deployment_id: int) -> dict:
    return deployment_dict(db, _get_deployment(db, user, deployment_id))


def set_status(db: Session, user: User, deployment_id: int, action: str, sell: bool = True) -> dict:
    dep = _get_deployment(db, user, deployment_id)
    if dep.status == "stopped":
        raise engine.StrategyError("This deployment has already been stopped.")
    if action == "pause":
        dep.status = "paused"
    elif action == "resume":
        dep.status = "running"
    elif action == "stop":
        notes = []
        if sell and dep.positions:
            feed = feed_for(db, user)
            for sym, p in list(dep.positions.items()):
                fill = _sell(db, user, dep, sym, p["qty"], feed)
                if fill is None:
                    notes.append(f"Could not sell {sym}; it stays in your paper portfolio.")
                else:
                    dep.cash += fill
                    del dep.positions[sym]
            dep.positions = dict(dep.positions)
        dep.status, dep.stopped_at = "stopped", datetime.now(timezone.utc)
        db.commit()
        return {**deployment_dict(db, dep), "notes": notes}
    else:
        raise engine.StrategyError("Unknown action.")
    db.commit()
    return deployment_dict(db, dep)


# --------------------------------------------------------------------------- the after-close run

def _sell(db: Session, user: User, dep: StrategyDeployment, sym: str, qty: int, feed) -> float | None:
    try:
        order = paper.place_order(db, user, instrument="equity", symbol=sym, side="sell", quantity=qty,
                                  product="delivery", tag=tag_for(dep), feed=feed)
    except paper.OrderRejected as exc:
        log.info("strategy %s: sell %s rejected: %s", dep.id, sym, exc)
        return None
    if order.status != "filled":
        return None
    return float(order.fill_price) * int(order.quantity)


def _sessions_between(frames: dict[str, pd.DataFrame], last: date | None, today: date) -> int:
    if last is None:
        return 1
    cal = sorted(set().union(*[f.index for f in frames.values()]))
    return max(1, sum(1 for d in cal if last < d.date() <= today))


def run(db: Session, dep: StrategyDeployment, mode: str = "manual") -> dict:
    """Read the rules on the latest completed session and place the paper orders they call for."""
    if dep.status != "running" and mode == "auto":
        return {"status": "skipped", "reason": f"The deployment is {dep.status}."}
    if dep.status == "stopped":
        raise engine.StrategyError("This deployment has been stopped.")
    user = db.get(User, dep.user_id)
    spec = engine.StrategySpec.model_validate(dep.spec)
    frames = engine.load(spec, 2)
    today = max(f.index.max() for f in frames.values()).date()
    if dep.last_run_on and dep.last_run_on >= today:
        return {"status": "skipped", "reason": f"Already ran for {today}; the next run is after the next close."}
    sig = engine.latest_signals(spec, frames)
    feed = feed_for(db, user)
    step = _sessions_between(frames, dep.last_run_on, today)
    x, sz = spec.exit, spec.sizing
    positions = {s: dict(p) for s, p in (dep.positions or {}).items()}
    orders, notes = [], []

    # Exits first, so their cash and slots are free for today's entries.
    for sym, p in list(positions.items()):
        p["sessions"] = int(p.get("sessions", 0)) + step
        s = sig.get(sym)
        close = s["close"] if s else p.get("last_close") or p["entry_price"]
        p["last_close"] = close
        reason = None
        if x.stop_loss_pct and close <= p["entry_price"] * (1 - x.stop_loss_pct / 100):
            reason = f"stop: closed {((close / p['entry_price']) - 1) * 100:.1f}% from entry"
        elif x.take_profit_pct and close >= p["entry_price"] * (1 + x.take_profit_pct / 100):
            reason = f"target: closed {((close / p['entry_price']) - 1) * 100:+.1f}% from entry"
        elif x.max_hold_days and p["sessions"] >= x.max_hold_days:
            reason = f"time limit: held {p['sessions']} sessions"
        elif s and s["exit"]:
            reason = "sell condition met"
        if not reason:
            continue
        fill = _sell(db, user, dep, sym, p["qty"], feed)
        if fill is None:
            notes.append(f"{sym}: the sell ({reason}) could not be placed; it will try again after the next close.")
            continue
        dep.cash += fill
        orders.append({"side": "sell", "symbol": sym, "quantity": p["qty"], "price": round(fill / p["qty"], 2),
                       "reason": reason})
        del positions[sym]

    equity = dep.cash + sum(p["qty"] * p.get("last_close", p["entry_price"]) for p in positions.values())
    room = sz.max_positions - len(positions)
    candidates = [s for s, v in sig.items() if v["entry"] and s not in positions]
    if candidates and room <= 0:
        notes.append(f"{len(candidates)} stock(s) met the buy rules, but all {sz.max_positions} slots are in use.")
    for sym in candidates[:max(room, 0)]:
        price = _price(sym, feed, sig[sym]["close"])
        if not price:
            notes.append(f"{sym}: no price to trade at.")
            continue
        budget = min(dep.cash, equity * sz.per_trade_pct / 100)
        qty = int(budget // (price * 1.002))
        if qty <= 0:
            notes.append(f"{sym}: met the buy rules but the strategy's cash (₹{dep.cash:,.0f}) is too low.")
            continue
        try:
            order = paper.place_order(db, user, instrument="equity", symbol=sym, side="buy", quantity=qty,
                                      product="delivery", tag=tag_for(dep), feed=feed)
        except paper.OrderRejected as exc:
            notes.append(f"{sym}: {exc}")
            continue
        if order.status != "filled":
            notes.append(f"{sym}: {order.reject_reason or order.status}")
            continue
        fill_price = float(order.fill_price)
        dep.cash -= fill_price * int(order.quantity)
        positions[sym] = {"qty": int(order.quantity), "entry_price": round(fill_price, 2), "entry_date": str(today),
                          "sessions": 0, "last_close": sig[sym]["close"]}
        orders.append({"side": "buy", "symbol": sym, "quantity": int(order.quantity), "price": round(fill_price, 2),
                       "reason": "buy rules met: " + engine.describe(spec)["entry"].removeprefix("Buy when ")})
    if not orders and not notes:
        notes.append("No stock met the rules on this close; nothing to do.")

    dep.positions = positions
    dep.cash = round(dep.cash, 2)
    dep.last_run_on = today
    value, _ = _value(dep, feed)
    db.add(StrategyRun(deployment_id=dep.id, run_on=today, mode=mode, orders=orders, notes=notes, value=round(value, 2)))
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        return {"status": "skipped", "reason": f"Already ran for {today}."}
    if orders:
        row = db.get(UserStrategy, dep.strategy_id)
        db.add(Alert(user_id=user.id, alert_type=AlertType.STRATEGY, severity=AlertSeverity.INFO,
                     title=f"“{row.name if row else 'Your strategy'}” placed {len(orders)} paper order(s)",
                     message="; ".join(f"{o['side']} {o['quantity']} {o['symbol']} ({o['reason']})" for o in orders)[:500],
                     details={"deployment_id": dep.id, "run_on": str(today)}))
        db.commit()
    return {"status": "done", "run_on": str(today), "orders": orders, "notes": notes, "value": round(value, 2)}


def run_now(db: Session, user: User, deployment_id: int) -> dict:
    dep = _get_deployment(db, user, deployment_id)
    result = run(db, dep, mode="manual")
    return {"result": result, "deployment": deployment_dict(db, dep)}


def run_due(db: Session) -> list[dict]:
    """Run every running deployment that has not yet acted on the latest completed session."""
    out = []
    for dep in db.scalars(select(StrategyDeployment).where(StrategyDeployment.status == "running")).all():
        try:
            out.append({"deployment_id": dep.id, **run(db, dep, mode="auto")})
        except Exception as exc:  # noqa: BLE001 - one deployment's failure must not stop the others
            db.rollback()
            log.warning("strategy deployment %s failed: %s", dep.id, exc)
    return out
