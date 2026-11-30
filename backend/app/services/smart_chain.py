"""Smart chain: the analysis layered on a live (or captured) option chain.

Every figure is arithmetic on the chain Upstox returned -- premiums, OI, the
day's OI change, volume, IV and Greeks -- plus India VIX. Nothing is
modelled beyond the documented assumptions below, and nothing here is advice.

Per strike
    strike_pcr    put OI / call OI.
    net_oi_flow   put OI change - call OI change. Positive: more put writing
                  than call writing at that strike (writers expect support).
    gex           (gamma_call * OI_call - gamma_put * OI_put) * spot^2 * 1%:
                  rupees of delta dealers must trade per 1% move, ESTIMATED
                  on the usual assumption that dealers are long the calls and
                  short the puts the public trades. OI is in units (shares),
                  as Upstox reports it.
Per leg
    buildup       from the signs of the premium change and the OI change:
                  price up + OI up = long build-up; price down + OI up =
                  short build-up; price up + OI down = short covering;
                  price down + OI down = long unwinding.
    vol_oi        volume / OI.
Signals (badges and filters)
    top_oi        one of the five strikes with the most combined OI.
    buildup       one of the three biggest OI additions on either side.
    unwinding     one of the three biggest OI drops on either side.
    max_pain      the max-pain strike.
    vol_spike     a leg trading at least twice the chain's median volume/OI.
"""

from __future__ import annotations

import math
import statistics
from datetime import date

SIGNALS = {
    "top_oi": {"key": "T", "label": "Top OI strike", "help": "One of the five strikes with the most open interest, calls and puts together."},
    "buildup": {"key": "B", "label": "OI build-up", "help": "One of the three biggest additions of open interest today: fresh positions are being written here."},
    "unwinding": {"key": "U", "label": "OI unwinding", "help": "One of the three biggest drops in open interest today: positions are being closed here."},
    "max_pain": {"key": "M", "label": "Max pain", "help": "The strike where option buyers as a whole would lose the most at expiry."},
    "vol_spike": {"key": "V", "label": "Volume spike", "help": "Trading volume at least twice the chain's usual volume-to-OI: unusual activity."},
}
GEX_NOTE = "Estimated: assumes dealers are long the calls and short the puts the public trades."


def _buildup(change: float, oi_change: float) -> str | None:
    if not oi_change or not change:
        return None
    if oi_change > 0:
        return "long build-up" if change > 0 else "short build-up"
    return "short covering" if change > 0 else "long unwinding"


def _top(rows: list[dict], score, n: int) -> set:
    ranked = sorted(((score(r), r["strike"]) for r in rows), reverse=True)
    return {k for s, k in ranked[:n] if s > 0}


def _gamma_flip(rows: list[dict]) -> float | None:
    """The strike where cumulative net GEX (from the lowest strike up) crosses zero, interpolated."""
    total, prev = 0.0, None
    for r in rows:
        before = total
        total += r["gex"]
        if prev is not None and before != 0 and (before < 0) != (total < 0):
            span = r["strike"] - prev
            frac = abs(before) / (abs(before) + abs(total)) if (abs(before) + abs(total)) else 0.5
            return round(prev + span * frac, 2)
        prev = r["strike"]
    return None


def regime(chain: dict, vix: dict | None) -> list[dict]:
    """Three plain-English chips: volatility, dealer gamma, and how far spot sits from max pain."""
    chips = []
    if vix and vix.get("change_pct") is not None:
        ch = vix["change_pct"]
        state = "expanding" if ch >= 3 else "easing" if ch <= -3 else "steady"
        meaning = {"expanding": "India VIX is up sharply today: option premiums are getting more expensive.",
                   "easing": "India VIX is down sharply today: option premiums are getting cheaper.",
                   "steady": "India VIX is roughly unchanged today."}[state]
        chips.append({"key": "vol", "label": f"Volatility {state}", "tone": {"expanding": "warn", "easing": "good", "steady": "neutral"}[state],
                      "meaning": meaning})
    net = chain.get("net_gex") or 0
    if net:
        short = net < 0
        chips.append({"key": "gamma", "label": "Short gamma" if short else "Long gamma", "tone": "warn" if short else "good",
                      "meaning": ("Dealers are estimated short gamma: their hedging adds to moves, so swings can be larger."
                                  if short else "Dealers are estimated long gamma: their hedging dampens moves, so ranges tend to hold.")})
    spot, mp = chain.get("spot") or 0, chain.get("max_pain")
    if spot and mp:
        gap = abs(spot - mp) / spot
        near = gap < 0.01
        chips.append({"key": "pin", "label": "Near max pain" if near else "Far from max pain", "tone": "neutral",
                      "meaning": f"Spot is {gap * 100:.1f}% from the max-pain strike {mp:g}"
                                 + (", where expiries often settle." if near else ".")})
    return chips


