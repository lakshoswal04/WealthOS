"use client";

import clsx from "clsx";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { ChainHeader, SignalFilter } from "@/components/options/chain-header";
import { Setups } from "@/components/options/setups";
import { SmartCharts } from "@/components/options/smart-charts";
import { SmartTable } from "@/components/options/smart-table";
import {
  COLUMNS, PRESETS, lastView, loadViews, rememberView, saveViews, type ChainView, type ColKey,
} from "@/components/options/views";
import { useShell } from "@/components/shell/shell-context";
import { TradeHead } from "@/components/trade/app-shell";
import { UnderlyingSelect } from "@/components/trade/oi";
import { DataUnavailable, Icon, Loading, Panel, TextTabs } from "@/components/trade/primitives";
import { usePoll } from "@/lib/hooks";
import { shortExpiry } from "@/lib/tfmt";
import { trade, type ChainSignal } from "@/lib/trade-api";

export default function SmartChainPage() {
  return <Suspense fallback={<Loading />}><SmartChain /></Suspense>;
}

type Tab = "chain" | "charts" | "setups";
const GREEKS: ColKey[] = ["delta", "gamma", "theta", "vega"];

function SmartChain() {
  const params = useSearchParams();
  const { openAI } = useShell();
  const [underlying, setUnderlying] = useState(params.get("u") ?? "NIFTY");
  const [expiry, setExpiry] = useState<string | null>(params.get("expiry"));
  const [tab, setTab] = useState<Tab>("chain");
  const [view, setView] = useState<ChainView>(PRESETS[0]);
  const [custom, setCustom] = useState<ChainView[]>([]);
  const [colsOpen, setColsOpen] = useState(false);

  useEffect(() => {
    const mine = loadViews();
    setCustom(mine);
    const last = lastView();
    const found = [...PRESETS, ...mine].find((v) => v.name === last);
    if (found) setView(found);
  }, []);

  const chain = usePoll(() => trade.chain(underlying, expiry, 20, true), 10_000, [underlying, expiry]);
  const data = chain.data;
  const snapshot = data?.source === "snapshot";

  const rows = useMemo(() => {
    if (!data) return [];
    if (!view.signals.length) return data.rows;
    const atmIndex = data.rows.findIndex((r) => r.strike === data.atm_strike);
    return data.rows.filter((r, i) => {
      if (Math.abs(i - atmIndex) <= 1) return true;                  // keep the money in view
      const has = view.signals.map((s) => (r.signals ?? []).includes(s));
      return view.mode === "all" ? has.every(Boolean) : has.some(Boolean);
    });
  }, [data, view.signals, view.mode]);

  const pick = (v: ChainView) => { setView(v); rememberView(v.name); };
  const patch = (p: Partial<ChainView>) => setView((v) => ({ ...v, ...p, builtin: false, name: v.builtin ? `${v.name} (edited)` : v.name }));
  const toggleCol = (c: ColKey) => patch({ cols: view.cols.includes(c) ? view.cols.filter((x) => x !== c) : [...view.cols, c] });
  const greeksOn = GREEKS.every((g) => view.cols.includes(g));
  const toggleSignal = (s: ChainSignal) =>
    patch({ signals: view.signals.includes(s) ? view.signals.filter((x) => x !== s) : [...view.signals, s] });

  function saveCurrent() {
    const name = window.prompt("Name this view", view.builtin ? "" : view.name.replace(/ \(edited\)$/, ""))?.trim();
    if (!name) return;
    const saved: ChainView = { ...view, name, builtin: false };
    const next = [...custom.filter((v) => v.name !== name), saved];
    setCustom(next); saveViews(next); pick(saved);
  }
  function removeView(name: string) {
    const next = custom.filter((v) => v.name !== name);
    setCustom(next); saveViews(next);
    if (view.name === name) pick(PRESETS[0]);
  }

  function explain() {
    if (!data) return;
    openAI(`Explain the ${data.underlying} option chain for the ${shortExpiry(data.expiry)} expiry in plain words: the OI walls, PCR, max pain, `
      + "dealer gamma, the regime and the strongest signals. Quote only the chain's numbers.", true);
  }

  return (
    <div>
      <TradeHead title="Smart *chain*"
        lede="The live option chain with the analysis built in: where open interest is building or unwinding, estimated dealer gamma, the market’s regime and the strikes that stand out."
        aside={
          <div className="flex flex-wrap items-center gap-2">
            <UnderlyingSelect value={underlying} onChange={(u) => { setUnderlying(u); setExpiry(null); }} />
            <button onClick={explain} disabled={!data} className="btn-ghost px-4 py-2 text-small disabled:opacity-50"><Icon name="sparkle" size={15} /> Explain this chain</button>
          </div>
        } />

      {chain.failure && !data ? (
        <Panel className="p-6"><DataUnavailable failure={chain.failure} /></Panel>
      ) : !data ? (
        <Panel className="px-6"><Loading label="Loading the chain" /></Panel>
      ) : (
        <>
          <ChainHeader chain={data} expiry={expiry ?? data.expiry} onExpiry={setExpiry} />
          {snapshot && data.live_reason && (
            <p className="mt-3 text-small text-[var(--warning-ink)]">{data.live_reason} Showing the last chain WealthOS captured; paper trading needs a live session.</p>
          )}

          <div className="mt-6 flex flex-wrap items-end justify-between gap-4">
            <TextTabs size="md" value={tab} onChange={setTab}
              options={[{ value: "chain", label: "Chain" }, { value: "charts", label: "Charts" }, { value: "setups", label: "Setups" }]} />
            {tab === "chain" && (
              <div className="flex flex-wrap items-center gap-2">
                <select aria-label="View" value={view.name} onChange={(e) => { const v = [...PRESETS, ...custom].find((x) => x.name === e.target.value); if (v) pick(v); }}
                  className="rounded-full border border-[var(--hairline-strong)] bg-[var(--surface-2)] px-3 py-1.5 text-small">
                  {!PRESETS.some((p) => p.name === view.name) && !custom.some((c) => c.name === view.name) && <option value={view.name}>{view.name}</option>}
                  <optgroup label="Presets">{PRESETS.map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}</optgroup>
                  {custom.length > 0 && <optgroup label="Saved">{custom.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}</optgroup>}
                </select>
                <button onClick={saveCurrent} className="btn-ghost px-3 py-1.5 text-small"><Icon name="bookmark" size={14} /> Save view</button>
                {!view.builtin && custom.some((c) => c.name === view.name) && (
                  <button onClick={() => removeView(view.name)} className="rounded-full px-3 py-1.5 text-small text-[var(--ink-muted)] hover:text-[var(--down)]">Delete</button>
                )}
                <label className="flex items-center gap-1.5 text-small text-[var(--ink-secondary)]">
                  <input type="checkbox" checked={greeksOn} className="accent-[var(--accent)]"
                    onChange={() => patch({ cols: greeksOn ? view.cols.filter((c) => !GREEKS.includes(c)) : [...view.cols.filter((c) => !GREEKS.includes(c)), ...GREEKS] })} /> Greeks
                </label>
                <label className="flex items-center gap-1.5 text-small text-[var(--ink-secondary)]">
                  <input type="checkbox" checked={view.bars} className="accent-[var(--accent)]" onChange={() => patch({ bars: !view.bars })} /> OI bars
                </label>
                <div className="relative">
                  <button onClick={() => setColsOpen((v) => !v)} aria-expanded={colsOpen} className="btn-ghost px-3 py-1.5 text-small"><Icon name="sliders" size={14} /> Columns</button>
                  {colsOpen && (
                    <div className="absolute right-0 top-[calc(100%+6px)] z-20 w-60 rounded-[var(--radius)] border border-[var(--hairline-strong)] bg-[var(--surface-1)] p-2 shadow-[var(--lift-3)]">
                      {(Object.keys(COLUMNS) as ColKey[]).map((c) => (
                        <label key={c} title={COLUMNS[c].help} className="flex cursor-pointer items-center gap-2 rounded-[8px] px-2 py-1.5 text-small hover:bg-[var(--surface-3)]">
                          <input type="checkbox" checked={view.cols.includes(c)} onChange={() => toggleCol(c)} className="accent-[var(--accent)]" />
                          {COLUMNS[c].label}
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {tab === "chain" && (
            <>
              <div className="mt-4"><SignalFilter chain={data} selected={view.signals} mode={view.mode} onToggle={toggleSignal} onMode={(m) => patch({ mode: m })} /></div>
              <Panel className="mt-4 overflow-hidden">
                <SmartTable chain={data} rows={rows} cols={view.cols} bars={view.bars} />
              </Panel>
              <p className={clsx("mt-3 text-caption text-[var(--ink-faint)]")}>
                {data.note} {data.gex_note} OI change is {data.change_basis}. Research, not advice; orders are paper only.
              </p>
            </>
          )}
          {tab === "charts" && <div className="mt-5"><SmartCharts chain={data} /></div>}
          {tab === "setups" && <div className="mt-5"><Setups chain={data} /></div>}
        </>
      )}
    </div>
  );
}
