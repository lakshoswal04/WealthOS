"use client";

/**
 * Product previews for the landing page: small, faithful renderings of real
 * WealthOS screens (the AI chat, Autopilot, model picks, the option chain). They use the app's own tokens, so they
 * follow the theme. The figures are illustrative and each preview says so.
 */

import clsx from "clsx";
import type { ReactNode } from "react";

export function Illustrative({ className }: { className?: string }) {
  return <span className={clsx("label text-[var(--ink-faint)]", className)}>Illustrative preview</span>;
}

export function Frame({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={clsx("glass glow-border rounded-[var(--radius-lg)] shadow-[var(--lift-3)]", className)}>
      {children}
    </div>
  );
}

/* ─────────────────────────── showcases ─────────────────────────── */

export function ChatPreview() {
  return (
    <Frame className="p-6">
      <div className="ml-auto w-fit max-w-[80%] rounded-[18px] rounded-br-md bg-[var(--surface-3)] px-4 py-2.5 text-body">
        How can I invest ₹50,000 in banking and IT?
      </div>
      <div className="mt-5 flex gap-3">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-[11px] text-[var(--accent-ink)]">AI</span>
        <div className="min-w-0 text-body leading-relaxed">
          <p>For a moderate profile, the models&apos; best-ranked names in each sector:</p>
          <div className="mt-3 overflow-hidden rounded-[14px] border border-[var(--hairline)]">
            {[["Financial Services", "ICICIBANK", "18 × ₹1,342", "₹24,156"], ["Information Technology", "INFY", "15 × ₹1,598", "₹23,970"]].map((r) => (
              <div key={r[1]} className="grid grid-cols-[1.3fr_0.8fr_1fr_0.8fr] gap-2 border-b border-[var(--hairline)] px-3 py-2 text-caption last:border-0 sm:text-small">
                <span className="text-[var(--ink-muted)]">{r[0]}</span><b>{r[1]}</b><span className="tabular">{r[2]}</span><span className="tabular text-right">{r[3]}</span>
              </div>
            ))}
          </div>
          <p className="mt-3 text-[var(--ink-secondary)]">80% range over the next 10 sessions: −5.1% to +7.4%. ₹1,874 stays in cash.</p>
          <div className="mt-3 inline-flex items-center gap-2 rounded-full bg-[var(--sage-wash)] px-3 py-1 text-caption text-[var(--accent)]">
            ✓ 9 of 9 figures traced to WealthOS data
          </div>
        </div>
      </div>
    </Frame>
  );
}

export function AutopilotPreview() {
  const runs = [
    { d: "Fri 27 Nov", items: [["+", "ADANIPORTS", "new pick"], ["−", "TATASTEEL", "left the model's picks"], ["+", "DRREDDY", "resized to target"]] },
    { d: "Fri 20 Nov", items: [["+", "CGPOWER", "new pick"], ["+", "COALINDIA", "new pick"]] },
  ];
  return (
    <Frame className="p-6">
      <div className="flex items-center justify-between">
        <div className="label text-[var(--ink-muted)]">Autopilot · paper sleeve</div>
        <span className="rounded-full bg-[var(--sage-wash)] px-2.5 py-0.5 text-caption text-[var(--accent)]">On · weekly</span>
      </div>
      <div className="serif tabular mt-2 text-[34px] leading-none">₹1,04,812 <span className="text-body text-[var(--up)]">+4.8%</span></div>
      <ol className="mt-5 space-y-4">
        {runs.map((r) => (
          <li key={r.d} className="border-l-2 border-[var(--accent-dim)] pl-4">
            <div className="text-small font-medium">{r.d} · after the close</div>
            <ul className="mt-1 space-y-0.5 text-small text-[var(--ink-secondary)]">
              {r.items.map(([s, sym, why]) => <li key={sym}><span className={s === "+" ? "text-[var(--up)]" : "text-[var(--down)]"}>{s}</span> {sym} <span className="text-[var(--ink-muted)]">· {why}</span></li>)}
            </ul>
          </li>
        ))}
      </ol>
      <div className="mt-4 text-caption text-[var(--ink-muted)]">Regime: normal · 80% invested · stops at 1.25× forecast volatility</div>
    </Frame>
  );
}

