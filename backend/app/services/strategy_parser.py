"""Plain English to a ``StrategySpec``.

With a language model configured, the model fills one tool,
``submit_strategy``, whose input is the rule format; every submission is
validated and the errors handed back so it can correct itself. Without a
model (or if it fails) a small pattern-based reader handles the common
phrasings, and says when it had to guess.

Either way the result is only a draft: the user sees the rules in plain
English and edits them before anything is tested or run.
"""

from __future__ import annotations

import logging
import re
from typing import Any

from pydantic import ValidationError

from app.services import live_market_service as live
from app.services import llm
from app.services.strategy_engine import OPERANDS, StrategySpec

log = logging.getLogger("wealthos.strategy")


class ParseError(ValueError):
    """The description could not be turned into rules; the message says what was missing."""


# --------------------------------------------------------------------------- the model path

_OPERAND = {
    "type": "object",
    "properties": {
        "name": {"type": "string", "enum": list(OPERANDS),
                 "description": "A price field, an indicator, or 'number' for a constant."},
        "period": {"type": "integer", "description": "Look-back in sessions for sma, ema, rsi, highest_high, lowest_low, return_pct, volume_sma, atr, bb_upper, bb_lower."},
        "value": {"type": "number", "description": "Only for name='number'. return_pct is in percent (5 means 5%)."},
    },
    "required": ["name"],
}
_CONDITION = {
    "type": "object",
    "properties": {
        "left": _OPERAND,
        "op": {"type": "string", "enum": [">", "<", ">=", "<=", "crosses_above", "crosses_below"]},
        "right": _OPERAND,
    },
    "required": ["left", "op", "right"],
}
TOOL = {
    "name": "submit_strategy",
    "description": "Submit the trading strategy as structured rules. Call it once; if it returns errors, fix them and call it again.",
    "input_schema": {
        "type": "object",
        "properties": {
            "name": {"type": "string", "description": "A short name, at most 6 words."},
            "universe": {
                "type": "object",
                "properties": {
                    "kind": {"type": "string", "enum": ["symbols", "nifty100", "sector"]},
                    "symbols": {"type": "array", "items": {"type": "string"}, "description": "NSE symbols such as RELIANCE, INFY."},
                    "sector": {"type": "string", "description": "A NIFTY 100 sector name when kind='sector'."},
                },
                "required": ["kind"],
            },
            "entry": {"type": "array", "items": _CONDITION, "description": "All must be true to buy."},
            "exit": {
                "type": "object",
                "properties": {
                    "any": {"type": "array", "items": _CONDITION, "description": "Sell when any is true."},
                    "stop_loss_pct": {"type": "number"},
                    "take_profit_pct": {"type": "number"},
                    "max_hold_days": {"type": "integer"},
                },
            },
            "sizing": {
                "type": "object",
                "properties": {"per_trade_pct": {"type": "number"}, "max_positions": {"type": "integer"}},
            },
        },
        "required": ["name", "universe", "entry", "exit"],
    },
}


def _system() -> str:
    sectors = sorted(set(live.universe()["sector"])) if not live.universe().empty else []
    return (
        "You turn a retail trader's description of a long-only, daily-bar strategy on Indian NSE stocks "
        "into structured rules by calling submit_strategy. Rules:\n"
        "- Only the NIFTY 100 universe is available. Use kind='symbols' for named stocks (NSE symbols, "
        "upper case), kind='sector' for a sector, kind='nifty100' for 'all stocks' or when no stocks are named.\n"
        f"- Sectors: {', '.join(sectors)}.\n"
        "- 'Above the 200-day average' is close > sma(200). 'Breaks out to a 20-day high' is close > highest_high(20) "
        "(highest_high excludes today). '52-week high' is period 252. 'Golden cross' is sma(50) crosses_above sma(200). "
        "'MACD crosses its signal' is macd crosses_above macd_signal. 'Volume above average' is volume > volume_sma(20).\n"
        "- Percent stops and targets go in exit.stop_loss_pct / take_profit_pct; 'after N days' is max_hold_days.\n"
        "- Sizing: per_trade_pct of the account per trade (default 10) and max_positions (default 5).\n"
        "- If the description gives no exit, add a sensible one (a stop of 8% and a 20-session time limit) "
        "rather than leaving it empty.\n"
        "- Do not invent conditions the user did not ask for. Never write prose; only call the tool."
    )


