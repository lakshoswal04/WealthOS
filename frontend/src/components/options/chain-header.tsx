"use client";

import clsx from "clsx";
import Link from "next/link";
import { Icon } from "@/components/trade/primitives";
import { num, oiShort, shortExpiry } from "@/lib/tfmt";
import type { ChainSignal, OptionChain } from "@/lib/trade-api";
import { SignalBadge } from "./smart-table";
import { SIGNAL_ORDER } from "./views";

const TONE = {
  good: "border-[rgb(52_211_153/0.4)] bg-[rgb(52_211_153/0.08)] text-[var(--accent-bright)]",
  warn: "border-[rgb(245_158_11/0.45)] bg-[rgb(245_158_11/0.08)] text-[var(--warning-ink)]",
  neutral: "border-[var(--hairline-strong)] bg-[rgb(255_255_255/0.03)] text-[var(--ink-secondary)]",
};

/** Spot, VIX, the source (live or captured), expiries, regime chips and the headline numbers. */
export function ChainHeader({ chain, expiry, onExpiry }: { chain: OptionChain; expiry: string; onExpiry: (e: string) => void }) {
  const em = chain.expected_move;
  const stats: [string, string, string][] = [
    ["PCR (OI)", chain.pcr?.toFixed(2) ?? "—", "Total put OI ÷ total call OI across the strikes shown."],
    ["Net GEX", chain.net_gex != null ? `${chain.net_gex < 0 ? "−" : ""}₹${oiShort(Math.abs(chain.net_gex))}` : "—", chain.gex_note ?? ""],
    ["Gamma flip", chain.gamma_flip != null ? num(chain.gamma_flip, 0) : "—", "Where estimated dealer gamma changes sign: above it moves tend to be damped, below it amplified."],
    ["Call OI wall", chain.resistance != null ? num(chain.resistance, 0) : "—", "The strike with the most call open interest, often read as resistance."],
    ["Put OI wall", chain.support != null ? num(chain.support, 0) : "—", "The strike with the most put open interest, often read as support."],
    ["Max pain", num(chain.max_pain, 0), "The strike where option buyers as a whole would lose the most at expiry."],
    ["Expected move", em?.straddle ? `±${num(em.straddle, 0)}` : "—", em?.low && em?.high ? `The ATM straddle prices a move to ${num(em.low, 0)}–${num(em.high, 0)} by expiry.` : ""],
    ["ATM IV", chain.atm_iv != null ? `${chain.atm_iv.toFixed(2)}%` : "—", "Implied volatility at the money."],
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <div className="flex items-baseline gap-3">
          <span className="text-h3 font-semibold">{chain.underlying}</span>
          <span className="tabular text-h2 font-semibold">{num(chain.spot)}</span>
          {chain.spot_change_pct != null && (
            <span className={clsx("tabular text-body-lg", chain.spot_change_pct >= 0 ? "text-[var(--up)]" : "text-[var(--down)]")}>
              {chain.spot_change_pct >= 0 ? "+" : ""}{chain.spot_change_pct.toFixed(2)}%
            </span>
          )}
        </div>
        {chain.vix && (
          <span className="text-small text-[var(--ink-secondary)]">India VIX <span className="tabular font-medium text-[var(--ink-primary)]">{chain.vix.level.toFixed(2)}</span>
            <span className={clsx("tabular ml-1", chain.vix.change_pct >= 0 ? "text-[var(--down)]" : "text-[var(--up)]")}>{chain.vix.change_pct >= 0 ? "+" : ""}{chain.vix.change_pct.toFixed(2)}%</span></span>
        )}
        {chain.source === "live" ? (
          <span className="flex items-center gap-1.5 rounded-full border border-[rgb(52_211_153/0.4)] px-2.5 py-1 text-caption text-[var(--accent-bright)]">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--up)] shadow-[0_0_8px_var(--up)]" /> Live · Upstox
          </span>
        ) : (
          <span className="flex flex-wrap items-center gap-2 rounded-full border border-[rgb(245_158_11/0.45)] bg-[rgb(245_158_11/0.08)] px-3 py-1 text-caption text-[var(--warning-ink)]">
            <Icon name="clock" size={13} />
            Captured {chain.captured_at ? new Date(chain.captured_at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : ""} · not live
            <Link href="/settings/brokers" className="font-semibold underline underline-offset-2">Connect Upstox</Link>
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {chain.expiries.map((e) => (
          <button key={e} onClick={() => onExpiry(e)}
            className={clsx("rounded-full border px-3.5 py-1.5 text-small transition-colors", e === expiry
              ? "border-[rgb(52_211_153/0.5)] bg-[var(--accent-wash)] font-medium text-[var(--accent-bright)]"
              : "border-[var(--hairline-strong)] text-[var(--ink-muted)] hover:text-[var(--ink-secondary)]")}>
            {shortExpiry(e)}
          </button>
        ))}
        {(chain.regime?.length ?? 0) > 0 && <span className="mx-2 h-5 w-px bg-[var(--hairline-strong)]" />}
        {chain.regime?.map((r) => (
          <span key={r.key} title={r.meaning} className={clsx("cursor-help rounded-full border px-3 py-1 text-small font-medium", TONE[r.tone])}>{r.label}</span>
        ))}
      </div>

      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-[var(--radius)] border border-[var(--hairline)] bg-[var(--hairline)] sm:grid-cols-4 xl:grid-cols-8">
        {stats.map(([label, value, help]) => (
          <div key={label} title={help} className="cursor-help bg-[var(--surface-1)] px-4 py-3">
            <dt className="text-caption uppercase tracking-[0.08em] text-[var(--ink-muted)]">{label}</dt>
            <dd className="tabular mt-1 text-body-lg font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** Signal chips with counts, and whether a row needs any or all of the chosen signals. */
export function SignalFilter({ chain, selected, mode, onToggle, onMode }: {
  chain: OptionChain; selected: ChainSignal[]; mode: "any" | "all";
  onToggle: (s: ChainSignal) => void; onMode: (m: "any" | "all") => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex rounded-full border border-[var(--hairline-strong)] p-0.5 text-caption font-semibold" role="group" aria-label="Match">
        {(["any", "all"] as const).map((m) => (
          <button key={m} onClick={() => onMode(m)} aria-pressed={mode === m}
            className={clsx("rounded-full px-3 py-1 uppercase tracking-wide", mode === m ? "bg-[var(--surface-4)] text-[var(--ink-primary)]" : "text-[var(--ink-muted)]")}>{m}</button>
        ))}
      </div>
      {SIGNAL_ORDER.map((s) => {
        const def = chain.signal_defs?.[s];
        const on = selected.includes(s);
        return (
          <button key={s} onClick={() => onToggle(s)} aria-pressed={on} title={def?.help}
            className={clsx("flex items-center gap-2 rounded-full border px-3 py-1.5 text-small transition-colors",
              on ? "border-[rgb(52_211_153/0.5)] bg-[var(--accent-wash)] text-[var(--ink-primary)]" : "border-[var(--hairline-strong)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]")}>
            <SignalBadge signal={s} />
            {def?.label ?? s}
            <span className="tabular text-caption text-[var(--ink-muted)]">{chain.signal_counts?.[s] ?? 0}</span>
          </button>
        );
      })}
    </div>
  );
}