function Range({ lo, hi }: { lo: number; hi: number }) {
  const pos = (v: number) => `${((v + 0.15) / 0.3) * 100}%`;
  return (
    <div className="flex items-center gap-2">
      <span className="tabular w-11 text-right text-caption text-[var(--down)]">{(lo * 100).toFixed(1)}%</span>
      <div className="relative h-1.5 w-28 rounded-full bg-[var(--surface-3)]">
        <span className="absolute -top-1 h-3.5 w-px bg-[var(--hairline-strong)]" style={{ left: pos(0) }} />
        <span className="absolute h-1.5 rounded-full bg-[var(--sage)]" style={{ left: pos(lo), width: `calc(${pos(hi)} - ${pos(lo)})` }} />
      </div>
      <span className="tabular w-11 text-caption text-[var(--up)]">+{(hi * 100).toFixed(1)}%</span>
    </div>
  );
}

export function PicksPreview() {
  const rows = [["1", "ADANIPORTS", "Services", -0.054, 0.075], ["2", "DRREDDY", "Healthcare", -0.05, 0.073], ["3", "ONGC", "Oil & Gas", -0.048, 0.069], ["4", "COALINDIA", "Metals & Mining", -0.045, 0.073]] as const;
  return (
    <Frame className="overflow-hidden">
      <div className="flex items-center justify-between border-b border-[var(--hairline)] px-6 py-4">
        <div className="label text-[var(--ink-muted)]">Model picks · next 10 sessions</div>
        <span className="text-caption text-[var(--ink-muted)]">80% range</span>
      </div>
      {rows.map(([rank, sym, sector, lo, hi]) => (
        <div key={sym} className="flex items-center gap-4 border-b border-[var(--hairline)] px-6 py-3.5 last:border-0">
          <span className="tabular w-4 text-small text-[var(--ink-muted)]">{rank}</span>
          <div className="min-w-0 flex-1"><div className="text-body font-medium">{sym}</div><div className="text-caption text-[var(--ink-muted)]">{sector}</div></div>
          <Range lo={lo} hi={hi} />
        </div>
      ))}
    </Frame>
  );
}

export function MarketsPreview() {
  const tiles = [["RELIANCE", 1.8], ["HDFCBANK", -0.6], ["TCS", 0.9], ["INFY", 2.4], ["ICICIBANK", -1.2], ["ITC", 0.3], ["LT", 1.1], ["SBIN", -0.4], ["BHARTIARTL", 0.7]] as const;
  const chain = [[26000, "1.2L", "184.5", "62.1", "2.4L"], [26050, "86K", "151.0", "78.9", "1.1L"], [26100, "2.1L", "121.3", "99.6", "64K"]] as const;
  return (
    <div className="grid gap-4 sm:grid-cols-[1fr_1.15fr]">
      <Frame className="grid grid-cols-3 gap-1.5 p-3">
        {tiles.map(([s, c]) => (
          <div key={s} className="rounded-[10px] px-2 py-3 text-center"
            style={{ background: `color-mix(in oklab, var(${c >= 0 ? "--up" : "--down"}) ${Math.min(36, 8 + Math.abs(c) * 11)}%, var(--surface-1))` }}>
            <div className="text-caption font-medium">{s}</div>
            <div className="tabular text-caption">{c > 0 ? "+" : ""}{c.toFixed(1)}%</div>
          </div>
        ))}
      </Frame>
      <Frame className="p-4">
        <div className="label mb-3 text-[var(--ink-muted)]">NIFTY option chain</div>
        <div className="grid grid-cols-5 gap-2 border-b border-[var(--hairline)] pb-2 text-caption text-[var(--ink-muted)]"><span>Call OI</span><span>Call</span><span className="text-center">Strike</span><span>Put</span><span className="text-right">Put OI</span></div>
        {chain.map(([k, coi, c, p, poi]) => (
          <div key={k} className="grid grid-cols-5 gap-2 border-b border-[var(--hairline)] py-2 text-small last:border-0">
            <span className="tabular text-[var(--ink-muted)]">{coi}</span><span className="tabular">{c}</span>
            <span className="tabular text-center font-medium">{k}</span><span className="tabular">{p}</span><span className="tabular text-right text-[var(--ink-muted)]">{poi}</span>
          </div>
        ))}
        <div className="mt-2 text-caption text-[var(--ink-muted)]">Live with your Upstox account</div>
      </Frame>
    </div>
  );
}