def _same(c: Any) -> bool:
    return isinstance(c, dict) and c.get("left") == c.get("right")


def normalise(args: dict) -> dict:
    """Repair the slips models make with nested schemas, before validation.

    Seen in practice: stop/target/time limit at the top level instead of in
    ``exit``; ``exit`` sent as a list of conditions; ``sizing: null``; and a
    condition comparing a value with itself.
    """
    a = {k: v for k, v in (args or {}).items() if v is not None}
    exit_ = a.get("exit")
    if isinstance(exit_, list):
        exit_ = {"any": exit_}
    exit_ = dict(exit_ or {})
    for key in ("stop_loss_pct", "take_profit_pct", "max_hold_days"):
        if key in a and key not in exit_:
            exit_[key] = a.pop(key)
        a.pop(key, None)
    exit_["any"] = [c for c in exit_.get("any") or [] if not _same(c)]
    exit_ = {k: v for k, v in exit_.items() if v is not None}
    a["exit"] = exit_
    a["entry"] = [c for c in a.get("entry") or [] if not _same(c)]
    if not isinstance(a.get("sizing"), dict):
        a.pop("sizing", None)
    u = a.get("universe")
    if isinstance(u, dict):
        a["universe"] = {k: v for k, v in u.items() if v is not None}
    return a


def _with_model(text: str) -> StrategySpec | None:
    captured: dict[str, Any] = {}

    def dispatch(name: str, args: dict) -> dict:
        if name != "submit_strategy":
            return {"ok": False, "error": "Unknown tool."}
        try:
            captured["spec"] = StrategySpec.model_validate(normalise(args))
        except ValidationError as exc:
            return {"ok": False, "errors": [f"{'.'.join(map(str, e['loc']))}: {e['msg']}" for e in exc.errors()][:8]}
        return {"ok": True}

    try:
        llm.run(_system(), [], text, [TOOL], dispatch, max_rounds=3, max_tokens=2048)
    except llm.ProviderUnavailable as exc:
        log.info("strategy parse: model unavailable (%s)", exc)
    except Exception as exc:  # noqa: BLE001 - fall back to the pattern reader
        log.warning("strategy parse: model failed: %s", exc)
    return captured.get("spec")


# --------------------------------------------------------------------------- the pattern path

_NUM = r"(\d+(?:\.\d+)?)"


def _op(word: str) -> str:
    return ">" if word in ("above", "over", "greater than", "more than", ">", "exceeds") else "<"


