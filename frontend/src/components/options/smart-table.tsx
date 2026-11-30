"use client";

import clsx from "clsx";
import { Fragment, useEffect, useRef } from "react";
import { useOrderTicket } from "@/components/trade/order-ticket";
import { num, oiShort, shortExpiry } from "@/lib/tfmt";
import type { ChainRow, ChainSignal, OptionChain, OptionLeg } from "@/lib/trade-api";
import { CALL_ORDER, COLUMNS, PUT_ORDER, SIGNAL_STYLE, type ColKey } from "./views";

const BUILDUP_TONE: Record<string, string> = {
  "long build-up": "text-[var(--up)]", "short covering": "text-[var(--up)]",
  "short build-up": "text-[var(--down)]", "long unwinding": "text-[var(--down)]",
};

const signed = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${oiShort(Math.abs(v))}`;
const pct = (v: number | null | undefined) => (v == null ? "" : `${v > 0 ? "+" : ""}${v.toFixed(1)}%`);
const tone = (v: number | null | undefined) => (!v ? "text-[var(--ink-muted)]" : v > 0 ? "text-[var(--up)]" : "text-[var(--down)]");

export function SignalBadge({ signal, label }: { signal: ChainSignal; label?: string }) {
  const s = SIGNAL_STYLE[signal];
  return (
    <span title={label} aria-label={label}
      className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-[5px] px-1 text-[11px] font-bold leading-none text-[#06090A]"
      style={{ background: s.color }}>{s.letter}</span>
  );
}

/**
 * The smart chain: calls on the left, puts on the right, the strike (with its
 * signal badges) in the middle, and a marker row where spot sits.
 */
export function SmartTable({ chain, rows, cols, bars }: { chain: OptionChain; rows: ChainRow[]; cols: ColKey[]; bars: boolean }) {
  const ticket = useOrderTicket();
  const live = chain.source === "live";
  const show = new Set(cols);
  const callCols = CALL_ORDER.filter((c) => show.has(c));
  const putCols = PUT_ORDER.filter((c) => show.has(c));
  const maxOI = Math.max(...chain.rows.flatMap((r) => [r.ce.oi, r.pe.oi]), 1);

  // Remember last values, to flash cells that moved since the previous poll.
  const prev = useRef<Map<string, number>>(new Map());
  const before = prev.current;
  useEffect(() => {
    const next = new Map<string, number>();
    for (const r of chain.rows) { next.set(`${r.strike}c`, r.ce.ltp); next.set(`${r.strike}p`, r.pe.ltp); }
    prev.current = next;
  }, [chain]);

  const open = (row: ChainRow, type: "CE" | "PE") => {
    if (!live) return;
    ticket.open({
      instrument: "option", symbol: chain.underlying, side: "buy", option_type: type, strike: row.strike,
      expiry: chain.expiry, quantity: 1, lot_size: chain.lot_size, ltp: type === "CE" ? row.ce.ltp : row.pe.ltp,
    });
  };

  const legCell = (key: ColKey, leg: OptionLeg, row: ChainRow, side: "c" | "p") => {
    switch (key) {
      case "oi": {
        const width = `${Math.min(100, (leg.oi / maxOI) * 100)}%`;
        return (
          <div className="relative">
            {bars && <span aria-hidden="true" className={clsx("absolute inset-y-[-6px] rounded-[3px] opacity-25", side === "c" ? "right-[-12px] bg-[var(--down)]" : "left-[-12px] bg-[var(--up)]")} style={{ width }} />}
            <div className="relative tabular font-medium">{oiShort(leg.oi)}</div>
            <div className={clsx("relative tabular text-[11px]", tone(leg.oi_change))}>{signed(leg.oi_change)}{leg.oi_change_pct != null ? ` · ${pct(leg.oi_change_pct)}` : ""}</div>
            {leg.buildup && <div className={clsx("relative text-[10px] uppercase tracking-wide", BUILDUP_TONE[leg.buildup])}>{leg.buildup}</div>}
          </div>
        );
      }
      case "ltp": {
        const was = before.get(`${row.strike}${side}`);
        const flash = was != null && was !== leg.ltp ? (leg.ltp > was ? "tick-up" : "tick-down") : "";
        return (
          <button type="button" onClick={() => open(row, side === "c" ? "CE" : "PE")} disabled={!live}
            title={live ? `Paper trade ${chain.underlying} ${row.strike} ${side === "c" ? "CE" : "PE"}` : "Needs a live Upstox session"}
            className={clsx("rounded px-1 text-right disabled:cursor-default", live && "hover:bg-[var(--surface-3)]")}>
            <span key={`${row.strike}${side}${leg.ltp}`} className={clsx("block tabular font-medium", flash)}>₹{num(leg.ltp)}</span>
            <span className={clsx("block tabular text-[11px]", tone(leg.change_pct))}>{pct(leg.change_pct)}</span>
          </button>
        );
      }
      case "volume": return <span className="tabular">{oiShort(leg.volume)}</span>;
      case "vol_oi": return <span className={clsx("tabular", (leg.vol_oi ?? 0) >= 1 && "text-[var(--warning-ink)]")}>{leg.vol_oi?.toFixed(2) ?? "—"}</span>;
      case "iv": return <span className="tabular">{leg.iv ? leg.iv.toFixed(2) : "—"}</span>;
      case "delta": return <span className="tabular">{leg.delta.toFixed(2)}</span>;
      case "gamma": return <span className="tabular">{leg.gamma.toFixed(4)}</span>;
      case "theta": return <span className="tabular">{leg.theta.toFixed(1)}</span>;
      case "vega": return <span className="tabular">{leg.vega.toFixed(1)}</span>;
      default: return null;
    }
  };

  const rowCell = (key: ColKey, row: ChainRow) => {
    if (key === "flow") return <span className={clsx("tabular", tone(row.net_oi_flow))}>{row.net_oi_flow == null ? "—" : signed(row.net_oi_flow)}</span>;
    if (key === "pcr") return <span className={clsx("tabular", (row.strike_pcr ?? 0) >= 1.2 ? "text-[var(--up)]" : (row.strike_pcr ?? 1) <= 0.8 ? "text-[var(--down)]" : "")}>{row.strike_pcr?.toFixed(2) ?? "—"}</span>;
    if (key === "gex") return <span className={clsx("tabular", tone(row.gex))}>{row.gex == null ? "—" : `${row.gex < 0 ? "−" : ""}₹${oiShort(Math.abs(row.gex))}`}</span>;
    return null;
  };

  const cell = (key: ColKey, row: ChainRow, side: "c" | "p") =>
    COLUMNS[key].leg ? legCell(key, side === "c" ? row.ce : row.pe, row, side) : rowCell(key, row);

  const head = (key: ColKey, align: "right" | "left") => (
    <th key={key} title={COLUMNS[key].help} className={clsx("whitespace-nowrap px-3 py-2.5 font-medium", align === "right" ? "text-right" : "text-left")}>
      {COLUMNS[key].label}
    </th>
  );

  return (
    <div className="max-h-[70vh] overflow-auto">
      <table className="w-full min-w-[900px] border-separate border-spacing-0 text-small">
        <thead className="sticky top-0 z-10 bg-[var(--surface-1)]">
          <tr className="text-caption uppercase tracking-[0.12em]">
            <th colSpan={callCols.length} className="border-b border-[var(--hairline)] py-2 text-center font-semibold text-[var(--down)]">Calls</th>
            <th className="border-b border-[var(--hairline)] bg-[var(--surface-2)] py-2 text-center text-[var(--ink-muted)]">{shortExpiry(chain.expiry)}</th>
            <th colSpan={putCols.length} className="border-b border-[var(--hairline)] py-2 text-center font-semibold text-[var(--up)]">Puts</th>
          </tr>
          <tr className="text-caption text-[var(--ink-muted)]">
            {callCols.map((c) => head(c, "right"))}
            <th className="bg-[var(--surface-2)] px-3 py-2.5 text-center font-semibold text-[var(--ink-secondary)]">Strike</th>
            {putCols.map((c) => head(c, "left"))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => {
            const next = rows[i + 1];
            const spotAfter = next && row.strike <= chain.spot && next.strike > chain.spot;
            const callITM = row.strike < chain.spot, putITM = row.strike > chain.spot;
            const atm = row.strike === chain.atm_strike;
            return (
              <Fragment key={row.strike}>
                <tr className="group">
                  {callCols.map((c) => (
                    <td key={c} className={clsx("border-b border-[var(--hairline)] px-3 py-2 text-right align-middle group-hover:bg-[var(--surface-2)]",
                      callITM && "bg-[rgb(242_139_130/0.05)]")}>{cell(c, row, "c")}</td>
                  ))}
                  <td className={clsx("border-b border-[var(--hairline)] bg-[var(--surface-2)] px-3 py-2 text-center align-middle",
                    atm && "shadow-[inset_0_0_0_1px_rgb(52_211_153/0.45)]")}>
                    <div className={clsx("tabular font-semibold", atm && "text-[var(--accent-bright)]")}>{num(row.strike, 0)}</div>
                    {(row.signals?.length ?? 0) > 0 && (
                      <div className="mt-1 flex justify-center gap-0.5">
                        {row.signals!.map((s) => <SignalBadge key={s} signal={s} label={chain.signal_defs?.[s]?.label} />)}
                      </div>
                    )}
                  </td>
                  {putCols.map((c) => (
                    <td key={c} className={clsx("border-b border-[var(--hairline)] px-3 py-2 text-left align-middle group-hover:bg-[var(--surface-2)]",
                      putITM && "bg-[rgb(52_211_153/0.045)]")}>{cell(c, row, "p")}</td>
                  ))}
                </tr>
                {spotAfter && (
                  <tr aria-label={`Spot ${num(chain.spot)}`}>
                    <td colSpan={callCols.length + putCols.length + 1} className="relative h-0 p-0">
                      <div className="absolute inset-x-0 top-0 h-px bg-[var(--accent-bright)] shadow-[0_0_8px_var(--accent-bright)]" />
                      <div className="absolute left-1/2 top-0 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-full border border-[rgb(52_211_153/0.5)] bg-[#0B1A14] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent-bright)]">
                        {num(chain.spot)} {chain.spot_change_pct != null && <span className={tone(chain.spot_change_pct)}>{pct(chain.spot_change_pct)}</span>}
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
