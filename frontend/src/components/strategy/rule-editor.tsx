"use client";

import clsx from "clsx";
import { useEffect, useMemo, useState } from "react";
import { Icon } from "@/components/trade/primitives";
import {
  OPERAND_LABELS, OPERAND_NAMES, OPS, OP_LABELS, PERIODIC, market,
  type Condition, type Operand, type OperandName, type StrategySpec,
} from "@/lib/trade-api";

const field = "rounded-[10px] border border-[var(--hairline-strong)] bg-[var(--surface-2)] px-2.5 py-2 text-small text-[var(--ink-primary)] focus:border-[rgb(52_211_153/0.5)] focus:outline-none";

function OperandInput({ value, onChange, label }: { value: Operand; onChange: (o: Operand) => void; label: string }) {
  const hasPeriod = value.name in PERIODIC;
  return (
    <span className="flex items-center gap-1.5">
      <select aria-label={`${label}: indicator`} value={value.name} className={field}
        onChange={(e) => {
          const name = e.target.value as OperandName;
          onChange({ name, period: PERIODIC[name] ?? null, value: name === "number" ? value.value ?? 30 : null });
        }}>
        {OPERAND_NAMES.map((n) => <option key={n} value={n}>{OPERAND_LABELS[n]}</option>)}
      </select>
      {hasPeriod && (
        <input aria-label={`${label}: period`} type="number" min={1} max={260} value={value.period ?? ""} className={clsx(field, "w-[68px]")}
          onChange={(e) => onChange({ ...value, period: e.target.value ? Number(e.target.value) : null })} />
      )}
      {value.name === "number" && (
        <input aria-label={`${label}: value`} type="number" step="any" value={value.value ?? ""} className={clsx(field, "w-[84px]")}
          onChange={(e) => onChange({ ...value, value: e.target.value === "" ? null : Number(e.target.value) })} />
      )}
    </span>
  );
}

function ConditionRow({ c, onChange, onRemove, index, kind }: {
  c: Condition; onChange: (c: Condition) => void; onRemove: () => void; index: number; kind: string;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-[12px] border border-[var(--hairline)] bg-[rgb(255_255_255/0.02)] p-2.5">
      <span className="w-9 shrink-0 text-caption font-semibold uppercase tracking-wide text-[var(--ink-faint)]">{index === 0 ? (kind === "entry" ? "When" : "When") : kind === "entry" ? "and" : "or"}</span>
      <OperandInput label={`${kind} ${index + 1} left`} value={c.left} onChange={(left) => onChange({ ...c, left })} />
      <select aria-label={`${kind} ${index + 1} comparison`} value={c.op} className={field} onChange={(e) => onChange({ ...c, op: e.target.value as Condition["op"] })}>
        {OPS.map((o) => <option key={o} value={o}>{OP_LABELS[o]}</option>)}
      </select>
      <OperandInput label={`${kind} ${index + 1} right`} value={c.right} onChange={(right) => onChange({ ...c, right })} />
      <button type="button" onClick={onRemove} aria-label={`Remove ${kind} condition ${index + 1}`}
        className="ml-auto rounded-full p-1.5 text-[var(--ink-faint)] hover:bg-[var(--surface-3)] hover:text-[var(--down)]">
        <Icon name="x" size={14} />
      </button>
    </div>
  );
}

const NEW_CONDITION: Condition = { left: { name: "rsi", period: 14 }, op: "<", right: { name: "number", value: 30 } };

function NumberField({ label, value, onChange, suffix, min, max }: {
  label: string; value: number | null | undefined; onChange: (v: number | null) => void; suffix?: string; min?: number; max?: number;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-caption text-[var(--ink-muted)]">{label}</span>
      <span className="flex items-center gap-1.5">
        <input type="number" step="any" min={min} max={max} value={value ?? ""} placeholder="off" aria-label={label}
          onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))} className={clsx(field, "w-full")} />
        {suffix && <span className="text-caption text-[var(--ink-muted)]">{suffix}</span>}
      </span>
    </label>
  );
}