def _conditions(part: str) -> list[dict]:
    p = part.lower()
    out: list[dict] = []
    for m in re.finditer(r"rsi(?:\s*\(?\s*(\d+)\s*\)?)?\s*(?:is\s+|goes\s+|falls\s+|rises\s+|drops\s+)?(below|under|less than|<|above|over|greater than|more than|>)\s*" + _NUM, p):
        out.append({"left": {"name": "rsi", "period": int(m.group(1) or 14)}, "op": _op(m.group(2)),
                    "right": {"name": "number", "value": float(m.group(3))}})
    if re.search(r"golden cross", p):
        out.append({"left": {"name": "sma", "period": 50}, "op": "crosses_above", "right": {"name": "sma", "period": 200}})
    if re.search(r"death cross", p):
        out.append({"left": {"name": "sma", "period": 50}, "op": "crosses_below", "right": {"name": "sma", "period": 200}})
    for m in re.finditer(r"(\d+)\s*(?:-|\s)?(?:day|d)?\s*(ema|sma|dma|ma|moving average|average)?\s*crosses\s+(above|below)\s+(?:the\s+)?(\d+)", p):
        kind = "ema" if m.group(2) == "ema" else "sma"
        out.append({"left": {"name": kind, "period": int(m.group(1))}, "op": f"crosses_{m.group(3)}",
                    "right": {"name": kind, "period": int(m.group(4))}})
    for m in re.finditer(r"(?:price|close|it|stock)?\s*(?:is\s+|trades\s+|closes\s+)?(above|over|below|under)\s+(?:the\s+|its\s+)?(\d+)\s*(?:-|\s)?(?:day|d)?\s*(ema|sma|dma|moving average|average|ma)\b", p):
        kind = "ema" if m.group(3) == "ema" else "sma"
        out.append({"left": {"name": "close"}, "op": _op(m.group(1)), "right": {"name": kind, "period": int(m.group(2))}})
    m = re.search(r"(?:new\s+)?(\d+)\s*(?:-|\s)?(day|week)\s+high", p)
    if m and re.search(r"break|new|hits?|makes?|above|high", p):
        n = int(m.group(1)) * (5 if m.group(2) == "week" else 1)
        out.append({"left": {"name": "close"}, "op": ">", "right": {"name": "highest_high", "period": min(n, 252)}})
    m = re.search(r"(\d+)\s*(?:-|\s)?(day|week)\s+low", p)
    if m:
        n = int(m.group(1)) * (5 if m.group(2) == "week" else 1)
        out.append({"left": {"name": "close"}, "op": "<", "right": {"name": "lowest_low", "period": min(n, 252)}})
    if re.search(r"macd\s+crosses\s+(?:above\s+)?(?:its\s+|the\s+)?signal", p):
        out.append({"left": {"name": "macd"}, "op": "crosses_above", "right": {"name": "macd_signal"}})
    if re.search(r"macd\s+crosses\s+below", p):
        out.append({"left": {"name": "macd"}, "op": "crosses_below", "right": {"name": "macd_signal"}})
    if re.search(r"volume\s+(?:is\s+)?(?:above|over|higher than)\s+(?:its\s+|the\s+)?(?:\d+\s*-?\s*day\s+)?average", p):
        out.append({"left": {"name": "volume"}, "op": ">", "right": {"name": "volume_sma", "period": 20}})
    m = re.search(r"(?:up|gained|rose|return(?:ed)?)\s+(?:more than\s+|over\s+)?" + _NUM + r"\s*%\s+(?:in|over)\s+(?:the\s+(?:last|past)\s+)?(\d+)\s+(?:days|sessions)", p)
    if m:
        out.append({"left": {"name": "return_pct", "period": int(m.group(2))}, "op": ">", "right": {"name": "number", "value": float(m.group(1))}})
    if re.search(r"(?:below|under|touches|hits)\s+(?:the\s+)?lower\s+bollinger", p):
        out.append({"left": {"name": "close"}, "op": "<", "right": {"name": "bb_lower"}})
    if re.search(r"(?:above|over|touches|hits)\s+(?:the\s+)?upper\s+bollinger", p):
        out.append({"left": {"name": "close"}, "op": ">", "right": {"name": "bb_upper"}})
    seen, uniq = set(), []
    for c in out:
        key = repr(c)
        if key not in seen:
            seen.add(key)
            uniq.append(c)
    return uniq


def _universe(text: str) -> dict:
    uni = live.universe()
    known = set(uni["symbol"]) if not uni.empty else set()
    named = [w for w in re.findall(r"[A-Za-z][A-Za-z0-9&\-]{1,15}", text) if w.upper() in known and (w.isupper() or len(w) >= 3)]
    syms = list(dict.fromkeys(w.upper() for w in named))
    if syms:
        return {"kind": "symbols", "symbols": syms[:20]}
    low = text.lower()
    if not uni.empty:
        for sector in sorted(set(uni["sector"]), key=len, reverse=True):
            first = sector.lower().split()[0]
            if sector.lower() in low or (len(first) > 3 and re.search(rf"\b{re.escape(first)}", low)):
                return {"kind": "sector", "sector": sector}
        if re.search(r"\b(it|tech|software)\b", low):
            return {"kind": "sector", "sector": "Information Technology"}
        if re.search(r"\b(bank|banks|banking|financial)\b", low):
            return {"kind": "sector", "sector": "Financial Services"}
    return {"kind": "nifty100"}


