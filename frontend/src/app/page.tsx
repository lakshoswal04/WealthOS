"use client";

import clsx from "clsx";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { SiteFooter, SiteNav } from "@/components/marketing/chrome";
import { LiveTerminal } from "@/components/marketing/live-terminal";
import { AutopilotPreview, ChatPreview, Illustrative, MarketsPreview } from "@/components/marketing/previews";
import { StaticGlobe } from "@/components/three/globe";
import { useApi, useAuth } from "@/lib/auth";
import { signals } from "@/lib/trade-api";
import { useCountUp } from "@/lib/use-count-up";
import { useInView } from "@/lib/use-in-view";
import { useTilt } from "@/lib/use-tilt";

const Globe = dynamic(() => import("@/components/three/globe"), {
  ssr: false,
  loading: () => <StaticGlobe className="opacity-40" />,
});

/* The track record quotes the swing models' out-of-sample results from the
   pipeline reports at runtime; the fallbacks are the same measured values. */
const FALLBACK = { ic: 0.033, t: 3.7, hit: 0.511, cagr: 0.254, ew: 0.176, dsr: 0.99, coverage: 0.803 };

export default function LandingPage() {
  const { user } = useAuth();
  const reports = useApi(() => signals.reports().catch(() => null), []);
  const card = reports.data?.swing_model_card;
  const ranker = reports.data?.swing_ranker;
  const m = {
    ic: card?.signal?.mean_ic ?? FALLBACK.ic,
    t: card?.signal?.t_stat ?? FALLBACK.t,
    hit: card?.hit_rate?.relative ?? FALLBACK.hit,
    cagr: card?.backtest?.cagr ?? FALLBACK.cagr,
    ew: card?.equal_weight?.cagr ?? FALLBACK.ew,
    dsr: ranker?.models?.ensemble?.deflated_sharpe?.dsr ?? FALLBACK.dsr,
    coverage: ranker?.intervals?.oos_coverage_calibrated ?? FALLBACK.coverage,
  };
  const start = user ? "/home" : "/register";

  return (
    <>
      <SiteNav />
      <main className="landing-page overflow-x-clip">
        {/* ───────────────── split hero ───────────────── */}
        <section className="relative isolate">
          <div aria-hidden="true" className="grid-bg absolute inset-0 -z-10" />
          <div aria-hidden="true" className="glow-orb absolute -left-40 -top-40 -z-10 h-[620px] w-[620px]" />
          <div className="mx-auto grid w-full max-w-[1320px] items-center gap-12 px-5 pb-20 pt-32 sm:px-8 lg:grid-cols-[1fr_minmax(0,560px)] lg:gap-16 lg:pt-40 [&>*]:min-w-0">
            <div data-stagger>
              <div className="flex items-center gap-3 text-small font-medium text-[var(--ink-secondary)]">
                <span className="h-px w-8 bg-[var(--accent-bright)]" /> Paper trading on NSE, explained
              </div>
              <h1 className="display mt-6 text-[clamp(2.8rem,5.6vw,5.2rem)] leading-[1.0]">
                Trade on paper with models that <em>show their work.</em>
              </h1>
              <p className="mt-6 max-w-[34rem] text-[18px] leading-relaxed text-[var(--ink-secondary)]">
                WealthOS ranks the NIFTY 100 every evening with models tested since 2013, gives each pick a range instead of a
                promise, and lets you trade it with ₹10 lakh of virtual money. Ask the AI anything; every figure it quotes is checked.
              </p>
              <div className="mt-9 flex flex-wrap items-center gap-3">
                <Link href={start} className="btn-glow px-6 py-3.5 text-body-lg">
                  {user ? "Open WealthOS" : "Get started"} <span className="arrow">→</span>
                </Link>
                <Link href="#product" className="btn-ghost px-6 py-3.5 text-body-lg">See what&apos;s inside</Link>
              </div>
              <dl className="mt-10 grid max-w-md grid-cols-3 gap-6 border-t border-[var(--hairline)] pt-6">
                <HeroStat to={24} suffix=" yrs" label="NSE history" />
                <HeroStat to={m.hit * 100} decimals={1} suffix="%" label="hit rate, out of sample" />
                <HeroStat to={24} label="AI tools on real data" />
              </dl>
            </div>
            <div className="rise [animation-delay:200ms]">
              <LiveTerminal />
            </div>
          </div>
        </section>

        {/* ───────────────── product bento ───────────────── */}
        <section id="product" className="mx-auto w-full max-w-[1320px] scroll-mt-20 px-5 py-24 sm:px-8">
          <Reveal className="flex flex-wrap items-end justify-between gap-6">
            <h2 className="display max-w-2xl text-[clamp(2.2rem,4vw,3.4rem)] leading-[1.04]">One desk for the <em>whole trade.</em></h2>
            <p className="max-w-sm text-body-lg text-[var(--ink-secondary)]">From the idea to the order to the review, on real NSE prices, without risking a rupee.</p>
          </Reveal>
          <div className="mt-12 grid gap-4 lg:grid-cols-6 [&>*]:min-w-0">
            <Cell className="lg:col-span-4 lg:row-span-2" icon="M12 3c.5 4 2.5 6.5 7 7-4.5.5-6.5 3-7 7-.5-4-2.5-6.5-7-7 4.5-.5 6.5-3 7-7z"
              title="An AI that shows its working"
              body="Ask in plain words, in English or Hindi. It calls WealthOS's own tools for every number, plans things like “invest ₹50,000 across sectors”, and never places an order without your yes.">
              <div className="mt-6"><ChatPreview /></div>
            </Cell>
            <Cell className="lg:col-span-2" icon="M13 2 4 14h7l-1 8 9-12h-7z" title="Autopilot"
              body="Give it a paper budget. Each week, after the close, it rebuilds a basket from the model picks, sized to your risk and the regime, and writes down why.">
              <div className="mt-6"><AutopilotPreview /></div>
            </Cell>
            <Cell className="lg:col-span-2" icon="M4 19V9M10 19V5M16 19v-7M22 19H2" title="Chart terminal"
              body="Candles, indicators, model overlays and one-tap paper orders, with the AI beside the chart." />
            <Cell className="lg:col-span-4" icon="m12 3 9 5-9 5-9-5zM3 13l9 5 9-5" title="Options and F&O"
              body="Option chains, open interest, unusual activity and strategy payoffs. Live chains with your own Upstox account.">
              <div className="mt-6"><MarketsPreview /></div>
            </Cell>
            <Cell className="lg:col-span-2" icon="M9 3h6M10 3v6L4 19a1 1 0 0 0 1 2h14a1 1 0 0 0 1-2l-6-10V3" title="Research you can open"
              body="Every model's training evidence, the data fixes and the honest failures, in the Swing Lab and Model Lab.">
              <ul className="mt-6 space-y-2">
                {["Ranking carries information (IC above zero)", "Beats plain momentum", "Beats equal-weight after costs", "Drawdown within 1.2× equal-weight"].map((c) => (
                  <li key={c} className="flex items-center gap-2.5 rounded-[10px] border border-[var(--hairline)] px-3 py-2 text-small text-[var(--ink-secondary)]">
                    <span className="text-[var(--accent-bright)]">✓</span>{c}
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-caption text-[var(--ink-faint)]">The deployment gates the swing ensemble passed.</p>
            </Cell>
          </div>
          <Illustrative className="mt-3 block text-right" />
        </section>

        {/* ───────────────── how a pick is made ───────────────── */}
        <PickStory m={m} />

        {/* ───────────────── build your own ───────────────── */}
        <BuildYourOwn start={user ? "/strategies/new" : "/register"} />

        {/* ───────────────── track record ───────────────── */}
        <section id="record" className="mx-auto w-full max-w-[1320px] scroll-mt-20 px-5 py-24 sm:px-8">
          <div className="grid gap-12 lg:grid-cols-[0.8fr_1.2fr] [&>*]:min-w-0">
            <Reveal>
              <div className="text-small font-medium text-[var(--accent-bright)]">Track record</div>
              <h2 className="display mt-4 text-[clamp(2rem,3.6vw,3rem)] leading-[1.05]">Measured on years the models <em>never saw.</em></h2>
              <p className="mt-5 text-body-lg leading-relaxed text-[var(--ink-secondary)]">
                Walk-forward from 2013 to 2026, after Indian delivery costs. Returns are flattered by survivorship (the
                universe is today&apos;s NIFTY 100), so judge the margin over equal-weight, not the headline.
              </p>
            </Reveal>
            <Reveal>
              <table className="w-full text-left">
                <caption className="sr-only">Out-of-sample results of the swing models</caption>
                <tbody className="divide-y divide-[var(--hairline)]">
                  {[
                    ["Rank IC, out of sample", m.ic.toFixed(3), `t = ${m.t.toFixed(1)}; above zero means the ranking carries information`],
                    ["Stocks on the right side", `${(m.hit * 100).toFixed(1)}%`, "51% is a real edge over 50% at this scale"],
                    ["Top-10 book, a year", `${(m.cagr * 100).toFixed(1)}%`, `against ${(m.ew * 100).toFixed(1)}% for equal-weight`],
                    ["Inside the 80% range", `${(m.coverage * 100).toFixed(0)}%`, "of outcomes, so the ranges are calibrated"],
                    ["Deflated Sharpe", `${(m.dsr * 100).toFixed(0)}%`, "chance the result is not luck from trying many models"],
                  ].map(([k, v, s]) => (
                    <tr key={k}>
                      <th scope="row" className="py-4 pr-4 text-body font-medium text-[var(--ink-primary)]">{k}</th>
                      <td className="tabular py-4 pr-4 text-[28px] font-semibold text-[var(--accent-bright)]">{v}</td>
                      <td className="hidden py-4 text-small text-[var(--ink-muted)] sm:table-cell">{s}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Reveal>
          </div>
        </section>

        {/* ───────────────── trust ───────────────── */}
        <section id="trust" className="scroll-mt-20 border-y border-[var(--hairline)] bg-[rgb(255_255_255/0.015)]">
          <div className="mx-auto grid w-full max-w-[1320px] gap-10 px-5 py-20 sm:px-8 lg:grid-cols-3">
            {[
              ["Paper first, always", "Every order, including Autopilot's, is placed on paper at real prices. Nothing reaches a broker or an exchange."],
              ["Your keys stay yours", "Broker keys are encrypted at rest and never shown again. Each person connects their own Upstox account."],
              ["Plain about limits", "Ranges instead of promises, an out-of-sample record on every page, and no claims of guaranteed returns."],
            ].map(([t, b], i) => (
              <Reveal key={t}>
                <div className="tabular text-small text-[var(--ink-faint)]">0{i + 1}</div>
                <div className="mt-3 text-h3 font-semibold">{t}</div>
                <p className="mt-2 text-body leading-relaxed text-[var(--ink-secondary)]">{b}</p>
              </Reveal>
            ))}
          </div>
        </section>

        {/* ───────────────── questions ───────────────── */}
        <Faq />

        {/* ───────────────── closing CTA ───────────────── */}
        <section className="relative overflow-hidden">
          <div className="mx-auto grid w-full max-w-[1320px] items-center gap-10 px-5 py-24 sm:px-8 lg:grid-cols-[1.2fr_0.8fr]">
            <Reveal>
              <h2 className="display text-[clamp(2.4rem,5vw,4.4rem)] leading-[1]">Start trading <em>on paper.</em></h2>
              <p className="mt-5 max-w-xl text-[18px] leading-relaxed text-[var(--ink-secondary)]">
                ₹10 lakh of virtual money, real NSE prices, and models that explain every pick.
              </p>
              <Link href={start} className="btn-glow mt-9 px-7 py-4 text-body-lg">
                {user ? "Open WealthOS" : "Get started"} <span className="arrow">→</span>
              </Link>
            </Reveal>
            <div className="relative mx-auto hidden aspect-square w-full max-w-[380px] lg:block">
              <div aria-hidden="true" className="glow-orb absolute inset-0" />
              <Globe size={380} speed={0.003} />
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}

function Reveal({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useInView<HTMLDivElement>();
  return <div ref={ref} className={`reveal ${className ?? ""}`}>{children}</div>;
}

function HeroStat({ to, label, suffix = "", decimals = 0 }: { to: number; label: string; suffix?: string; decimals?: number }) {
  const [ref, v] = useCountUp<HTMLDivElement>(to);
  return (
    <div ref={ref}>
      <dt className="sr-only">{label}</dt>
      <dd className="tabular text-[26px] font-semibold leading-none">{v.toFixed(decimals)}<span className="text-[var(--ink-muted)]">{suffix}</span></dd>
      <dd className="mt-1.5 text-caption leading-snug text-[var(--ink-muted)]">{label}</dd>
    </div>
  );
}

function Cell({ title, body, icon, children, className }: { title: string; body: string; icon: string; children?: ReactNode; className?: string }) {
  const ref = useTilt<HTMLDivElement>(3);
  return (
    <Reveal className={className}>
      <div ref={ref} className="tilt glass glow-border h-full overflow-hidden rounded-[var(--radius-lg)] p-6">
        <span className="icon-tile h-10 w-10 !rounded-[11px]">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={icon} /></svg>
        </span>
        <h3 className="mt-5 text-h3 font-semibold tracking-[-0.02em]">{title}</h3>
        <p className="mt-2 max-w-xl text-body leading-relaxed text-[var(--ink-secondary)]">{body}</p>
        {children}
      </div>
    </Reveal>
  );
}

/* ───────────────── how a pick is made: sticky visual, scrolling steps ───────────────── */

type Metrics = { ic: number; t: number; hit: number; cagr: number; ew: number; dsr: number; coverage: number };

function PickStory({ m }: { m: Metrics }) {
  const [step, setStep] = useState(0);
  const refs = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) setStep(Number((e.target as HTMLElement).dataset.step));
    }, { rootMargin: "-45% 0px -45% 0px" });
    refs.current.forEach((el) => el && io.observe(el));
    return () => io.disconnect();
  }, []);

  const steps = [
    { t: "24 years of NSE prices", b: "Daily closes for the NIFTY 100 from Yahoo Finance, checked for gaps, splits and survivorship. Only the 60 most-traded names are ranked." },
    { t: "A model that never sees the future", b: "Each year from 2013 is scored by a LightGBM ensemble trained only on the years before it, with Indian trading costs on every trade." },
    { t: "A range, not a promise", b: `Quantile models give each pick an 80% range for the next ten sessions. Out of sample, ${(m.coverage * 100).toFixed(0)}% of outcomes landed inside it.` },
    { t: "A paper trade you can check", b: "Trade a pick yourself, or let Autopilot hold a basket. Every fill is at a real price, on paper, with the reason written down." },
  ];

  return (
    <section id="method" className="relative scroll-mt-20 border-y border-[var(--hairline)] bg-[var(--surface-1)]">
      <div aria-hidden="true" className="grid-bg absolute inset-0" />
      <div className="relative mx-auto grid w-full max-w-[1320px] gap-10 px-5 sm:px-8 lg:grid-cols-2">
        <div className="lg:sticky lg:top-0 lg:flex lg:h-screen lg:items-center">
          <div className="w-full pt-20 lg:pt-0">
            <div className="text-small font-medium text-[var(--accent-bright)]">How a pick is made</div>
            <h2 className="display mt-4 text-[clamp(2rem,3.6vw,3rem)] leading-[1.05]">Four steps, <em>all checkable.</em></h2>
            <div className="glass mt-8 rounded-[var(--radius-lg)] p-6">
              <div className="flex gap-1.5">
                {steps.map((_, i) => <span key={i} className={clsx("h-1 flex-1 rounded-full transition-colors duration-500", i <= step ? "bg-[var(--accent-bright)]" : "bg-[var(--surface-4)]")} />)}
              </div>
              <div key={step} className="fade mt-6 min-h-[150px]">
                <StepVisual step={step} m={m} />
              </div>
            </div>
          </div>
        </div>
        <div className="pb-20 lg:py-[30vh]">
          {steps.map((s, i) => (
            <div key={s.t} ref={(el) => { refs.current[i] = el; }} data-step={i}
              className={clsx("py-10 transition-opacity duration-500 lg:min-h-[44vh]", step === i ? "opacity-100" : "lg:opacity-35")}>
              <div className="tabular text-small text-[var(--accent-bright)]">Step {i + 1}</div>
              <h3 className="mt-2 text-[28px] font-semibold leading-tight tracking-[-0.02em]">{s.t}</h3>
              <p className="mt-3 max-w-lg text-body-lg leading-relaxed text-[var(--ink-secondary)]">{s.b}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function StepVisual({ step, m }: { step: number; m: Metrics }) {
  if (step === 0) {
    const bars = Array.from({ length: 24 }, (_, i) => 30 + ((i * 37) % 55));
    return (
      <div>
        <div className="flex h-24 items-end gap-1">{bars.map((h, i) => <span key={i} className="flex-1 rounded-t-[3px] bg-[var(--accent)] opacity-70" style={{ height: `${h}%` }} />)}</div>
        <div className="mt-3 flex justify-between text-caption text-[var(--ink-muted)]"><span>2002</span><span>60 stocks ranked daily</span><span>2026</span></div>
      </div>
    );
  }
  if (step === 1) {
    return (
      <div className="space-y-1.5">
        {[2013, 2016, 2019, 2022, 2025].map((y) => (
          <div key={y} className="flex items-center gap-2 text-caption">
            <span className="tabular w-10 text-[var(--ink-muted)]">{y}</span>
            <span className="h-3 rounded-l-full bg-[var(--surface-4)]" style={{ width: `${(y - 2010) * 3.5}%` }} />
            <span className="h-3 w-[10%] rounded-r-full bg-[var(--accent-bright)] shadow-[0_0_10px_rgb(16_185_129/0.6)]" />
          </div>
        ))}
        <div className="pt-2 text-caption text-[var(--ink-muted)]">Grey: trained on · green: tested on · rank IC {m.ic.toFixed(3)} (t = {m.t.toFixed(1)})</div>
      </div>
    );
  }
  if (step === 2) {
    return (
      <div className="pt-4">
        <div className="relative h-3 rounded-full bg-[var(--surface-3)]">
          <span className="absolute inset-y-0 left-[20%] right-[24%] rounded-full bg-[var(--accent)] shadow-[0_0_14px_rgb(16_185_129/0.6)]" />
          <span className="absolute -top-1.5 left-[46%] h-6 w-1 rounded bg-white" />
        </div>
        <div className="mt-3 flex justify-between text-small tabular"><span className="text-[var(--down)]">−5.1%</span><span className="text-[var(--ink-muted)]">likely</span><span className="text-[var(--up)]">+7.4%</span></div>
        <div className="mt-4 text-caption text-[var(--ink-muted)]">{(m.coverage * 100).toFixed(0)}% of real outcomes landed inside the 80% range</div>
      </div>
    );
  }
  return (
    <div className="rounded-[var(--radius)] border border-[var(--hairline)] p-4">
      <div className="flex items-center justify-between text-small"><span className="font-semibold">BUY 12 ICICIBANK</span><span className="rounded-full bg-[rgb(245_158_11/0.12)] px-2 py-0.5 text-caption text-[var(--warning-ink)]">Paper</span></div>
      <div className="mt-2 text-caption text-[var(--ink-muted)]">Ranked 1 of 60 · stop and target from forecast volatility</div>
      <div className="mt-3 text-caption text-[var(--ink-secondary)]">“Top of the ranking on 1-month return vs its sector; regime normal, so 80% of the budget is invested.”</div>
    </div>
  );
}

/* ───────────────── build your own strategy ───────────────── */

function BuildYourOwn({ start }: { start: string }) {
  const steps = [
    ["Say it in a sentence", "“Buy IT stocks when RSI drops below 30 and the price is above the 200-day average; sell at +8%, a 5% stop, or after 15 days.”"],
    ["Check the rules", "WealthOS turns the sentence into rules you can read and edit: every condition, exit and position size, in plain English."],
    ["Test it honestly", "On 1, 2 or 5 years of NSE prices, filled at the next open, with fees and slippage, against simply holding the same stocks."],
    ["Run it on paper", "Confirm the capital and it trades after every close on your paper account, with each order's reason logged. Pause or stop it any time."],
  ];
  return (
    <section id="build" className="mx-auto w-full max-w-[1320px] scroll-mt-20 px-5 py-24 sm:px-8">
      <div className="grid gap-12 lg:grid-cols-[0.95fr_1.05fr] [&>*]:min-w-0">
        <Reveal>
          <div className="text-small font-medium text-[var(--accent-bright)]">Your own strategies</div>
          <h2 className="display mt-4 text-[clamp(2rem,3.8vw,3.2rem)] leading-[1.05]">An idea in words. <em>A tested strategy</em> in seconds.</h2>
          <ol className="mt-8 space-y-6">
            {steps.map(([t, b], i) => (
              <li key={t} className="flex gap-4">
                <span className="icon-tile h-9 w-9 shrink-0 !rounded-[10px] text-small font-semibold">{i + 1}</span>
                <span><span className="block text-body-lg font-semibold">{t}</span><span className="mt-1 block text-body leading-relaxed text-[var(--ink-secondary)]">{b}</span></span>
              </li>
            ))}
          </ol>
          <Link href={start} className="btn-glow mt-9 px-6 py-3 text-body">Build a strategy <span className="arrow">→</span></Link>
        </Reveal>
        <Reveal>
          <div className="glass glow-border space-y-4 rounded-[var(--radius-lg)] p-5">
            <div className="ml-auto max-w-[88%] rounded-[16px] rounded-br-[4px] bg-[var(--surface-3)] px-4 py-3 text-small leading-relaxed">
              Buy IT stocks when RSI drops below 30 and the price is above the 200-day average. Sell at +8%, a 5% stop, or after 15 days.
            </div>
            <div className="rounded-[14px] border border-[rgb(52_211_153/0.25)] bg-[var(--accent-wash)] p-4 text-small leading-relaxed">
              <div className="text-caption font-semibold uppercase tracking-[0.12em] text-[var(--accent-bright)]">Rules</div>
              <p className="mt-2"><span className="text-[var(--ink-muted)]">Stocks:</span> NIFTY 100 stocks in Information Technology</p>
              <p className="mt-1 font-medium">Buy when RSI(14) is below 30 and Close is above SMA(200)</p>
              <ul className="mt-1 list-disc pl-5 text-[var(--ink-secondary)]">
                <li>Target: sell if it rises 8% above the entry</li><li>Stop: sell if it falls 5% below the entry</li><li>Time limit: sell after 15 sessions</li>
              </ul>
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              {[["Tested", "2 years"], ["Fills", "next open"], ["Costs", "0.1% + 0.05%"]].map(([k, v]) => (
                <div key={k} className="rounded-[12px] border border-[var(--hairline)] p-3"><div className="text-caption text-[var(--ink-muted)]">{k}</div><div className="mt-1 text-small font-semibold">{v}</div></div>
              ))}
            </div>
            <div className="flex items-center justify-between rounded-[14px] border border-[var(--hairline)] px-4 py-3">
              <span className="text-small"><span className="font-semibold">Deploy on paper</span> <span className="text-[var(--ink-muted)]">· ₹1,00,000 · after each close</span></span>
              <span className="rounded-full bg-[rgb(245_158_11/0.12)] px-2.5 py-0.5 text-caption text-[var(--warning-ink)]">Paper</span>
            </div>
          </div>
          <Illustrative className="mt-3 block text-right" />
        </Reveal>
      </div>
    </section>
  );
}

/* ───────────────── questions ───────────────── */

const QUESTIONS: [string, string][] = [
  ["Is this real money?", "No. Every order, yours, Autopilot's and your strategies', is placed on a paper account at real NSE prices. Nothing reaches a broker or an exchange."],
  ["Where do the prices come from?", "Yahoo Finance daily and delayed intraday prices for NSE, about 15 minutes behind. If you connect your own Upstox account, option chains and quotes come from it."],
  ["Do I need to code to build a strategy?", "No. Describe it in a sentence; WealthOS shows the rules it understood, in plain English, and you can change any of them before testing."],
  ["How honest are the backtests?", "Signals are read on a close and filled at the next open, every fill pays fees and slippage, and the indicators' warm-up period is excluded and shown. The universe is today's NIFTY 100, which flatters results, so each test is compared with simply holding the same stocks."],
  ["What does the AI know about me?", "Only your WealthOS data: your paper account, your strategies and any holdings you import. Every figure it quotes comes from a WealthOS calculation and is checked before you see it."],
  ["Can I use WealthOS from Claude or ChatGPT?", "Yes. Create a token in Settings → AI assistants and run the WealthOS MCP server; your assistant can then read the model picks, test strategies and paper trade, asking before any order."],
  ["Is any of this investment advice?", "No. The models and backtests are research signals for learning and paper trading. Personalised investment advice in India requires SEBI registration."],
];

function Faq() {
  return (
    <section id="faq" className="mx-auto w-full max-w-[1320px] scroll-mt-20 px-5 py-24 sm:px-8">
      <div className="grid gap-10 lg:grid-cols-[0.7fr_1.3fr] [&>*]:min-w-0">
        <Reveal>
          <div className="text-small font-medium text-[var(--accent-bright)]">Questions</div>
          <h2 className="display mt-4 text-[clamp(2rem,3.6vw,3rem)] leading-[1.05]">Straight <em>answers.</em></h2>
        </Reveal>
        <Reveal>
          <div className="divide-y divide-[var(--hairline)] border-y border-[var(--hairline)]">
            {QUESTIONS.map(([q, a]) => (
              <details key={q} className="group py-1">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 text-body-lg font-medium [&::-webkit-details-marker]:hidden">
                  {q}
                  <span aria-hidden="true" className="text-[var(--ink-muted)] transition-transform group-open:rotate-45">+</span>
                </summary>
                <p className="pb-5 pr-8 text-body leading-relaxed text-[var(--ink-secondary)]">{a}</p>
              </details>
            ))}
          </div>
        </Reveal>
      </div>
    </section>
  );
}
