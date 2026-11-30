"use client";

import Link from "next/link";
import { Wordmark } from "@/components/marketing/chrome";
import { StaticGlobe } from "@/components/three/globe";

/** Sign-in and sign-up: one centred card, nothing to distract from it. */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative isolate flex min-h-screen flex-col items-center overflow-x-clip px-5 py-8">
      <div aria-hidden="true" className="grid-bg absolute inset-0 -z-10" />
      <div aria-hidden="true" className="glow-orb absolute left-1/2 top-24 -z-10 h-[420px] w-[620px] -translate-x-1/2" />

      <div className="flex w-full max-w-[1100px] items-center justify-between">
        <Link href="/"><Wordmark className="text-[20px]" /></Link>
        <Link href="/" className="text-small text-[var(--ink-muted)] hover:text-[var(--ink-primary)]">← Back to the site</Link>
      </div>

      <main className="flex w-full flex-1 flex-col items-center justify-center py-10">
        <div aria-hidden="true" className="mb-[-28px] w-[72px] opacity-80"><StaticGlobe /></div>
        <div className="glass glow-border w-full max-w-md rounded-[var(--radius-lg)] p-7 sm:p-9">{children}</div>
        <dl className="mt-8 grid w-full max-w-md grid-cols-3 gap-4 text-center">
          {[["24 yrs", "NSE history"], ["2013–26", "walk-forward tested"], ["₹10L", "paper money"]].map(([v, l]) => (
            <div key={l}>
              <dt className="sr-only">{l}</dt>
              <dd className="tabular text-[18px] font-semibold text-[var(--accent-bright)]">{v}</dd>
              <dd className="mt-0.5 text-caption text-[var(--ink-muted)]">{l}</dd>
            </div>
          ))}
        </dl>
      </main>

      <p className="text-caption text-[var(--ink-faint)]">Paper trading only · research signals, not investment advice</p>
    </div>
  );
}