def _with_patterns(text: str) -> tuple[StrategySpec, list[str]]:
    notes: list[str] = []
    low = text.lower()
    split = re.split(r"\b(?:sell|exit|close (?:the )?position|get out|take profit)\b", low, maxsplit=1)
    entry_part, exit_part = split[0], (split[1] if len(split) > 1 else "")
    entry = _conditions(entry_part)
    if not entry:
        raise ParseError("I could not find a buy condition. Try something like “buy when RSI(14) is below 30 "
                         "and the price is above the 200-day average”.")
    exit_conditions = _conditions(exit_part) if exit_part else []
    stop = re.search(r"stop(?:\s*-?\s*loss)?\s*(?:of|at|:)?\s*(?:-)?" + _NUM + r"\s*%", low) or \
        re.search(_NUM + r"\s*%\s*stop", low)
    target = re.search(r"(?:target|take profit|profit target|book profit)\s*(?:of|at|:)?\s*\+?" + _NUM + r"\s*%", low) or \
        re.search(r"(?:sell|exit)\s+(?:at|when it(?:'s| is)? up)\s*\+?" + _NUM + r"\s*%", low) or \
        re.search(r"\+" + _NUM + r"\s*%", low)
    hold = re.search(r"(?:after|within|for|hold(?:ing)?(?:\s+for)?(?:\s+up\s+to)?|max(?:imum)?\s+of)\s+(\d+)\s+(?:trading\s+)?(?:days|sessions)", low)
    per_trade = re.search(_NUM + r"\s*%\s*(?:of\s+(?:the\s+)?(?:capital|account|money|portfolio)\s*)?(?:per|each|a)\s+(?:trade|position|stock)", low)
    max_pos = re.search(r"(?:at most|up to|max(?:imum)?(?: of)?)\s+(\d+)\s+(?:positions|stocks|trades|holdings)", low)
    exit_: dict[str, Any] = {"any": exit_conditions}
    if stop:
        exit_["stop_loss_pct"] = float(stop.group(1))
    if target:
        exit_["take_profit_pct"] = float(target.group(1))
    if hold:
        exit_["max_hold_days"] = int(hold.group(1))
    if not (exit_conditions or stop or target or hold):
        exit_.update(stop_loss_pct=8.0, max_hold_days=20)
        notes.append("No exit was given, so an 8% stop and a 20-session time limit were added. Change them below.")
    sizing: dict[str, Any] = {}
    if per_trade:
        sizing["per_trade_pct"] = float(per_trade.group(1))
    if max_pos:
        sizing["max_positions"] = int(max_pos.group(1))
    universe = _universe(text)
    if universe["kind"] == "nifty100" and not re.search(r"nifty|all|any|every|stocks", low):
        notes.append("No stocks were named, so it scans every NIFTY 100 stock.")
    name = text.strip().split("\n")[0][:60].rstrip(" .,")
    try:
        spec = StrategySpec.model_validate({"name": name or "My strategy", "universe": universe,
                                            "entry": entry, "exit": exit_, "sizing": sizing})
    except ValidationError as exc:
        raise ParseError("; ".join(e["msg"] for e in exc.errors()[:3])) from None
    return spec, notes


# --------------------------------------------------------------------------- entry point

def parse(text: str) -> dict:
    text = (text or "").strip()
    if len(text) < 8:
        raise ParseError("Describe the strategy in a sentence or two: what to buy, when, and when to sell.")
    if len(text) > 2000:
        raise ParseError("Keep the description under 2,000 characters.")
    spec = _with_model(text) if llm.active() else None
    if spec is not None:
        notes = []
        if not re.search(r"\b(sell|exit|stop|target|take profit|book profit|after \d+|for \d+ (?:days|sessions))", text.lower()):
            notes.append("You did not say when to sell, so the AI chose the exits below. Check them before testing.")
        return {"spec": spec.model_dump(), "source": "ai", "notes": notes}
    spec, notes = _with_patterns(text)
    return {"spec": spec.model_dump(), "source": "rules", "notes": notes}
