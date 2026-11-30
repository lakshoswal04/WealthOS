"""Strategies people describe themselves: the rule format, its evaluation, and a portfolio backtest.

A strategy is plain data (``StrategySpec``): a universe of NSE stocks, entry
conditions that must all hold, exits (signal conditions, a stop, a target, a
time limit), and position sizing. Conditions compare two operands, each a
price field, an indicator or a number, so "RSI(14) below 30 while above the
200-day average" is::

    entry = [rsi(14) < 30, close > sma(200)]

The backtest is a long-only portfolio simulation on daily bars:

* a signal is read on a session's close and filled at the **next** session's
  open, so nothing uses information it would not have had;
* stops, targets and time limits are checked on closes, also filled next open;
* every fill pays fees and slippage, both reported;
* the first sessions only warm the indicators up; trading starts after them,
  and the result says how many were used.

Live paper runs (``strategy_runner``) evaluate exactly the same rules.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Literal

import numpy as np
import pandas as pd
from pydantic import BaseModel, Field, model_validator

from wealthos_core.indicators import crossed_above, crossed_below, ema, macd, rsi, sma
from wealthos_core.metrics import sharpe_ratio
from wealthos_core.returns import annualized_return, total_return
from wealthos_core.risk import max_drawdown

from app.services import live_market_service as live

FEE_PER_SIDE = 0.001        # brokerage, STT, exchange and stamp charges, roughly 0.1% a side
SLIPPAGE = 0.0005           # 0.05% worse than the open on every fill
START_CAPITAL = 1_000_000.0
MAX_SYMBOLS = 100
MAX_SYMBOLS_LONG = 10       # a 5-year test downloads each stock's history separately

DISCLAIMER = ("A backtest of rules you wrote, on past prices. It is not a forecast and not "
              "investment advice; paper trade a strategy before trusting it.")

# --------------------------------------------------------------------------- the rule format

OPERANDS = ("close", "open", "high", "low", "volume", "sma", "ema", "rsi", "macd", "macd_signal",
            "macd_hist", "highest_high", "lowest_low", "return_pct", "volume_sma", "atr",
            "bb_upper", "bb_lower", "number")
OperandName = Literal["close", "open", "high", "low", "volume", "sma", "ema", "rsi", "macd", "macd_signal",
                      "macd_hist", "highest_high", "lowest_low", "return_pct", "volume_sma", "atr",
                      "bb_upper", "bb_lower", "number"]
PERIODIC = {"sma": 50, "ema": 20, "rsi": 14, "highest_high": 20, "lowest_low": 20, "return_pct": 20,
            "volume_sma": 20, "atr": 14, "bb_upper": 20, "bb_lower": 20}
LABELS = {"close": "Close", "open": "Open", "high": "High", "low": "Low", "volume": "Volume", "sma": "SMA",
          "ema": "EMA", "rsi": "RSI", "macd": "MACD", "macd_signal": "MACD signal", "macd_hist": "MACD histogram",
          "highest_high": "highest high", "lowest_low": "lowest low", "return_pct": "return %",
          "volume_sma": "average volume", "atr": "ATR", "bb_upper": "upper Bollinger band",
          "bb_lower": "lower Bollinger band"}
OPS = {">": "is above", "<": "is below", ">=": "is at or above", "<=": "is at or below",
       "crosses_above": "crosses above", "crosses_below": "crosses below"}


class Operand(BaseModel):
    name: OperandName
    period: int | None = Field(default=None, ge=1, le=260)
    value: float | None = None

    @model_validator(mode="after")
    def _check(self) -> Operand:
        if self.name == "number":
            if self.value is None or not math.isfinite(self.value):
                raise ValueError("A number operand needs a value.")
        elif self.name in PERIODIC and self.period is None:
            self.period = PERIODIC[self.name]
        return self


class Condition(BaseModel):
    left: Operand
    op: Literal[">", "<", ">=", "<=", "crosses_above", "crosses_below"]
    right: Operand

    @model_validator(mode="after")
    def _check(self) -> Condition:
        if self.left.name == "number" and self.right.name == "number":
            raise ValueError("A condition must compare at least one price or indicator.")
        return self


class Universe(BaseModel):
    kind: Literal["symbols", "nifty100", "sector"] = "symbols"
    symbols: list[str] = Field(default_factory=list, max_length=MAX_SYMBOLS)
    sector: str | None = None


class Exit(BaseModel):
    any: list[Condition] = Field(default_factory=list, max_length=6)
    stop_loss_pct: float | None = Field(default=None, gt=0, le=50)
    take_profit_pct: float | None = Field(default=None, gt=0, le=200)
    max_hold_days: int | None = Field(default=None, ge=1, le=250)


class Sizing(BaseModel):
    per_trade_pct: float = Field(default=10.0, gt=0, le=100)
    max_positions: int = Field(default=5, ge=1, le=20)


class StrategySpec(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    universe: Universe
    entry: list[Condition] = Field(min_length=1, max_length=6)
    exit: Exit
    sizing: Sizing = Field(default_factory=Sizing)

    @model_validator(mode="after")
    def _check(self) -> StrategySpec:
        x = self.exit
        if not (x.any or x.stop_loss_pct or x.take_profit_pct or x.max_hold_days):
            raise ValueError("Give the strategy at least one way out: a sell condition, a stop, a target or a time limit.")
        return self


class StrategyError(ValueError):
    """The strategy cannot be run as written; the message says why."""


# --------------------------------------------------------------------------- plain-English rendering

def _operand_text(o: Operand) -> str:
    if o.name == "number":
        v = o.value or 0.0
        return f"{v:g}"
    label = LABELS[o.name]
    if o.name in ("highest_high", "lowest_low"):
        return f"the {o.period}-day {label}"
    if o.name == "return_pct":
        return f"the {o.period}-day return %"
    if o.name == "volume_sma":
        return f"the {o.period}-day average volume"
    if o.name in PERIODIC:
        return f"{label}({o.period})"
    return label


def condition_text(c: Condition) -> str:
    return f"{_operand_text(c.left)} {OPS[c.op]} {_operand_text(c.right)}"


def universe_text(u: Universe) -> str:
    if u.kind == "nifty100":
        return "Every NIFTY 100 stock"
    if u.kind == "sector":
        return f"NIFTY 100 stocks in {u.sector}"
    return ", ".join(u.symbols) if u.symbols else "No stocks chosen"


def describe(spec: StrategySpec) -> dict:
    """The rules in plain English, for the review card."""
    x = spec.exit
    exits = [f"Sell when {condition_text(c)}" for c in x.any]
    if x.stop_loss_pct:
        exits.append(f"Stop: sell if it falls {x.stop_loss_pct:g}% below the entry")
    if x.take_profit_pct:
        exits.append(f"Target: sell if it rises {x.take_profit_pct:g}% above the entry")
    if x.max_hold_days:
        exits.append(f"Time limit: sell after {x.max_hold_days} sessions")
    return {
        "universe": universe_text(spec.universe),
        "entry": "Buy when " + " and ".join(condition_text(c) for c in spec.entry),
        "exits": exits,
        "sizing": f"{spec.sizing.per_trade_pct:g}% of the account per trade, at most {spec.sizing.max_positions} open at once",
        "timeframe": "Daily bars: decided on the close, filled at the next open",
    }


# --------------------------------------------------------------------------- evaluation

def lookback(o: Operand) -> int:
    """Sessions an operand needs before its value means anything."""
    p = o.period or 0
    return {"sma": p, "ema": 3 * p, "rsi": 3 * p, "macd": 60, "macd_signal": 60, "macd_hist": 60,
            "highest_high": p + 1, "lowest_low": p + 1, "return_pct": p + 1, "volume_sma": p,
            "atr": 3 * p, "bb_upper": p, "bb_lower": p}.get(o.name, 1)


def warmup(spec: StrategySpec) -> int:
    ops = [o for c in [*spec.entry, *spec.exit.any] for o in (c.left, c.right)]
    return max([lookback(o) for o in ops] + [1])


def series(o: Operand, f: pd.DataFrame) -> pd.Series:
    close = f["close"]
    p = o.period or 0
    if o.name == "number":
        return pd.Series(float(o.value or 0.0), index=f.index)
    if o.name in ("close", "open", "high", "low", "volume"):
        return f[o.name].astype(float)
    if o.name == "sma":
        return sma(close, p)
    if o.name == "ema":
        return ema(close, p)
    if o.name == "rsi":
        return rsi(close, p)
    if o.name in ("macd", "macd_signal", "macd_hist"):
        m = macd(close)
        return {"macd": m["macd"], "macd_signal": m["signal"], "macd_hist": m["macd"] - m["signal"]}[o.name]
    if o.name == "highest_high":
        return f["high"].rolling(p, min_periods=p).max().shift(1)       # the past p sessions, not today
    if o.name == "lowest_low":
        return f["low"].rolling(p, min_periods=p).min().shift(1)
    if o.name == "return_pct":
        return (close / close.shift(p) - 1.0) * 100.0
    if o.name == "volume_sma":
        return f["volume"].astype(float).rolling(p, min_periods=p).mean()
    if o.name == "atr":
        prev = close.shift(1)
        tr = pd.concat([f["high"] - f["low"], (f["high"] - prev).abs(), (f["low"] - prev).abs()], axis=1).max(axis=1)
        return tr.ewm(alpha=1 / p, adjust=False, min_periods=p).mean()
    if o.name in ("bb_upper", "bb_lower"):
        mid, sd = sma(close, p), close.rolling(p, min_periods=p).std()
        return mid + 2 * sd if o.name == "bb_upper" else mid - 2 * sd
    raise StrategyError(f"Unknown operand {o.name!r}.")


def evaluate(c: Condition, f: pd.DataFrame) -> pd.Series:
    a, b = series(c.left, f), series(c.right, f)
    if c.op == "crosses_above":
        out = crossed_above(a, b)
    elif c.op == "crosses_below":
        out = crossed_below(a, b)
    else:
        out = {">": a > b, "<": a < b, ">=": a >= b, "<=": a <= b}[c.op]
    # A comparison against a missing value is never true.
    return out.fillna(False).astype(bool) & a.notna() & b.notna()


def signals(spec: StrategySpec, f: pd.DataFrame) -> tuple[pd.Series, pd.Series]:
    """(entry signal, signal exit) on each session's close."""
    entry = pd.Series(True, index=f.index)
    for c in spec.entry:
        entry &= evaluate(c, f)
    exit_ = pd.Series(False, index=f.index)
    for c in spec.exit.any:
        exit_ |= evaluate(c, f)
    return entry, exit_


