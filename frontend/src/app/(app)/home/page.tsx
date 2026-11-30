"use client";

import clsx from "clsx";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState, type ReactNode } from "react";
import { RangeBar } from "@/components/charts/swing";
import { useShell } from "@/components/shell/shell-context";
import { Icon, Loading } from "@/components/trade/primitives";
import { useAuth } from "@/lib/auth";
import { percent } from "@/lib/format";
import { usePoll } from "@/lib/hooks";
import { inr, inrSigned, num, pct, tone } from "@/lib/tfmt";
import { autopilot, research, signals, trade } from "@/lib/trade-api";
import { useTilt } from "@/lib/use-tilt";

export default function TodayPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Today />
    </Suspense>
  );
}

const QUICK = ["Is the market risky right now?", "Explain today's top model pick", "How can I invest ₹50,000 across banking and IT?"];

/** The first screen after sign-in: a briefing on the market, the models and your paper book. */
function Today() {
  const params = useSearchParams();
  const router = useRouter();
  const { user } = useAuth();
  const { openAI } = useShell();
  const [ask, setAsk] = useState("");

  // Old chat links (/home?thread=…, ?prompt=…, ?new=1) now live at /ai.
  useEffect(() => {
    const qs = params.toString();
    if (params.has("thread") || params.has("prompt") || params.has("new")) router.replace(`/ai?${qs}`);
  }, [params, router]);

  const pf = usePoll(() => trade.paperPortfolio(), 120_000, []);
  const ap = usePoll(() => autopilot.status(), 300_000, []);
  const picks = usePoll(() => signals.list(5), 600_000, []);
  const reg = usePoll(() => signals.regime(), 600_000, []);
  const [moverKind, setMoverKind] = useState<"gainers" | "losers">("gainers");
  const movers = usePoll(() => trade.movers(moverKind, 6), 60_000, [moverKind]);
  const news = usePoll(() => research.news(null, 4), 600_000, []);

  const firstName = (user?.full_name || user?.email.split("@")[0] || "").split(" ")[0];
  const now = new Date();
  const h = now.getHours();
  const greeting = h < 5 ? "Working late" : h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
  const r = reg.data;
  const market = movers.data?.market;

  const submit = () => { const t = ask.trim(); if (!t) return; setAsk(""); openAI(t, true); };

  return (
    <div className="space-y-6">
      {/* ── briefing header ── */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-small text-[var(--ink-muted)]">
            {now.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}
          </div>
          <h1 className="display mt-1 text-[clamp(34px,4vw,52px)] leading-none">Today</h1>
          <p className="mt-2 text-body-lg text-[var(--ink-secondary)]">{greeting}{firstName ? `, ${firstName}` : ""}. Here is where things stand.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Chip dot={market?.is_open ? "var(--up)" : "var(--ink-faint)"}>{market?.label ?? "Market"}</Chip>
          {r?.available && <Chip dot={r.state === "stress" ? "var(--down)" : r.state === "calm" ? "var(--up)" : "var(--accent-bright)"}>
            <span className="capitalize">{r.state}</span> regime
          </Chip>}
        </div>
      </div>

      {/* ── ask ── */}
      <form onSubmit={(e) => { e.preventDefault(); submit(); }}
        className="glass flex items-center gap-3 rounded-[var(--radius-lg)] px-4 py-3 transition-shadow focus-within:shadow-[0_0_0_4px_rgb(16_185_129/0.1),0_0_50px_-12px_rgb(16_185_129/0.5)]">
        <span className="icon-tile h-10 w-10 shrink-0 !rounded-[12px]"><Icon name="sparkle" size={18} /></span>
        <input value={ask} onChange={(e) => setAsk(e.target.value)} aria-label="Ask the AI"
          placeholder="Ask about the market, a stock or your paper portfolio…" className="min-w-0 flex-1 bg-transparent text-body-lg focus:outline-none" />
        <button type="submit" disabled={!ask.trim()} className="btn-glow px-4 py-2 text-small disabled:opacity-50">Ask <span className="arrow">→</span></button>
      </form>
      <div className="-mt-2 flex flex-wrap gap-2">
        {QUICK.map((q) => (
          <button key={q} onClick={() => openAI(q, true)}
            className="rounded-full border border-[var(--hairline)] px-3.5 py-1.5 text-small text-[var(--ink-secondary)] transition-colors hover:border-[rgb(52_211_153/0.35)] hover:text-[var(--ink-primary)]">
            {q}
          </button>
        ))}
      </div>

      {/* ── the board ── */}
      <div className="grid gap-4 lg:grid-cols-12 [&>*]:min-w-0">
        <Tile title="Paper portfolio" href="/portfolio" cta="Open portfolio" className="lg:col-span-5">
          {pf.data ? (
            <>
              <div className="tabular text-[40px] font-semibold leading-none tracking-[-0.03em]">{inr(pf.data.total_value, 0)}</div>
              <div className={clsx("mt-2 text-small", tone(pf.data.day_change))}>
                {inrSigned(pf.data.day_change)} today · {inrSigned(pf.data.total_return)} since you started
              </div>
              <dl className="mt-5 grid grid-cols-3 gap-3 border-t border-[var(--hairline)] pt-4 text-small">
                <div><dt className="text-[var(--ink-muted)]">Cash</dt><dd className="tabular font-medium">{inr(pf.data.cash, 0)}</dd></div>
                <div><dt className="text-[var(--ink-muted)]">Holdings</dt><dd className="tabular font-medium">{pf.data.holdings.length}</dd></div>
                <div><dt className="text-[var(--ink-muted)]">Mode</dt><dd className="font-medium text-[var(--warning-ink)]">Paper</dd></div>
              </dl>
            </>
          ) : <Quiet failed={!!pf.failure} />}
        </Tile>

        <Tile title="Market regime" href="/market/model-picks" cta="How it sizes picks" className="lg:col-span-4">
          {r?.available && r.probabilities ? (
            <>
              <div className="text-[30px] font-semibold capitalize leading-none">{r.state}</div>
              <div className="mt-4 flex h-2 gap-0.5 overflow-hidden rounded-full">
                <span style={{ width: `${r.probabilities.calm * 100}%` }} className="bg-[var(--up)]" />
                <span style={{ width: `${r.probabilities.normal * 100}%` }} className="bg-[var(--accent-dim)]" />
                <span style={{ width: `${r.probabilities.stress * 100}%` }} className="bg-[var(--down)]" />
              </div>
              <div className="mt-2 flex justify-between text-caption text-[var(--ink-muted)]">
                <span>Calm {percent(r.probabilities.calm, 0)}</span><span>Normal {percent(r.probabilities.normal, 0)}</span><span>Stress {percent(r.probabilities.stress, 0)}</span>
              </div>
              <p className="mt-3 text-small text-[var(--ink-secondary)]">Models invest {percent(r.base_exposure ?? 0, 0)} of a book at this level · as of {r.as_of}</p>
            </>
          ) : <Quiet failed={!!reg.failure} msg={reg.failure?.message} />}
        </Tile>

        <Tile title="Autopilot" href="/autopilot" cta={ap.data?.settings.enabled ? "See its runs" : "Switch it on"} className="lg:col-span-3">
          {ap.data ? (
            ap.data.settings.enabled || Object.keys(ap.data.settings.sleeve).length ? (
              <>
                <div className="tabular text-[28px] font-semibold leading-none">{inr(ap.data.sleeve_value, 0)}</div>
                <div className="mt-2 text-small text-[var(--ink-muted)]">
                  {ap.data.pnl_pct != null ? `${ap.data.pnl_pct >= 0 ? "+" : ""}${ap.data.pnl_pct.toFixed(2)}% · ` : ""}
                  {ap.data.next_run_in_sessions === 0 ? "rebalances after the close" : `next run in ${ap.data.next_run_in_sessions ?? "?"} sessions`}
                </div>
              </>
            ) : <p className="text-body text-[var(--ink-secondary)]">Off. Let the models run a paper sleeve, with a reason for every trade.</p>
          ) : <Quiet failed={!!ap.failure} />}
        </Tile>

        <Tile title="Top model picks" href="/market/model-picks" cta="All picks" className="lg:col-span-8" flat>
          {picks.data ? (
            <ul className="-mx-2 divide-y divide-[var(--hairline)]">
              {picks.data.picks.map((p) => (
                <li key={p.symbol}>
                  <Link href={`/chart?symbol=${p.symbol}`} className="grid grid-cols-[28px_1fr_auto] items-center gap-3 rounded-[10px] px-2 py-3 hover:bg-[var(--surface-2)] sm:grid-cols-[28px_1.2fr_1fr_auto]">
                    <span className="tabular text-small text-[var(--ink-muted)]">{p.rank}</span>
                    <span className="min-w-0">
                      <span className="block font-semibold">{p.symbol}</span>
                      <span className="block truncate text-caption text-[var(--ink-muted)]">{p.sector} · {p.drivers[0]?.label ?? ""}</span>
                    </span>
                    <span className="hidden sm:block"><RangeBar low={p.range_10d?.low ?? null} mid={p.range_10d?.mid ?? null} high={p.range_10d?.high ?? null} /></span>
                    <Icon name="chevronRight" size={16} className="text-[var(--ink-faint)]" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : <Quiet failed={!!picks.failure} msg={picks.failure?.message} />}
          <p className="mt-2 text-caption text-[var(--ink-faint)]">80% range over the next 10 sessions · research signals, not advice</p>
        </Tile>

        <Tile title="Movers" href="/market" cta="All movers" className="lg:col-span-4" flat
          aside={
            <div className="flex rounded-full border border-[var(--hairline)] p-0.5 text-caption">
              {(["gainers", "losers"] as const).map((k) => (
                <button key={k} onClick={(e) => { e.preventDefault(); setMoverKind(k); }}
                  className={clsx("rounded-full px-2.5 py-0.5 capitalize", moverKind === k ? "bg-[var(--surface-4)] text-[var(--ink-primary)]" : "text-[var(--ink-muted)]")}>{k}</button>
              ))}
            </div>
          }>
          {movers.data ? (
            <ul className="space-y-0.5">
              {movers.data.stocks.slice(0, 6).map((q) => (
                <li key={q.symbol}>
                  <Link href={`/chart?symbol=${q.symbol}`} className="-mx-2 flex items-center justify-between rounded-[10px] px-2 py-2 text-small hover:bg-[var(--surface-2)]">
                    <span className="font-medium">{q.symbol}</span>
                    <span className="flex items-center gap-3">
                      <span className="tabular text-[var(--ink-secondary)]">{num(q.ltp)}</span>
                      <span className={clsx("tabular w-16 text-right", tone(q.change))}>{pct(q.change_pct)}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : <Quiet failed={!!movers.failure} />}
        </Tile>

        <Tile title="In the news" href="/market/news" cta="All news" className="lg:col-span-12" flat>
          {news.data ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {news.data.items.slice(0, 4).map((n) => (
                <a key={n.id} href={n.url} target="_blank" rel="noreferrer"
                  className="rounded-[var(--radius)] border border-[var(--hairline)] p-4 transition-colors hover:border-[rgb(52_211_153/0.3)]">
                  <div className="text-caption font-semibold text-[var(--accent-bright)]">{n.symbol}</div>
                  <div className="mt-1.5 line-clamp-3 text-small leading-snug text-[var(--ink-primary)]">{n.title}</div>
                  <div className="mt-2 text-caption text-[var(--ink-faint)]">{n.publisher ?? ""}</div>
                </a>
              ))}
              {news.data.items.length === 0 && <p className="text-small text-[var(--ink-muted)]">No headlines right now.</p>}
            </div>
          ) : <Quiet failed={!!news.failure} />}
        </Tile>
      </div>
    </div>
  );
}

function Chip({ children, dot }: { children: ReactNode; dot: string }) {
  return (
    <span className="flex items-center gap-2 rounded-full border border-[var(--hairline-strong)] bg-[rgb(255_255_255/0.03)] px-3 py-1.5 text-small text-[var(--ink-secondary)]">
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: dot, boxShadow: `0 0 8px ${dot}` }} />{children}
    </span>
  );
}

function Quiet({ failed, msg }: { failed: boolean; msg?: string }) {
  return <p className="text-body text-[var(--ink-muted)]">{failed ? msg ?? "Unavailable right now." : "Loading…"}</p>;
}

function Tile({ title, href, cta, children, className, aside, flat = false }: {
  title: string; href: string; cta: string; children: ReactNode; className?: string; aside?: ReactNode; flat?: boolean;
}) {
  const ref = useTilt<HTMLElement>(flat ? 0 : 4);
  return (
    <section ref={ref} className={clsx("glass glow-border flex flex-col rounded-[var(--radius-lg)] p-5", !flat && "tilt", className)}>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-small font-semibold uppercase tracking-[0.12em] text-[var(--ink-muted)]">{title}</h2>
        {aside ?? <Link href={href} className="text-small text-[var(--ink-muted)] transition-colors hover:text-[var(--accent-bright)]">{cta} →</Link>}
      </div>
      <div className="flex-1">{children}</div>
      {aside && <Link href={href} className="mt-3 text-small text-[var(--ink-muted)] transition-colors hover:text-[var(--accent-bright)]">{cta} →</Link>}
    </section>
  );
}
