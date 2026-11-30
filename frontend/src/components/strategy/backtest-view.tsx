"use client";

import clsx from "clsx";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { tone } from "@/lib/tfmt";
import type { StrategyBacktest } from "@/lib/trade-api";

const pct = (v: number | null | undefined, signed = true) =>
  v === null || v === undefined ? "—" : `${signed && v > 0 ? "+" : ""}${v.toFixed(1)}%`;
const inr = (v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`;

function Fig({ label, value, sub }: { label: string; value: React.ReactNode; sub?: string }) {
  return (
    <div className="rounded-[12px] border border-[var(--hairline)] bg-[rgb(255_255_255/0.02)] p-3">
      <div className="text-caption text-[var(--ink-muted)]">{label}</div>
      <div className="tabular mt-1 text-[22px] font-semibold leading-none">{value}</div>
      {sub && <div className="mt-1 text-caption text-[var(--ink-faint)]">{sub}</div>}
    </div>
  );
}

/** A strategy backtest: headline figures, equity against the benchmark, the disclosures and every trade. */
export function BacktestView({ result }: { result: StrategyBacktest }) {
  const d = result.disclosures;
  const beat = result.total_return_pct !== null && result.benchmark_return_pct !== null
    ? result.total_return_pct - result.benchmark_return_pct : null;
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <Fig label="Return" value={<span className={tone(result.total_return_pct)}>{pct(result.total_return_pct)}</span>}
          sub={`${inr(result.capital)} → ${inr(result.final_value)}`} />
        <Fig label="Held equally" value={<span className={tone(result.benchmark_return_pct)}>{pct(result.benchmark_return_pct)}</span>}
          sub={beat === null ? undefined : `${beat >= 0 ? "beat by" : "behind by"} ${Math.abs(beat).toFixed(1)} pts`} />
        <Fig label="Max drawdown" value={pct(result.max_drawdown_pct, false)} sub={`held equally ${pct(result.benchmark_max_drawdown_pct, false)}`} />
        <Fig label="Trades" value={result.trades} sub={result.win_rate_pct === null ? "none closed" : `${result.win_rate_pct.toFixed(0)}% won`} />
      </div>

      <div className="h-56">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={result.equity_curve} margin={{ top: 6, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid stroke="var(--grid)" vertical={false} />
            <XAxis dataKey="date" tick={{ fill: "var(--ink-muted)", fontSize: 11 }} tickLine={false} axisLine={false} minTickGap={50}
              tickFormatter={(v: string) => new Date(v).toLocaleDateString("en-GB", { month: "short", year: "2-digit" })} />
            <YAxis tick={{ fill: "var(--ink-muted)", fontSize: 11 }} tickLine={false} axisLine={false} width={56} domain={["auto", "auto"]}
              tickFormatter={(v: number) => `₹${(v / 100000).toFixed(1)}L`} />
            <Tooltip contentStyle={{ background: "var(--surface-2)", border: "1px solid var(--hairline-strong)", borderRadius: 10, fontSize: 12 }}
              labelStyle={{ color: "var(--ink-secondary)" }} formatter={(v: number) => inr(v)} />
            <Legend wrapperStyle={{ fontSize: 12, color: "var(--ink-secondary)" }} iconType="plainline" />
            <Line type="monotone" dataKey="strategy" name="This strategy" stroke="var(--accent-bright)" dot={false} strokeWidth={2} />
            <Line type="monotone" dataKey="benchmark" name="Same stocks held equally" stroke="var(--ink-muted)" dot={false} strokeWidth={1.4} strokeDasharray="4 3" />
          </LineChart>
        </ResponsiveContainer>
      </div>

      <dl className="grid grid-cols-2 gap-x-6 gap-y-1.5 rounded-[12px] border border-[var(--hairline)] p-4 text-small sm:grid-cols-3">
        {[
          ["Tested", `${d.window.start} → ${d.window.end}`],
          ["Sessions", `${d.window.sessions} (after ${d.warmup_sessions} to warm up)`],
          ["Fills", "next session's open"],
          ["Fees", `${d.fee_pct_per_side}% a side`],
          ["Slippage", `${d.slippage_pct}% a fill`],
          ["Fees paid", inr(result.fees_paid)],
          ["Avg trade", pct(result.avg_trade_pct)],
          ["Avg hold", result.avg_hold_sessions === null ? "—" : `${result.avg_hold_sessions} sessions`],
          ["Sharpe", result.sharpe_ratio?.toFixed(2) ?? "—"],
        ].map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3"><dt className="text-[var(--ink-muted)]">{k}</dt><dd className="tabular text-right">{v}</dd></div>
        ))}
      </dl>
      <ul className="space-y-1 text-caption leading-relaxed text-[var(--ink-muted)]">
        <li>{d.execution} {d.benchmark}</li>
        <li>{d.survivorship} {d.data}</li>
        {result.missing_symbols.length > 0 && <li className="text-[var(--warning-ink)]">No price history for: {result.missing_symbols.join(", ")}.</li>}
        <li>{result.disclaimer}</li>
      </ul>

      <details className="rounded-[12px] border border-[var(--hairline)]">
        <summary className="cursor-pointer px-4 py-3 text-small font-medium">Every trade ({result.trade_list.length})</summary>
        <div className="max-h-[360px] overflow-auto border-t border-[var(--hairline)]">
          <table className="w-full text-left text-small">
            <thead className="sticky top-0 bg-[var(--surface-2)] text-caption text-[var(--ink-muted)]">
              <tr>{["Stock", "Bought", "Sold", "Return", "Held", "Why it sold"].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-[var(--hairline)]">
              {result.trade_list.map((t, i) => (
                <tr key={`${t.symbol}-${t.entry_date}-${i}`}>
                  <td className="px-3 py-2 font-medium">{t.symbol}</td>
                  <td className="tabular px-3 py-2 text-[var(--ink-secondary)]">{t.entry_date}<span className="text-[var(--ink-faint)]"> @ {t.entry_price}</span></td>
                  <td className="tabular px-3 py-2 text-[var(--ink-secondary)]">{t.exit_date ?? "open"}<span className="text-[var(--ink-faint)]"> @ {t.exit_price}</span></td>
                  <td className={clsx("tabular px-3 py-2", tone(t.return_pct))}>{pct(t.return_pct)}</td>
                  <td className="tabular px-3 py-2 text-[var(--ink-secondary)]">{t.sessions}</td>
                  <td className="px-3 py-2 text-[var(--ink-muted)]">{t.reason}</td>
                </tr>
              ))}
              {result.trade_list.length === 0 && <tr><td colSpan={6} className="px-3 py-6 text-center text-[var(--ink-muted)]">The rules never triggered in this window.</td></tr>}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
