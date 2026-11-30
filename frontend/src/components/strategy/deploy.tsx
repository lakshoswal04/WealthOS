"use client";

import clsx from "clsx";
import { useEffect, useState } from "react";
import { Icon, Modal } from "@/components/trade/primitives";
import { tone } from "@/lib/tfmt";
import { strategies, type DeployPreview, type Deployment } from "@/lib/trade-api";

const inr = (v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`;

/** The confirmation card: everything that will happen, before anything does. */
export function DeployDialog({ strategyId, open, onClose, onDeployed }: {
  strategyId: number; open: boolean; onClose: () => void; onDeployed: (d: Deployment) => void;
}) {
  const [capital, setCapital] = useState(100_000);
  const [preview, setPreview] = useState<DeployPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    const id = window.setTimeout(() => {
      strategies.deployPreview(strategyId, capital || 0).then(setPreview).catch((e: Error) => setError(e.message));
    }, 250);
    return () => window.clearTimeout(id);
  }, [open, strategyId, capital]);

  async function confirm() {
    setBusy(true); setError(null);
    try { onDeployed(await strategies.deploy(strategyId, capital)); onClose(); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  const row = (k: string, v: React.ReactNode) => (
    <div className="flex justify-between gap-4 border-b border-[var(--hairline)] py-2.5 text-small last:border-0">
      <span className="text-[var(--ink-muted)]">{k}</span><span className="text-right text-[var(--ink-primary)]">{v}</span>
    </div>
  );

  return (
    <Modal open={open} onClose={onClose} title="Deploy on paper" width={520}>
      <label className="block">
        <span className="mb-1.5 block text-small text-[var(--ink-secondary)]">Paper capital for this strategy</span>
        <input type="number" min={10000} step={10000} value={capital} aria-label="Capital"
          onChange={(e) => setCapital(Number(e.target.value))}
          className="w-full rounded-[10px] border border-[var(--hairline-strong)] bg-[var(--surface-2)] px-3 py-2.5 text-body-lg focus:outline-none" />
      </label>
      {preview && (
        <div className="mt-4">
          <div className="rounded-[14px] border border-[var(--hairline)] px-4 py-1">
            {row("Strategy", preview.strategy.name)}
            {row("Mode", <span className="text-[var(--warning-ink)]">{preview.mode}</span>)}
            {row("Capital", `${inr(preview.capital)} of ${inr(preview.available_cash)} available`)}
            {row("Runs", preview.timeframe)}
            {row("Stocks", preview.universe)}
            {row("Buys", preview.entry.replace(/^Buy when /, ""))}
            {row("Sells", preview.exits.join("; "))}
            {row("Size", `${inr(preview.per_trade_amount)} a trade, at most ${preview.max_positions} open`)}
          </div>
          <ul className="mt-3 space-y-1.5">
            {preview.warnings.map((w) => <li key={w} className="flex gap-2 text-caption leading-relaxed text-[var(--ink-muted)]"><Icon name="lock" size={13} className="mt-0.5 shrink-0" />{w}</li>)}
          </ul>
          {preview.problems.length > 0 && (
            <ul className="mt-3 space-y-1">{preview.problems.map((p) => <li key={p} className="text-small text-[var(--down)]">{p}</li>)}</ul>
          )}
        </div>
      )}
      {error && <p className="mt-3 text-small text-[var(--down)]">{error}</p>}
      <div className="mt-5 flex justify-end gap-2">
        <button onClick={onClose} className="btn-ghost px-4 py-2 text-small">Cancel</button>
        <button onClick={confirm} disabled={busy || !preview?.can_deploy} className="btn-glow px-4 py-2 text-small disabled:opacity-50">
          {busy ? "Deploying…" : "Confirm and deploy on paper"}
        </button>
      </div>
    </Modal>
  );
}

/** A deployment's state: value, positions, recent runs, and its controls. */
export function DeploymentPanel({ deployment, onChange }: { deployment: Deployment; onChange: (d: Deployment) => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const d = deployment;

  async function act(action: "pause" | "resume" | "stop" | "run") {
    if (action === "stop" && !window.confirm("Stop this strategy and sell what it holds on paper?")) return;
    setBusy(action); setMsg(null);
    try {
      if (action === "run") {
        const r = await strategies.runNow(d.id);
        onChange(r.deployment);
        setMsg(r.result.status === "skipped" ? r.result.reason ?? "Nothing new to do." : "Ran on the latest close.");
      } else onChange(await strategies.setStatus(d.id, action));
    } catch (e) { setMsg((e as Error).message); }
    finally { setBusy(null); }
  }

  return (
    <section className="glass glow-border rounded-[var(--radius-lg)] p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className={clsx("h-2 w-2 rounded-full", d.status === "running" ? "bg-[var(--up)] shadow-[0_0_8px_var(--up)]" : d.status === "paused" ? "bg-[var(--warning)]" : "bg-[var(--ink-faint)]")} />
          <h2 className="text-h3 font-semibold">{d.status === "running" ? "Running" : d.status === "paused" ? "Paused" : "Stopped"} on paper</h2>
        </div>
        {d.status !== "stopped" && (
          <div className="flex flex-wrap gap-2">
            <button onClick={() => act("run")} disabled={!!busy || d.status !== "running"} className="btn-ghost px-3.5 py-1.5 text-small disabled:opacity-50">
              <Icon name="refresh" size={14} /> {busy === "run" ? "Running…" : "Run on latest close"}
            </button>
            <button onClick={() => act(d.status === "running" ? "pause" : "resume")} disabled={!!busy} className="btn-ghost px-3.5 py-1.5 text-small">
              {d.status === "running" ? "Pause" : "Resume"}
            </button>
            <button onClick={() => act("stop")} disabled={!!busy} className="rounded-full border border-[rgb(240_82_82/0.4)] px-3.5 py-1.5 text-small text-[var(--critical-ink)] hover:bg-[rgb(240_82_82/0.08)]">
              Stop and sell
            </button>
          </div>
        )}
      </div>
      {msg && <p className="mt-2 text-small text-[var(--ink-secondary)]">{msg}</p>}

      <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ["Value", inr(d.value)], ["P&L", <span key="p" className={tone(d.pnl)}>{d.pnl >= 0 ? "+" : ""}{inr(d.pnl)} ({d.pnl_pct?.toFixed(2)}%)</span>],
          ["Cash", inr(d.cash)], ["Last run", d.last_run_on ?? "waiting for a close"],
        ].map(([k, v]) => (
          <div key={String(k)}><dt className="text-caption text-[var(--ink-muted)]">{k}</dt><dd className="tabular mt-0.5 text-body font-medium">{v}</dd></div>
        ))}
      </dl>

      {d.positions.length > 0 && (
        <table className="mt-5 w-full text-left text-small">
          <thead className="text-caption text-[var(--ink-muted)]"><tr>{["Stock", "Qty", "Bought", "Now", "Return", "Held"].map((h) => <th key={h} className="pb-1.5 font-medium">{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-[var(--hairline)]">
            {d.positions.map((p) => (
              <tr key={p.symbol}>
                <td className="py-2 font-medium">{p.symbol}</td><td className="tabular">{p.quantity}</td>
                <td className="tabular text-[var(--ink-secondary)]">{p.entry_price} · {p.entry_date}</td>
                <td className="tabular">{p.price ?? "—"}</td>
                <td className={clsx("tabular", tone(p.return_pct))}>{p.return_pct === null ? "—" : `${p.return_pct > 0 ? "+" : ""}${p.return_pct}%`}</td>
                <td className="tabular text-[var(--ink-secondary)]">{p.sessions}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h3 className="mt-6 text-small font-semibold text-[var(--ink-secondary)]">Runs</h3>
      {d.runs.length === 0 ? <p className="mt-1 text-small text-[var(--ink-muted)]">It acts after each market close (about 4 pm IST). Nothing has run yet.</p> : (
        <ol className="mt-2 space-y-2">
          {d.runs.map((r) => (
            <li key={r.id} className="rounded-[12px] border border-[var(--hairline)] p-3">
              <div className="flex justify-between text-small"><span className="font-medium">{r.run_on} · {r.mode === "auto" ? "after the close" : "run by you"}</span>
                {r.value !== null && <span className="tabular text-[var(--ink-muted)]">{inr(r.value)}</span>}</div>
              {r.orders.map((o, i) => (
                <div key={i} className="mt-1 text-small"><span className={o.side === "buy" ? "text-[var(--up)]" : "text-[var(--down)]"}>{o.side === "buy" ? "Bought" : "Sold"}</span> {o.quantity} {o.symbol} at {o.price} <span className="text-[var(--ink-muted)]">· {o.reason}</span></div>
              ))}
              {r.notes.map((n, i) => <div key={`n${i}`} className="mt-1 text-caption text-[var(--ink-muted)]">{n}</div>)}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
