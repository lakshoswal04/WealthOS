"use client";

import clsx from "clsx";
import { useState } from "react";
import { RangeBar } from "@/components/charts/swing";
import { Icon } from "@/components/trade/primitives";
import { useApi } from "@/lib/auth";
import { percent } from "@/lib/format";
import { signals, type PreviewPick, type SignalsPreview } from "@/lib/trade-api";

/* Shown only when the live endpoint cannot be reached, and labelled so. */
const SAMPLE: SignalsPreview = {
  as_of: "", horizon_sessions: 10, universe_size: 60, disclaimer: "",
  regime: { available: true, state: "normal", probabilities: { calm: 0.12, normal: 0.8, stress: 0.08 }, base_exposure: 0.8 },
  picks: [
    ["ICICIBANK", "ICICI Bank", "Financial Services", -0.051, 0.074],
    ["INFY", "Infosys", "Information Technology", -0.058, 0.069],
    ["COALINDIA", "Coal India", "Oil Gas & Fuels", -0.047, 0.068],
    ["DRREDDY", "Dr. Reddy's", "Healthcare", -0.05, 0.073],
    ["LT", "Larsen & Toubro", "Capital Goods", -0.055, 0.071],
  ].map(([symbol, name, sector, low, high], i) => ({
    symbol: symbol as string, name: name as string, sector: sector as string, rank: i + 1, of: 60, percentile: 100 - i,
    last_close: 0, range_10d: { low: low as number, mid: ((low as number) + (high as number)) / 2, high: high as number, coverage: 0.8 },
    drivers: [{ feature: "mom", label: "1-month return vs sector", percentile: 90, effect: "raises" }],
  })),
};

type Tab = "picks" | "regime" | "how";

/**
 * The landing page's live demo: today's real top five from the swing models,
 * the market regime and a plain account of how the list is made. Needs no
 * account; the data is the same ranking signed-in users see.
 */
export function LiveTerminal() {
  const live = useApi(() => signals.preview(), []);
  const data = live.data ?? (live.loading ? null : SAMPLE);
  const isSample = !live.data && !live.loading;
  const [tab, setTab] = useState<Tab>("picks");
  const [open, setOpen] = useState<string | null>(null);

  return (
    <div className="glass glow-border overflow-hidden rounded-[var(--radius-lg)] shadow-[var(--lift-3)]">
      <div className="flex items-center gap-2 border-b border-[var(--hairline)] px-4 py-3">
        <span className="flex gap-1.5" aria-hidden="true">
          <span className="h-2.5 w-2.5 rounded-full bg-[var(--surface-4)]" /><span className="h-2.5 w-2.5 rounded-full bg-[var(--surface-4)]" /><span className="h-2.5 w-2.5 rounded-full bg-[var(--surface-4)]" />
        </span>
        <span className="ml-2 text-small font-medium text-[var(--ink-secondary)]">wealthos · swing models</span>
        <span className="ml-auto flex items-center gap-1.5 text-caption text-[var(--ink-muted)]">
          <span className={clsx("h-1.5 w-1.5 rounded-full", isSample ? "bg-[var(--ink-faint)]" : "bg-[var(--up)] shadow-[0_0_8px_var(--up)]")} />
          {isSample ? "Illustrative" : data ? `Live · ${data.as_of}` : "Loading"}
        </span>
      </div>

      <div role="tablist" className="flex gap-1 border-b border-[var(--hairline)] px-3 pt-2">
        {([["picks", "Today's picks"], ["regime", "Regime"], ["how", "How it works"]] as [Tab, string][]).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className={clsx("-mb-px border-b-2 px-3 pb-2 pt-1 text-small font-medium transition-colors",
              tab === k ? "border-[var(--accent-bright)] text-[var(--ink-primary)]" : "border-transparent text-[var(--ink-muted)] hover:text-[var(--ink-secondary)]")}>
            {l}
          </button>
        ))}
      </div>

      <div className="min-h-[340px] p-3">
        {!data ? <div className="space-y-2 p-2">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="shimmer h-12 rounded-[10px]" />)}</div>
          : tab === "picks" ? (
            <ul className="space-y-1">
              {data.picks.map((p) => <PickRow key={p.symbol} p={p} open={open === p.symbol} onToggle={() => setOpen(open === p.symbol ? null : p.symbol)} />)}
            </ul>
          ) : tab === "regime" ? <RegimeView data={data} /> : <HowView data={data} />}
      </div>

      <div className="border-t border-[var(--hairline)] px-4 py-2.5 text-caption text-[var(--ink-faint)]">
        Top 5 of {data?.universe_size ?? 60} NIFTY 100 stocks · next {data?.horizon_sessions ?? 10} sessions · research signals, not investment advice
      </div>
    </div>
  );
}