/** Every part of a strategy, editable: universe, buy conditions, exits and sizing. */
export function RuleEditor({ spec, onChange }: { spec: StrategySpec; onChange: (s: StrategySpec) => void }) {
  const [sectors, setSectors] = useState<string[]>([]);
  const [symbolsText, setSymbolsText] = useState(spec.universe.symbols.join(", "));
  useEffect(() => { setSymbolsText(spec.universe.symbols.join(", ")); }, [spec.universe.symbols]);
  useEffect(() => {
    market.universe()
      .then((u) => setSectors(Array.from(new Set(u.stocks.map((i) => i.sector).filter(Boolean))).sort()))
      .catch(() => {});
  }, []);

  const set = (patch: Partial<StrategySpec>) => onChange({ ...spec, ...patch });
  const setExit = (patch: Partial<StrategySpec["exit"]>) => set({ exit: { ...spec.exit, ...patch } });
  const sectorOptions = useMemo(() => (spec.universe.sector && !sectors.includes(spec.universe.sector) ? [spec.universe.sector, ...sectors] : sectors), [sectors, spec.universe.sector]);

  return (
    <div className="space-y-6">
      <section>
        <h3 className="mb-2 text-small font-semibold text-[var(--ink-secondary)]">Name</h3>
        <input aria-label="Strategy name" value={spec.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} className={clsx(field, "w-full text-body")} />
      </section>

      <section>
        <h3 className="mb-2 text-small font-semibold text-[var(--ink-secondary)]">Stocks</h3>
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label="Universe" value={spec.universe.kind} className={field}
            onChange={(e) => set({ universe: { ...spec.universe, kind: e.target.value as StrategySpec["universe"]["kind"] } })}>
            <option value="symbols">These stocks</option>
            <option value="sector">A sector</option>
            <option value="nifty100">All NIFTY 100</option>
          </select>
          {spec.universe.kind === "symbols" && (
            <input aria-label="Symbols" value={symbolsText} placeholder="RELIANCE, INFY, TCS" className={clsx(field, "min-w-0 flex-1")}
              onChange={(e) => setSymbolsText(e.target.value)}
              onBlur={() => set({ universe: { ...spec.universe, symbols: symbolsText.split(/[\s,]+/).map((s) => s.trim().toUpperCase()).filter(Boolean) } })} />
          )}
          {spec.universe.kind === "sector" && (
            <select aria-label="Sector" value={spec.universe.sector ?? ""} className={field}
              onChange={(e) => set({ universe: { ...spec.universe, sector: e.target.value } })}>
              <option value="" disabled>Choose a sector</option>
              {sectorOptions.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          )}
        </div>
      </section>

      <section>
        <h3 className="mb-2 text-small font-semibold text-[var(--ink-secondary)]">Buy when all of these are true</h3>
        <div className="space-y-2">
          {spec.entry.map((c, i) => (
            <ConditionRow key={i} index={i} kind="entry" c={c}
              onChange={(nc) => set({ entry: spec.entry.map((x, j) => (j === i ? nc : x)) })}
              onRemove={() => set({ entry: spec.entry.filter((_, j) => j !== i) })} />
          ))}
          {spec.entry.length < 6 && (
            <button type="button" onClick={() => set({ entry: [...spec.entry, NEW_CONDITION] })}
              className="flex items-center gap-1.5 text-small text-[var(--accent-bright)] hover:underline"><Icon name="plus" size={14} /> Add a condition</button>
          )}
        </div>
      </section>

      <section>
        <h3 className="mb-2 text-small font-semibold text-[var(--ink-secondary)]">Sell when any of these happens</h3>
        <div className="grid grid-cols-3 gap-3">
          <NumberField label="Stop below entry" suffix="%" min={0.1} max={50} value={spec.exit.stop_loss_pct} onChange={(v) => setExit({ stop_loss_pct: v })} />
          <NumberField label="Target above entry" suffix="%" min={0.1} max={200} value={spec.exit.take_profit_pct} onChange={(v) => setExit({ take_profit_pct: v })} />
          <NumberField label="Time limit" suffix="sessions" min={1} max={250} value={spec.exit.max_hold_days} onChange={(v) => setExit({ max_hold_days: v === null ? null : Math.round(v) })} />
        </div>
        <div className="mt-3 space-y-2">
          {spec.exit.any.map((c, i) => (
            <ConditionRow key={i} index={i} kind="exit" c={c}
              onChange={(nc) => setExit({ any: spec.exit.any.map((x, j) => (j === i ? nc : x)) })}
              onRemove={() => setExit({ any: spec.exit.any.filter((_, j) => j !== i) })} />
          ))}
          {spec.exit.any.length < 6 && (
            <button type="button" onClick={() => setExit({ any: [...spec.exit.any, { left: { name: "rsi", period: 14 }, op: ">", right: { name: "number", value: 70 } }] })}
              className="flex items-center gap-1.5 text-small text-[var(--accent-bright)] hover:underline"><Icon name="plus" size={14} /> Add a sell condition</button>
          )}
        </div>
      </section>

      <section>
        <h3 className="mb-2 text-small font-semibold text-[var(--ink-secondary)]">Position size</h3>
        <div className="grid grid-cols-2 gap-3">
          <NumberField label="Per trade" suffix="% of the account" min={1} max={100} value={spec.sizing.per_trade_pct}
            onChange={(v) => set({ sizing: { ...spec.sizing, per_trade_pct: v ?? 10 } })} />
          <NumberField label="Open at once (max)" suffix="positions" min={1} max={20} value={spec.sizing.max_positions}
            onChange={(v) => set({ sizing: { ...spec.sizing, max_positions: Math.max(1, Math.round(v ?? 5)) } })} />
        </div>
      </section>
    </div>
  );
}
