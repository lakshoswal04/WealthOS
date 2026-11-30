"use client";

import { useEffect, useMemo, useState } from "react";
import { PayoffChart, PayoffSummary } from "@/components/trade/payoff";
import { Icon, Loading } from "@/components/trade/primitives";
import { num } from "@/lib/tfmt";
import { paper, research, type OptionChain, type Payoff } from "@/lib/trade-api";

type View = "neutral" | "bullish" | "bearish" | "volatile";
interface Fit { view: View; title: string; reasons: string[] }

/** Which of the wizard's four templates today's chain points to, and why, in plain words. */
export function readConditions(chain: OptionChain): Fit[] {
  const fits: Fit[] = [];
  const gammaLong = (chain.net_gex ?? 0) > 0;
  const inRange = chain.support != null && chain.resistance != null && chain.support < chain.spot && chain.spot < chain.resistance;
  const flow = chain.total_net_oi_flow ?? 0;
  const pcr = chain.pcr ?? 1;
  const vixUp = (chain.vix?.change_pct ?? 0) >= 3;

  if (gammaLong && inRange) {
    fits.push({ view: "neutral", title: "Range-bound", reasons: [
      `Spot ${num(chain.spot, 0)} sits between the put OI wall at ${num(chain.support, 0)} and the call OI wall at ${num(chain.resistance, 0)}.`,
      "Dealers are estimated long gamma, which tends to damp moves.",
    ] });
  }
  if (flow > 0 && pcr >= 1.1) {
    fits.push({ view: "bullish", title: "Leaning up", reasons: [
      `More put writing than call writing today (net OI flow ${flow > 0 ? "+" : ""}${Math.round(flow).toLocaleString("en-IN")}).`,
      `PCR is ${pcr.toFixed(2)}: more puts open than calls.`,
    ] });
  }
  if (flow < 0 && pcr <= 0.9) {
    fits.push({ view: "bearish", title: "Leaning down", reasons: [
      `More call writing than put writing today (net OI flow ${Math.round(flow).toLocaleString("en-IN")}).`,
      `PCR is ${pcr.toFixed(2)}: more calls open than puts.`,
    ] });
  }
  if (vixUp || !gammaLong) {
    fits.push({ view: "volatile", title: "Bigger move possible", reasons: [
      ...(vixUp ? [`India VIX is up ${chain.vix!.change_pct.toFixed(1)}% today.`] : []),
      ...(!gammaLong ? ["Dealers are estimated short gamma, which tends to add to moves."] : []),
    ] });
  }
  if (!fits.length) {
    fits.push({ view: "neutral", title: "No strong signal", reasons: ["The chain shows no clear lean today, so the range template is shown for reference."] });
  }
  return fits;
}

export function Setups({ chain }: { chain: OptionChain }) {
  const fits = useMemo(() => readConditions(chain), [chain]);
  return (
    <div className="space-y-5">
      <p className="flex items-start gap-2 text-small text-[var(--ink-muted)]">
        <Icon name="lock" size={15} className="mt-0.5 shrink-0" />
        Templates that fit today’s chain, sized from the move it implies. They are not advice: read the risk on each before paper trading it.
      </p>
      {fits.map((f) => <SetupCard key={f.view} chain={chain} fit={f} />)}
    </div>
  );
}

function SetupCard({ chain, fit }: { chain: OptionChain; fit: Fit }) {
  const [payoff, setPayoff] = useState<Payoff | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [placing, setPlacing] = useState(false);
  const [placed, setPlaced] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setPayoff(null); setError(null);
    research.wizard(chain.underlying, fit.view, chain.expiry, chain.source === "snapshot")
      .then((p) => { if (live) setPayoff(p); })
      .catch((e: Error) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [chain.underlying, chain.expiry, chain.source, fit.view]);

  async function tradeAll() {
    if (!payoff) return;
    if (!window.confirm(`Place ${payoff.legs.length} paper orders for this ${payoff.strategy ?? "strategy"}? No real money is involved.`)) return;
    setPlacing(true); setPlaced(null);
    let ok = 0;
    for (const leg of payoff.legs) {
      try {
        await paper.place({ instrument: "option", symbol: payoff.underlying, side: leg.action, lots: leg.lots || 1,
          option_type: leg.option_type, strike: leg.strike, expiry: payoff.expiry, order_type: "market", tag: `setup:${fit.view}` });
        ok += 1;
      } catch (e) { setPlaced(`Stopped after ${ok} leg(s): ${(e as Error).message}`); setPlacing(false); return; }
    }
    setPlaced(`Placed ${ok} paper orders. See them in Paper portfolio → Orders.`);
    setPlacing(false);
  }

  return (
    <section className="rounded-[var(--radius-lg)] border border-[var(--hairline)] bg-[var(--surface-1)] p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-caption font-semibold uppercase tracking-[0.12em] text-[var(--accent-bright)]">{fit.title}</div>
          <h3 className="mt-1 text-h3 font-semibold">{payoff?.strategy ?? "…"}</h3>
          <ul className="mt-2 space-y-1 text-small text-[var(--ink-secondary)]">
            {fit.reasons.map((r) => <li key={r} className="flex gap-2"><span className="text-[var(--accent-bright)]">•</span>{r}</li>)}
          </ul>
        </div>
        {payoff && (
          <div className="flex gap-2">
            <button onClick={tradeAll} disabled={placing || chain.source !== "live"} title={chain.source !== "live" ? "Needs a live Upstox session" : undefined}
              className="btn-glow px-4 py-2 text-small disabled:opacity-50">{placing ? "Placing…" : "Paper trade all legs"}</button>
          </div>
        )}
      </div>
      {error ? <p className="mt-4 text-small text-[var(--down)]">{error}</p> : !payoff ? <Loading label="Building the template" /> : (
        <div className="mt-4 grid gap-5 lg:grid-cols-[1fr_1.3fr] [&>*]:min-w-0">
          <div>
            <table className="w-full text-small">
              <thead className="text-caption text-[var(--ink-muted)]"><tr><th className="pb-1 text-left font-medium">Leg</th><th className="pb-1 text-right font-medium">Strike</th><th className="pb-1 text-right font-medium">Lots</th><th className="pb-1 text-right font-medium">Premium</th></tr></thead>
              <tbody className="divide-y divide-[var(--hairline)]">
                {payoff.legs.map((l, i) => (
                  <tr key={i}>
                    <td className={l.action === "buy" ? "py-1.5 text-[var(--up)]" : "py-1.5 text-[var(--down)]"}>{l.action === "buy" ? "Buy" : "Sell"} {l.option_type}</td>
                    <td className="tabular text-right">{num(l.strike, 0)}</td>
                    <td className="tabular text-right">{l.lots}</td>
                    <td className="tabular text-right">{l.premium != null ? `₹${num(l.premium)}` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mt-4"><PayoffSummary payoff={payoff} /></div>
            {placed && <p className="mt-3 text-small text-[var(--ink-secondary)]">{placed}</p>}
          </div>
          <div><PayoffChart payoff={payoff} /></div>
        </div>
      )}
    </section>
  );
}