function PickRow({ p, open, onToggle }: { p: PreviewPick; open: boolean; onToggle: () => void }) {
  return (
    <li className={clsx("rounded-[12px] transition-colors", open ? "bg-[var(--surface-2)]" : "hover:bg-[rgb(255_255_255/0.025)]")}>
      <button onClick={onToggle} aria-expanded={open} className="grid w-full grid-cols-[24px_1fr_auto_16px] items-center gap-3 px-3 py-2.5 text-left">
        <span className="tabular text-small text-[var(--ink-muted)]">{p.rank}</span>
        <span className="min-w-0">
          <span className="block font-semibold">{p.symbol}</span>
          <span className="block truncate text-caption text-[var(--ink-muted)]">{p.sector}</span>
        </span>
        <span className="hidden sm:block"><RangeBar low={p.range_10d?.low ?? null} mid={p.range_10d?.mid ?? null} high={p.range_10d?.high ?? null} /></span>
        <Icon name="chevron" size={14} className={clsx("text-[var(--ink-faint)] transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="fade px-3 pb-3 pl-[52px]">
          <div className="text-caption text-[var(--ink-muted)]">Why it ranks here</div>
          <ul className="mt-1.5 flex flex-wrap gap-1.5">
            {p.drivers.map((d) => (
              <li key={d.feature} className="flex items-center gap-1 rounded-full border border-[var(--hairline)] px-2 py-0.5 text-caption text-[var(--ink-secondary)]">
                <span className={d.effect === "raises" ? "text-[var(--up)]" : "text-[var(--down)]"}>{d.effect === "raises" ? "↑" : "↓"}</span>{d.label}
              </li>
            ))}
          </ul>
          {p.range_10d?.low != null && p.range_10d.high != null && (
            <p className="mt-2 text-caption text-[var(--ink-muted)]">
              8 times in 10, the next 10 sessions landed between {percent(p.range_10d.low, 1, true)} and {percent(p.range_10d.high, 1, true)}.
            </p>
          )}
        </div>
      )}
    </li>
  );
}

function RegimeView({ data }: { data: SignalsPreview }) {
  const r = data.regime;
  const probs = r.probabilities ?? { calm: 0, normal: 0, stress: 0 };
  return (
    <div className="p-3">
      <div className="text-caption text-[var(--ink-muted)]">The market right now</div>
      <div className="mt-1 text-[32px] font-semibold capitalize leading-none">{r.state ?? "—"}</div>
      <div className="mt-6 space-y-3">
        {([["calm", "var(--up)"], ["normal", "var(--accent)"], ["stress", "var(--down)"]] as const).map(([k, c]) => (
          <div key={k}>
            <div className="flex justify-between text-small"><span className="capitalize text-[var(--ink-secondary)]">{k}</span><span className="tabular">{percent(probs[k], 0)}</span></div>
            <div className="mt-1 h-1.5 rounded-full bg-[var(--surface-3)]"><div className="h-full rounded-full" style={{ width: `${probs[k] * 100}%`, background: c }} /></div>
          </div>
        ))}
      </div>
      <p className="mt-6 text-small leading-relaxed text-[var(--ink-secondary)]">
        A hidden-Markov model reads NIFTY&apos;s returns, volatility and India VIX. At this level the models put {percent(r.base_exposure ?? 0, 0)} of a book
        to work and keep the rest in cash; in stress they pull back.
      </p>
    </div>
  );
}

function HowView({ data }: { data: SignalsPreview }) {
  const steps = [
    ["Data", `Daily NSE prices for the ${data.universe_size} most-traded NIFTY 100 stocks, 24 years deep.`],
    ["Features", "Momentum, volatility, liquidity and sector-relative moves, computed only from the past."],
    ["Ranking", "A LightGBM ensemble scores every stock for the next two weeks; each year since 2013 was tested on a model that never saw it."],
    ["Range", "Quantile models give an 80% range for each pick, calibrated on out-of-sample years."],
  ];
  return (
    <ol className="space-y-4 p-3">
      {steps.map(([t, b], i) => (
        <li key={t} className="flex gap-3">
          <span className="icon-tile h-7 w-7 shrink-0 !rounded-[8px] text-caption font-semibold">{i + 1}</span>
          <span><span className="block text-body font-medium">{t}</span><span className="block text-small leading-relaxed text-[var(--ink-secondary)]">{b}</span></span>
        </li>
      ))}
    </ol>
  );
}