# --------------------------------------------------------------------------- data

def resolve_symbols(u: Universe) -> list[str]:
    uni = live.universe()
    known = set(uni["symbol"]) if not uni.empty else set()
    if u.kind == "nifty100":
        syms = list(uni["symbol"])
    elif u.kind == "sector":
        if not u.sector:
            raise StrategyError("Choose a sector.")
        syms = list(uni.loc[uni["sector"].str.lower() == u.sector.lower(), "symbol"])
        if not syms:
            raise StrategyError(f"No NIFTY 100 stocks are in a sector called {u.sector!r}.")
    else:
        syms = [s.upper().strip() for s in u.symbols if s.strip()]
        unknown = [s for s in syms if known and s not in known]
        if unknown:
            raise StrategyError(f"Not in the NIFTY 100 universe: {', '.join(unknown)}.")
        if not syms:
            raise StrategyError("Choose at least one stock.")
    return list(dict.fromkeys(syms))


def _frame(symbol: str, years: float) -> pd.DataFrame | None:
    if years <= 2:
        hist = live.daily_store.history(symbol)
    else:
        try:
            bars = live.get_candles(symbol, "1D", "5Y")["bars"]
        except live.MarketDataUnavailable:
            bars = []
        hist = None
        if bars:
            hist = pd.DataFrame(bars)
            hist.index = pd.to_datetime(hist["time"], unit="s").dt.normalize()
    if hist is None or hist.empty:
        return None
    f = hist[["open", "high", "low", "close", "volume"]].astype(float).dropna(subset=["open", "close"])
    f.index = pd.to_datetime(f.index).normalize()
    return f[~f.index.duplicated(keep="last")].sort_index()


