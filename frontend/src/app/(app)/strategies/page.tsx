"use client";

import clsx from "clsx";
import Link from "next/link";
import { TradeHead } from "@/components/trade/app-shell";
import { Icon, Loading } from "@/components/trade/primitives";
import { useApi } from "@/lib/auth";
import { tone } from "@/lib/tfmt";
import { strategies, type Deployment, type SavedStrategy } from "@/lib/trade-api";

const pct = (v: number | null | undefined) => (v === null || v === undefined ? "—" : `${v > 0 ? "+" : ""}${v.toFixed(1)}%`);
const inr = (v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`;

/** My strategies: what is running on paper, and the saved library. */
export default function StrategiesPage() {
  const list = useApi(() => strategies.list(), []);
  const deps = useApi(() => strategies.deployments(), []);
  const active = (deps.data?.deployments ?? []).filter((d) => d.status !== "stopped");
  const rows = list.data?.strategies ?? [];

  return (
    <div className="mx-auto max-w-[1300px]">
      <TradeHead title="My *strategies*"
        lede="Rules you wrote, tested on real NSE prices. Deploy one and it trades on paper after every close."
        aside={<Link href="/strategies/new" className="btn-glow px-5 py-2.5 text-body"><Icon name="plus" size={16} /> New strategy</Link>} />

      {active.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-3 text-small font-semibold uppercase tracking-[0.12em] text-[var(--ink-muted)]">Running on paper</h2>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{active.map((d) => <DeploymentCard key={d.id} d={d} />)}</div>
        </section>
      )}

      <h2 className="mb-3 text-small font-semibold uppercase tracking-[0.12em] text-[var(--ink-muted)]">Saved</h2>
      {list.loading ? <Loading /> : rows.length === 0 ? (
        <div className="glass rounded-[var(--radius-lg)] p-10 text-center">
          <span className="icon-tile mx-auto h-12 w-12 !rounded-[14px]"><Icon name="flask" size={20} /></span>
          <h3 className="mt-4 text-h3 font-semibold">No strategies yet</h3>
          <p className="mx-auto mt-2 max-w-md text-body text-[var(--ink-secondary)]">
            Describe one in a sentence, for example “buy IT stocks when RSI drops below 30, sell at +8% or after two weeks”.
          </p>
          <Link href="/strategies/new" className="btn-glow mt-6 px-5 py-2.5 text-body">Open the builder <span className="arrow">→</span></Link>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{rows.map((s) => <StrategyCard key={s.id} s={s} />)}</div>
      )}
    </div>
  );
}

function StrategyCard({ s }: { s: SavedStrategy }) {
  const bt = s.last_backtest;
  return (
    <Link href={`/strategies/${s.id}`} className="glass glow-border group flex flex-col rounded-[var(--radius-lg)] p-5 transition-transform hover:-translate-y-0.5">
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-body-lg font-semibold">{s.name}</h3>
        {s.deployment && (
          <span className={clsx("shrink-0 rounded-full px-2 py-0.5 text-caption capitalize",
            s.deployment.status === "running" ? "bg-[var(--accent-wash)] text-[var(--accent-bright)]" : "bg-[var(--surface-3)] text-[var(--ink-secondary)]")}>
            {s.deployment.status}
          </span>
        )}
      </div>
      <p className="mt-1 text-caption text-[var(--ink-muted)]">{s.rules.universe}</p>
      <p className="mt-3 line-clamp-2 text-small leading-relaxed text-[var(--ink-secondary)]">{s.rules.entry}</p>
      <div className="mt-auto grid grid-cols-3 gap-2 border-t border-[var(--hairline)] pt-3 text-small">
        {bt?.available ? (
          <>
            <div><div className="text-caption text-[var(--ink-muted)]">2-yr return</div><div className={clsx("tabular font-medium", tone(bt.total_return_pct ?? 0))}>{pct(bt.total_return_pct)}</div></div>
            <div><div className="text-caption text-[var(--ink-muted)]">Held equally</div><div className="tabular font-medium">{pct(bt.benchmark_return_pct)}</div></div>
            <div><div className="text-caption text-[var(--ink-muted)]">Trades</div><div className="tabular font-medium">{bt.trades ?? "—"}</div></div>
          </>
        ) : <p className="col-span-3 text-caption text-[var(--ink-muted)]">{bt?.reason ?? "Not tested yet."}</p>}
      </div>
    </Link>
  );
}

function DeploymentCard({ d }: { d: Deployment }) {
  return (
    <Link href={`/strategies/${d.strategy_id}`} className="glass glow-border block rounded-[var(--radius-lg)] p-5">
      <div className="flex items-center gap-2">
        <span className={clsx("h-2 w-2 rounded-full", d.status === "running" ? "bg-[var(--up)] shadow-[0_0_8px_var(--up)]" : "bg-[var(--warning)]")} />
        <h3 className="text-body-lg font-semibold">{d.strategy_name}</h3>
        <span className="ml-auto text-caption capitalize text-[var(--ink-muted)]">{d.status}</span>
      </div>
      <div className="mt-3 flex items-baseline gap-3">
        <span className="tabular text-[26px] font-semibold">{inr(d.value)}</span>
        <span className={clsx("tabular text-small", tone(d.pnl))}>{d.pnl >= 0 ? "+" : ""}{inr(d.pnl)} ({d.pnl_pct?.toFixed(2)}%)</span>
      </div>
      <p className="mt-1 text-caption text-[var(--ink-muted)]">{d.positions.length} open · last run {d.last_run_on ?? "pending"}</p>
    </Link>
  );
}
