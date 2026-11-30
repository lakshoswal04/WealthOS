"use client";

import clsx from "clsx";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { BacktestView } from "@/components/strategy/backtest-view";
import { DeployDialog, DeploymentPanel } from "@/components/strategy/deploy";
import { RuleEditor } from "@/components/strategy/rule-editor";
import { Icon, Segmented } from "@/components/trade/primitives";
import {
  strategies, type Deployment, type SavedStrategy, type StrategyBacktest, type StrategyRules, type StrategySpec,
} from "@/lib/trade-api";

const EXAMPLES = [
  "Buy RELIANCE, INFY and TCS when RSI is below 30 and the price is above the 200-day average. Sell when RSI goes above 55, stop loss 6%, or after 15 days.",
  "Buy banking stocks that break out to a new 20-day high with volume above average. Target 10%, stop 5%, 20% per trade, at most 4 positions.",
  "Golden cross on NIFTY 100 stocks; sell on a death cross or a 10% stop.",
];

/** Describe a strategy, check the rules it becomes, test it, save it, and deploy it on paper. */
export function StrategyBuilder({ saved, initialPrompt }: { saved?: SavedStrategy; initialPrompt?: string }) {
  const router = useRouter();
  const [text, setText] = useState(saved?.description ?? initialPrompt ?? "");
  const [spec, setSpec] = useState<StrategySpec | null>(saved?.spec ?? null);
  const [rules, setRules] = useState<StrategyRules | null>(saved?.rules ?? null);
  const [specError, setSpecError] = useState<string | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [source, setSource] = useState<"ai" | "rules" | null>(null);
  const [drafting, setDrafting] = useState(false);
  const [years, setYears] = useState<"1" | "2" | "5">("2");
  const [result, setResult] = useState<StrategyBacktest | null>(null);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [row, setRow] = useState<SavedStrategy | null>(saved ?? null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deployment, setDeployment] = useState<Deployment | null>(null);
  const [deployOpen, setDeployOpen] = useState(false);
  const firstValidate = useRef(true);

  useEffect(() => {
    if (saved?.deployment) strategies.deployment(saved.deployment.id).then(setDeployment).catch(() => {});
  }, [saved?.deployment]);

  const runTest = useCallback(async (s: StrategySpec, y: "1" | "2" | "5") => {
    setTesting(true); setError(null);
    try { setResult(await strategies.backtest(s, Number(y) as 1 | 2 | 5)); }
    catch (e) { setResult(null); setError((e as Error).message); }
    finally { setTesting(false); }
  }, []);

  // A saved strategy opens with its test already run.
  useEffect(() => { if (saved?.spec) void runTest(saved.spec, "2"); }, [saved?.spec, runTest]);

  // Re-read edited rules into plain English (and catch mistakes) as they change.
  useEffect(() => {
    if (!spec) return;
    if (firstValidate.current) { firstValidate.current = false; if (rules) return; }
    const id = window.setTimeout(() => {
      strategies.validate(spec).then((r) => { setRules(r.rules); setSpecError(null); })
        .catch((e: Error) => setSpecError(e.message));
    }, 400);
    return () => window.clearTimeout(id);
  }, [spec]); // eslint-disable-line react-hooks/exhaustive-deps

  async function draft() {
    setDrafting(true); setError(null);
    try {
      const r = await strategies.parse(text);
      firstValidate.current = true;
      setSpec(r.spec); setRules(r.rules); setNotes(r.notes); setSource(r.source); setDirty(true); setSpecError(null);
      void runTest(r.spec, years);
    } catch (e) { setError((e as Error).message); }
    finally { setDrafting(false); }
  }

  async function save(): Promise<SavedStrategy | null> {
    if (!spec) return null;
    setSaving(true); setError(null);
    try {
      const next = row ? await strategies.update(row.id, spec, text || null) : await strategies.create(spec, text || null);
      setRow(next); setDirty(false);
      if (!row) router.replace(`/strategies/${next.id}`);
      return next;
    } catch (e) { setError((e as Error).message); return null; }
    finally { setSaving(false); }
  }

  async function openDeploy() {
    const target = !row || dirty ? await save() : row;
    if (target) setDeployOpen(true);
  }

  const editSpec = (s: StrategySpec) => { setSpec(s); setDirty(true); };
  const live = deployment && deployment.status !== "stopped";

  return (
    <div className="space-y-6">
      {deployment && <DeploymentPanel deployment={deployment} onChange={setDeployment} />}

      <section className="glass rounded-[var(--radius-lg)] p-5">
        <label htmlFor="strategy-text" className="flex items-center gap-2 text-small font-semibold text-[var(--ink-secondary)]">
          <span className="icon-tile h-7 w-7 !rounded-[8px]"><Icon name="sparkle" size={13} /></span>
          Describe your strategy in your own words
        </label>
        <textarea id="strategy-text" value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={2000}
          placeholder="What to buy, when to buy it, when to sell, and how much per trade…"
          className="mt-3 w-full resize-y rounded-[12px] border border-[var(--hairline-strong)] bg-[var(--surface-2)] px-4 py-3 text-body-lg leading-relaxed focus:border-[rgb(52_211_153/0.5)] focus:outline-none" />
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button onClick={draft} disabled={drafting || text.trim().length < 8} className="btn-glow px-4 py-2 text-small disabled:opacity-50">
            {drafting ? "Reading it…" : spec ? "Redraft the rules" : "Draft the rules"} <span className="arrow">→</span>
          </button>
          {!spec && EXAMPLES.map((ex, i) => (
            <button key={i} onClick={() => setText(ex)} className="rounded-full border border-[var(--hairline)] px-3 py-1.5 text-caption text-[var(--ink-secondary)] hover:border-[rgb(52_211_153/0.35)] hover:text-[var(--ink-primary)]">
              Example {i + 1}
            </button>
          ))}
          {source && <span className="ml-auto text-caption text-[var(--ink-muted)]">Read by {source === "ai" ? "the AI" : "the rule reader"}; check every rule below.</span>}
        </div>
        {notes.map((n) => <p key={n} className="mt-2 text-small text-[var(--warning-ink)]">{n}</p>)}
        {error && !spec && <p className="mt-2 text-small text-[var(--down)]">{error}</p>}
      </section>

      {spec && (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] [&>*]:min-w-0">
          <section className="glass rounded-[var(--radius-lg)] p-5">
            <h2 className="text-h3 font-semibold">The rules</h2>
            {rules && (
              <div className="mt-3 rounded-[12px] border border-[rgb(52_211_153/0.25)] bg-[var(--accent-wash)] p-4 text-small leading-relaxed">
                <p><span className="text-[var(--ink-muted)]">Stocks:</span> {rules.universe}</p>
                <p className="mt-1 font-medium">{rules.entry}</p>
                <ul className="mt-1 list-disc pl-5">{rules.exits.map((x) => <li key={x}>{x}</li>)}</ul>
                <p className="mt-1">{rules.sizing}</p>
                <p className="mt-1 text-[var(--ink-muted)]">{rules.timeframe}</p>
              </div>
            )}
            {specError && <p className="mt-3 text-small text-[var(--down)]">{specError}</p>}
            <div className="mt-5"><RuleEditor spec={spec} onChange={editSpec} /></div>
          </section>

          <section className="glass h-fit rounded-[var(--radius-lg)] p-5 lg:sticky lg:top-24">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-h3 font-semibold">Backtest</h2>
              <div className="flex items-center gap-2">
                <Segmented size="sm" value={years} onChange={setYears}
                  options={[{ value: "1", label: "1 yr" }, { value: "2", label: "2 yrs" }, { value: "5", label: "5 yrs" }]} />
                <button onClick={() => runTest(spec, years)} disabled={testing || !!specError} className="btn-ghost px-3.5 py-1.5 text-small disabled:opacity-50">
                  <Icon name="play" size={14} /> {testing ? "Testing…" : "Run test"}
                </button>
              </div>
            </div>
            <div className={clsx("mt-4 transition-opacity", testing && "opacity-50")}>
              {result ? <BacktestView result={result} /> : testing ? <div className="shimmer h-64 rounded-[12px]" />
                : <p className="py-10 text-center text-small text-[var(--ink-muted)]">Run a test to see how these rules did on past NSE prices.</p>}
              {error && spec && <p className="mt-3 text-small text-[var(--down)]">{error}</p>}
            </div>
          </section>
        </div>
      )}

      {spec && (
        <div className="sticky bottom-20 z-20 flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-lg)] border border-[var(--hairline-strong)] bg-[rgb(11_16_14/0.97)] px-5 py-3 shadow-[var(--lift-3)] backdrop-blur-xl lg:bottom-10">
          <span className="text-small text-[var(--ink-muted)]">
            {row ? (dirty ? "Unsaved changes" : "Saved in My strategies") : "Not saved yet"}
            {live && " · deployed rules stay as they were when deployed"}
          </span>
          <div className="flex gap-2">
            <button onClick={save} disabled={saving || !!specError || (!!row && !dirty)} className="btn-ghost px-4 py-2 text-small disabled:opacity-50">
              {saving ? "Saving…" : row ? "Save changes" : "Save strategy"}
            </button>
            <button onClick={openDeploy} disabled={saving || !!specError || !!live} className="btn-glow px-4 py-2 text-small disabled:opacity-50">
              <Icon name="bolt" size={14} /> {live ? "Deployed" : "Deploy on paper"}
            </button>
          </div>
        </div>
      )}

      {row && <DeployDialog strategyId={row.id} open={deployOpen} onClose={() => setDeployOpen(false)} onDeployed={setDeployment} />}
    </div>
  );
}
