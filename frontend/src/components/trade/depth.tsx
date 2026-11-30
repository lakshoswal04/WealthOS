"use client";

import clsx from "clsx";
import Link from "next/link";
import { useEffect, useState } from "react";
import { usePoll } from "@/lib/hooks";
import { num, oiShort } from "@/lib/tfmt";
import { market, type DepthLevel } from "@/lib/trade-api";

/**
 * The best five bids and offers (Upstox). Each side's bar shows its share of
 * the visible quantity; clicking a price hands it to `onPrice` (e.g. a limit).
 */
export function DepthLadder({ symbol, option, onPrice, compact = false }: {
  symbol: string;
  option?: { option_type: "CE" | "PE"; strike: number; expiry: string | null } | null;
  onPrice?: (price: number) => void;
  compact?: boolean;
}) {
  const [needsBroker, setNeedsBroker] = useState(false);
  // Without a broker session there is nothing to refresh every few seconds.
  const { data, failure } = usePoll(() => market.depth(symbol, option ?? undefined), needsBroker ? 60_000 : 3_000,
    [symbol, option?.option_type, option?.strike, option?.expiry]);

  useEffect(() => {
    if (data) setNeedsBroker(false);
    else if (failure?.code === "upstox_required") setNeedsBroker(true);
  }, [data, failure]);

  if (failure && !data) {
    const needsUpstox = failure.code === "upstox_required";
    return (
      <div className={clsx("rounded-[var(--radius)] border border-dashed border-[var(--hairline-strong)] text-small text-[var(--ink-muted)]", compact ? "p-3" : "p-4")}>
        {needsUpstox ? <>Market depth comes from your broker. <Link href="/settings/brokers" className="text-[var(--accent-bright)] underline underline-offset-2">Connect Upstox</Link> to see the best five bids and offers.</>
          : failure.message}
      </div>
    );
  }
  if (!data) return <div className={clsx("shimmer rounded-[var(--radius)]", compact ? "h-40" : "h-56")} />;

  if (!data.bids.length && !data.asks.length) {
    return <p className="rounded-[var(--radius)] border border-dashed border-[var(--hairline-strong)] p-4 text-small text-[var(--ink-muted)]">
      No bids or offers to show. Indices are not traded directly, so they have no order book; open a stock or an option contract.</p>;
  }
  const max = Math.max(1, ...data.bids.map((b) => b.quantity), ...data.asks.map((a) => a.quantity));
  const rows = Array.from({ length: Math.max(data.bids.length, data.asks.length, 1) }, (_, i) => [data.bids[i], data.asks[i]] as const);
  const cell = (lvl: DepthLevel | undefined, side: "bid" | "ask") => !lvl ? <td colSpan={3} /> : (
    <>
      {side === "bid" && <td className="tabular py-1 pr-2 text-[var(--ink-muted)]">{lvl.orders}</td>}
      {side === "bid" && <td className="tabular relative py-1 pr-2 text-right">
        <span aria-hidden="true" className="absolute inset-y-0.5 right-0 rounded-l bg-[rgb(52_211_153/0.16)]" style={{ width: `${(lvl.quantity / max) * 100}%` }} />
        <span className="relative">{oiShort(lvl.quantity)}</span></td>}
      <td className="py-1">
        <button type="button" onClick={() => onPrice?.(lvl.price)} disabled={!onPrice}
          className={clsx("tabular w-full rounded px-1.5 font-medium", side === "bid" ? "text-right text-[var(--up)]" : "text-left text-[var(--down)]",
            onPrice && "hover:bg-[var(--surface-3)]")}>{num(lvl.price)}</button>
      </td>
      {side === "ask" && <td className="tabular relative py-1 pl-2">
        <span aria-hidden="true" className="absolute inset-y-0.5 left-0 rounded-r bg-[rgb(242_139_130/0.16)]" style={{ width: `${(lvl.quantity / max) * 100}%` }} />
        <span className="relative">{oiShort(lvl.quantity)}</span></td>}
      {side === "ask" && <td className="tabular py-1 pl-2 text-right text-[var(--ink-muted)]">{lvl.orders}</td>}
    </>
  );
  const bidShare = data.imbalance ?? 0.5;

  return (
    <div>
      <table className="w-full text-small" aria-label={`Market depth for ${data.symbol}`}>
        <thead className="text-caption text-[var(--ink-muted)]">
          <tr>
            <th className="pb-1 text-left font-medium">Orders</th><th className="pb-1 pr-2 text-right font-medium">Qty</th>
            <th className="pb-1 text-right font-medium text-[var(--up)]">Bid</th><th className="pb-1 pl-1.5 text-left font-medium text-[var(--down)]">Ask</th>
            <th className="pb-1 pl-2 text-left font-medium">Qty</th><th className="pb-1 text-right font-medium">Orders</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([b, a], i) => <tr key={i}>{cell(b, "bid")}{cell(a, "ask")}</tr>)}
        </tbody>
      </table>
      <div className="mt-3 flex h-1.5 overflow-hidden rounded-full" title={`Bids ${Math.round(bidShare * 100)}% of the quantity on the book`}>
        <span className="bg-[var(--up)]" style={{ width: `${bidShare * 100}%` }} />
        <span className="flex-1 bg-[var(--down)]" />
      </div>
      <div className="mt-1.5 flex justify-between text-caption text-[var(--ink-muted)]">
        <span>Bids {oiShort(data.total_bid_quantity)}</span>
        <span>Spread {data.spread != null ? `₹${num(data.spread)}${data.spread_pct != null ? ` (${data.spread_pct}%)` : ""}` : "—"}</span>
        <span>Asks {oiShort(data.total_ask_quantity)}</span>
      </div>
    </div>
  );
}
