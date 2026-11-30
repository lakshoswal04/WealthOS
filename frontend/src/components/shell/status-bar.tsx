"use client";

import clsx from "clsx";
import Link from "next/link";
import { usePoll } from "@/lib/hooks";
import { trade, type Quote } from "@/lib/trade-api";
import { num, pct, tone } from "@/lib/tfmt";

/** A thin bar along the bottom: index prices, market state, and the paper-only reminder. */
export function StatusBar({ left }: { left: string }) {
  const { data } = usePoll(() => trade.indices(), 15_000);
  const indices: Quote[] = Array.isArray(data?.indices) ? data.indices : [];
  const label = (q: Quote) => (q.symbol === "INDIAVIX" ? "INDIA VIX" : q.symbol);

  return (
    <footer className="fixed bottom-0 right-0 z-30 hidden h-8 items-center gap-4 border-t border-[var(--hairline)] bg-[rgb(5_8_7/0.9)] px-4 text-caption backdrop-blur-xl lg:flex"
      style={{ left }}>
      <span className="flex shrink-0 items-center gap-1.5 text-[var(--ink-secondary)]">
        <span className={clsx("h-1.5 w-1.5 rounded-full", data?.market?.is_open ? "bg-[var(--up)] shadow-[0_0_8px_var(--up)]" : "bg-[var(--ink-faint)]")} />
        {data?.market?.label ?? "Market"}
      </span>
      <span className="h-3 w-px shrink-0 bg-[var(--hairline-strong)]" />
      <div className="no-scrollbar flex min-w-0 flex-1 items-center gap-5 overflow-x-auto whitespace-nowrap">
        {indices.map((q) => (
          <Link key={q.symbol} href={`/chart?symbol=${q.symbol}`} className="flex items-center gap-1.5 hover:opacity-80">
            <span className="font-medium text-[var(--ink-secondary)]">{label(q)}</span>
            <span className="tabular text-[var(--ink-primary)]">{num(q.ltp)}</span>
            <span className={clsx("tabular", tone(q.change))}>{pct(q.change_pct)}</span>
          </Link>
        ))}
      </div>
      <span className="shrink-0 text-[var(--ink-faint)]">Delayed ~15 min · Paper trading only</span>
    </footer>
  );
}
