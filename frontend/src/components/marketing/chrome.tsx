"use client";

import clsx from "clsx";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Logo } from "@/components/trade/app-shell";
import { useAuth } from "@/lib/auth";

const LINKS: [string, string][] = [
  ["Product", "/#product"],
  ["Strategies", "/#build"],
  ["Models", "/#method"],
  ["Track record", "/#record"],
  ["FAQ", "/#faq"],
];

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={clsx("display inline-flex items-center gap-2 font-bold leading-none", className)}>
      <Logo size={26} />
      <span>Wealth<span className="metal">OS</span></span>
    </span>
  );
}

/** The public site's top bar: brand and links on the left, sign-in on the right. */
export function SiteNav() {
  const { user, loading } = useAuth();
  const [scrolled, setScrolled] = useState(false);
  const [menu, setMenu] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header className={clsx("fixed inset-x-0 top-0 z-50 border-b transition-colors duration-300",
      scrolled || menu ? "border-[var(--hairline)] bg-[rgb(5_8_7/0.82)] backdrop-blur-xl" : "border-transparent")}>
      <div className="mx-auto flex h-16 w-full max-w-[1320px] items-center gap-10 px-5 sm:px-8">
        <Link href="/" className="shrink-0"><Wordmark className="text-[20px]" /></Link>
        <nav className="hidden items-center gap-7 text-small font-medium text-[var(--ink-secondary)] md:flex">
          {LINKS.map(([l, h]) => <Link key={h} href={h} className="transition-colors hover:text-[var(--ink-primary)]">{l}</Link>)}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          {!loading && (user ? (
            <Link href="/home" className="btn-glow px-4 py-2 text-small">Open WealthOS <span className="arrow">→</span></Link>
          ) : (
            <>
              <Link href="/login" className="hidden px-3 py-2 text-small font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] sm:block">Log in</Link>
              <Link href="/register" className="btn-glow px-4 py-2 text-small">Get started <span className="arrow">→</span></Link>
            </>
          ))}
          <button onClick={() => setMenu((v) => !v)} aria-label="Menu" aria-expanded={menu}
            className="rounded-full p-2 text-[var(--ink-secondary)] md:hidden">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
              <path d={menu ? "M6 6l12 12M18 6 6 18" : "M4 7h16M4 12h16M4 17h16"} />
            </svg>
          </button>
        </div>
      </div>
      {menu && (
        <nav className="border-t border-[var(--hairline)] px-5 py-3 md:hidden">
          {[...LINKS, ["Log in", "/login"] as [string, string]].map(([l, h]) => (
            <Link key={h} href={h} onClick={() => setMenu(false)} className="block py-2.5 text-body text-[var(--ink-secondary)]">{l}</Link>
          ))}
        </nav>
      )}
    </header>
  );
}

export function SiteFooter() {
  const cols: [string, [string, string][]][] = [
    ["Product", [["AI chat", "/#product"], ["Strategy builder", "/#build"], ["Autopilot", "/#product"], ["Chart terminal", "/#product"], ["FAQ", "/#faq"]]],
    ["Models", [["How a pick is made", "/#method"], ["Track record", "/#record"], ["Swing Lab", "/analysis/swing-lab"], ["Model Lab", "/analysis/model-lab"]]],
    ["Account", [["Get started", "/register"], ["Log in", "/login"], ["Security", "/#trust"]]],
  ];
  return (
    <footer className="border-t border-[var(--hairline)]">
      <div className="mx-auto w-full max-w-[1320px] px-5 py-14 sm:px-8">
        <div className="flex flex-wrap items-start justify-between gap-10">
          <div className="max-w-xs">
            <Wordmark className="text-[20px]" />
            <p className="mt-4 text-small leading-relaxed text-[var(--ink-muted)]">
              Trained market models, paper trading and an AI that answers with real numbers.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-10 sm:grid-cols-3">
            {cols.map(([title, links]) => (
              <div key={title}>
                <div className="mb-3 text-small font-semibold text-[var(--ink-primary)]">{title}</div>
                <ul className="space-y-2 text-small">
                  {links.map(([label, href]) => <li key={label}><Link href={href} className="text-[var(--ink-muted)] hover:text-[var(--ink-primary)]">{label}</Link></li>)}
                </ul>
              </div>
            ))}
          </div>
        </div>
        <p className="mt-12 border-t border-[var(--hairline)] pt-6 text-caption leading-relaxed text-[var(--ink-faint)]">
          WealthOS is an academic research prototype. Model outputs are research signals for paper trading, not
          investment advice, and past results do not promise future returns. Trading is paper only: no order reaches a
          broker or an exchange. Market data from Yahoo Finance (delayed) and, when you connect it, your own Upstox
          account. Personalised investment advice in India requires SEBI registration.
        </p>
      </div>
    </footer>
  );
}