def load(spec: StrategySpec, years: float) -> dict[str, pd.DataFrame]:
    syms = resolve_symbols(spec.universe)
    if years > 2 and len(syms) > MAX_SYMBOLS_LONG:
        raise StrategyError(f"A 5-year test is limited to {MAX_SYMBOLS_LONG} stocks; choose fewer stocks or 1–2 years.")
    frames = {s: f for s in syms if (f := _frame(s, years)) is not None and len(f) >= 30}
    if not frames:
        raise StrategyError("No daily price history is available for these stocks yet. Try again in a minute.")
    return frames


# --------------------------------------------------------------------------- the backtest

@dataclass
class Position:
    symbol: str
    qty: int
    entry_price: float
    entry_date: pd.Timestamp
    cost: float
    days: int = 0


def _pct(x: float | None) -> float | None:
    return None if x is None or not math.isfinite(x) else round(x * 100, 2)


def backtest(spec: StrategySpec, years: float = 2.0, capital: float = START_CAPITAL) -> dict:
    if years not in (1, 2, 5):
        raise StrategyError("Test over 1, 2 or 5 years.")
    frames = load(spec, years)
    warm = warmup(spec)

    # One calendar for the portfolio; each stock's signals on its own bars.
    calendar = sorted(set().union(*[f.index for f in frames.values()]))
    calendar = pd.DatetimeIndex(calendar)
    end = calendar.max()
    window_start = end - pd.Timedelta(days=int(365 * years))
    sig = {}
    for s, f in frames.items():
        e, x = signals(spec, f)
        # Not tradeable until the indicators have warmed up on this stock's own history.
        valid = pd.Series(np.arange(len(f)) >= warm, index=f.index)
        sig[s] = (e & valid, x)
    test_days = calendar[calendar >= window_start]
    first_tradeable = min((f.index[min(warm, len(f) - 1)] for f in frames.values()), default=end)
    test_days = test_days[test_days >= first_tradeable]
    if len(test_days) < 20:
        raise StrategyError("Not enough history after the indicators' warm-up; shorten the longest period or test 5 years.")

    cash, positions = float(capital), {}
    pending_buys: list[str] = []
    pending_sells: dict[str, str] = {}
    trades: list[dict] = []
    equity_points: list[tuple[pd.Timestamp, float]] = []
    sz = spec.sizing
    x = spec.exit

    def price_on(sym: str, day: pd.Timestamp, field: str) -> float | None:
        f = frames[sym]
        if day not in f.index:
            return None
        v = float(f.at[day, field])
        return v if math.isfinite(v) and v > 0 else None

    for day in test_days:
        # 1) Fill yesterday's decisions at today's open.
        for sym, reason in list(pending_sells.items()):
            pos = positions.get(sym)
            px = price_on(sym, day, "open")
            if pos is None or px is None:
                continue
            fill = px * (1 - SLIPPAGE)
            proceeds = pos.qty * fill * (1 - FEE_PER_SIDE)
            cash += proceeds
            trades.append({"symbol": sym, "entry_date": str(pos.entry_date.date()), "entry_price": round(pos.entry_price, 2),
                           "exit_date": str(day.date()), "exit_price": round(fill, 2), "quantity": pos.qty,
                           "pnl": round(proceeds - pos.cost, 2), "return_pct": round((proceeds / pos.cost - 1) * 100, 2),
                           "sessions": pos.days, "reason": reason})
            del positions[sym]
            del pending_sells[sym]
        equity_open = cash + sum(p.qty * (price_on(p.symbol, day, "open") or p.entry_price) for p in positions.values())
        for sym in pending_buys:
            if len(positions) >= sz.max_positions or sym in positions:
                continue
            px = price_on(sym, day, "open")
            if px is None:
                continue
            fill = px * (1 + SLIPPAGE)
            budget = min(cash, equity_open * sz.per_trade_pct / 100)
            qty = int(budget // (fill * (1 + FEE_PER_SIDE)))
            if qty <= 0:
                continue
            cost = qty * fill * (1 + FEE_PER_SIDE)
            cash -= cost
            positions[sym] = Position(sym, qty, fill, day, cost)
        pending_buys = []

        # 2) Read today's close: exits for what is held, entries for what is not.
        for sym, pos in positions.items():
            close = price_on(sym, day, "close")
            if close is None:
                continue
            pos.days += 1
            reason = None
            if x.stop_loss_pct and close <= pos.entry_price * (1 - x.stop_loss_pct / 100):
                reason = "stop"
            elif x.take_profit_pct and close >= pos.entry_price * (1 + x.take_profit_pct / 100):
                reason = "target"
            elif x.max_hold_days and pos.days >= x.max_hold_days:
                reason = "time limit"
            elif day in sig[sym][1].index and bool(sig[sym][1].at[day]):
                reason = "sell signal"
            if reason:
                pending_sells[sym] = reason
        room = sz.max_positions - len(positions) + len(pending_sells)
        if room > 0:
            ready = [s for s in frames if s not in positions and day in sig[s][0].index and bool(sig[s][0].at[day])]
            pending_buys = ready[:room]

        mark = cash + sum(p.qty * (price_on(p.symbol, day, "close") or p.entry_price) for p in positions.values())
        equity_points.append((day, mark))

    # Positions still open at the end are valued at the last close and listed as open.
    last = test_days[-1]
    for sym, pos in positions.items():
        close = price_on(sym, last, "close") or pos.entry_price
        value = pos.qty * close
        trades.append({"symbol": sym, "entry_date": str(pos.entry_date.date()), "entry_price": round(pos.entry_price, 2),
                       "exit_date": None, "exit_price": round(close, 2), "quantity": pos.qty,
                       "pnl": round(value - pos.cost, 2), "return_pct": round((value / pos.cost - 1) * 100, 2),
                       "sessions": pos.days, "reason": "still open"})

    equity = pd.Series([v for _, v in equity_points], index=pd.DatetimeIndex([d for d, _ in equity_points]))
    rets = equity.pct_change().fillna(equity.iloc[0] / capital - 1)

    # Benchmark: the same stocks held in equal weight for the whole window.
    closes = pd.DataFrame({s: f["close"] for s, f in frames.items()}).reindex(test_days).ffill()
    bench_rets = closes.pct_change().mean(axis=1).fillna(0.0)

    closed = [t for t in trades if t["exit_date"]]
    wins = [t for t in closed if t["pnl"] > 0]
    sharpe = sharpe_ratio(rets)
    step = max(1, len(equity) // 240)
    bench_curve = (1 + bench_rets).cumprod() * capital
    curve = [{"date": str(d.date()), "strategy": round(float(v), 2), "benchmark": round(float(b), 2)}
             for d, v, b in zip(equity.index[::step], equity.values[::step], bench_curve.values[::step])]
    if curve and curve[-1]["date"] != str(equity.index[-1].date()):
        curve.append({"date": str(equity.index[-1].date()), "strategy": round(float(equity.iloc[-1]), 2),
                      "benchmark": round(float(bench_curve.iloc[-1]), 2)})
    # Share of the position slots in use, session by session.
    held_days = sum(t["sessions"] for t in trades)
    in_market = held_days / (len(test_days) * sz.max_positions) if len(test_days) else 0.0

    return {
        "available": True,
        "rules": describe(spec),
        "symbols": list(frames),
        "missing_symbols": [s for s in resolve_symbols(spec.universe) if s not in frames],
        "capital": capital,
        "final_value": round(float(equity.iloc[-1]), 2),
        "total_return_pct": _pct(total_return(rets)),
        "annualized_return_pct": _pct(annualized_return(rets)),
        "max_drawdown_pct": _pct(max_drawdown(rets)),
        "sharpe_ratio": None if math.isnan(sharpe) else round(sharpe, 2),
        "benchmark_return_pct": _pct(total_return(bench_rets)),
        "benchmark_max_drawdown_pct": _pct(max_drawdown(bench_rets)),
        "trades": len(closed),
        "open_positions": len(trades) - len(closed),
        "win_rate_pct": round(len(wins) / len(closed) * 100, 1) if closed else None,
        "avg_trade_pct": round(float(np.mean([t["return_pct"] for t in closed])), 2) if closed else None,
        "avg_hold_sessions": round(float(np.mean([t["sessions"] for t in closed])), 1) if closed else None,
        "slot_usage_pct": round(min(1.0, in_market) * 100, 1),
        "fees_paid": round(sum(t["quantity"] * (t["entry_price"] + (t["exit_price"] or 0)) * FEE_PER_SIDE for t in trades), 2),
        "equity_curve": curve,
        "trade_list": sorted(trades, key=lambda t: t["entry_date"], reverse=True)[:200],
        "disclosures": {
            "window": {"start": str(test_days[0].date()), "end": str(test_days[-1].date()), "sessions": len(test_days)},
            "warmup_sessions": warm,
            "fee_pct_per_side": FEE_PER_SIDE * 100,
            "slippage_pct": SLIPPAGE * 100,
            "execution": "Signals are read on a session's close and filled at the next session's open.",
            "benchmark": "The same stocks held in equal weight for the whole window.",
            "data": "Yahoo Finance daily bars (NSE), not adjusted for every corporate action.",
            "survivorship": "The universe is today's NIFTY 100, so stocks that dropped out are missing; results are flattered.",
        },
        "disclaimer": DISCLAIMER,
    }


def latest_signals(spec: StrategySpec, frames: dict[str, pd.DataFrame]) -> dict[str, dict]:
    """Today's entry and exit signals per stock (for live paper runs)."""
    warm = warmup(spec)
    out = {}
    for s, f in frames.items():
        if len(f) <= warm:
            continue
        e, x = signals(spec, f)
        out[s] = {"date": f.index[-1], "entry": bool(e.iloc[-1]), "exit": bool(x.iloc[-1]),
                  "close": float(f["close"].iloc[-1])}
    return out