def enrich(chain: dict, vix: dict | None = None) -> dict:
    """Add the smart-chain fields to an options_service.chain() result, in place, and return it."""
    rows = chain.get("rows") or []
    spot = float(chain.get("spot") or 0)
    for r in rows:
        ce, pe = r["ce"], r["pe"]
        r["strike_pcr"] = round(pe["oi"] / ce["oi"], 2) if ce["oi"] else None
        r["net_oi_flow"] = pe["oi_change"] - ce["oi_change"]
        r["gex"] = round((ce["gamma"] * ce["oi"] - pe["gamma"] * pe["oi"]) * spot * spot * 0.01, 2)
        for leg in (ce, pe):
            leg["buildup"] = _buildup(leg["change"], leg["oi_change"])
            leg["vol_oi"] = round(leg["volume"] / leg["oi"], 3) if leg["oi"] else None
            prev = leg["oi"] - leg["oi_change"]
            leg["oi_change_pct"] = round(leg["oi_change"] / prev * 100, 2) if prev > 0 else None

    top_oi = _top(rows, lambda r: r["ce"]["oi"] + r["pe"]["oi"], 5)
    adds = _top(rows, lambda r: max(r["ce"]["oi_change"], 0), 3) | _top(rows, lambda r: max(r["pe"]["oi_change"], 0), 3)
    drops = _top(rows, lambda r: max(-r["ce"]["oi_change"], 0), 3) | _top(rows, lambda r: max(-r["pe"]["oi_change"], 0), 3)
    ratios = [leg["vol_oi"] for r in rows for leg in (r["ce"], r["pe"]) if leg["vol_oi"]]
    median = statistics.median(ratios) if ratios else None
    min_volume = max(1, statistics.median([leg["volume"] for r in rows for leg in (r["ce"], r["pe"])] or [0]))
    counts = {k: 0 for k in SIGNALS}
    for r in rows:
        sig = []
        if r["strike"] in top_oi:
            sig.append("top_oi")
        if r["strike"] in adds:
            sig.append("buildup")
        if r["strike"] in drops:
            sig.append("unwinding")
        if chain.get("max_pain") is not None and r["strike"] == chain["max_pain"]:
            sig.append("max_pain")
        if median and any((leg["vol_oi"] or 0) >= 2 * median and leg["volume"] >= min_volume for leg in (r["ce"], r["pe"])):
            sig.append("vol_spike")
        r["signals"] = sig
        for s in sig:
            counts[s] += 1

    net = round(sum(r["gex"] for r in rows), 2)
    chain["net_gex"] = net
    chain["gamma_flip"] = _gamma_flip(rows)
    chain["gex_note"] = GEX_NOTE
    chain["signal_counts"] = counts
    chain["signal_defs"] = SIGNALS
    chain["total_net_oi_flow"] = sum(r["net_oi_flow"] for r in rows)

    atm = next((r for r in rows if r["strike"] == chain.get("atm_strike")), None)
    straddle = round(atm["ce"]["ltp"] + atm["pe"]["ltp"], 2) if atm else None
    sigma = None
    if chain.get("atm_iv") and spot and chain.get("expiry"):
        try:
            days = max((date.fromisoformat(chain["expiry"]) - date.today()).days, 1)
            sigma = round(spot * chain["atm_iv"] / 100 * math.sqrt(days / 365), 2)
        except ValueError:
            sigma = None
    chain["expected_move"] = {"straddle": straddle, "one_sigma": sigma,
                              "low": round(spot - straddle, 2) if straddle else None,
                              "high": round(spot + straddle, 2) if straddle else None}
    chain["vix"] = vix
    chain["regime"] = regime(chain, vix)
    return chain
