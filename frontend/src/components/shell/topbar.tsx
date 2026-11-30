"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { Logo } from "@/components/trade/app-shell";
import { Icon } from "@/components/trade/primitives";
import { groupFor, pageFor } from "@/lib/nav";
import { AccountMenu } from "./account-menu";
import { useShell } from "./shell-context";

/** Where you are, a search-or-ask box, the paper badge and the AI button. */
export function Topbar() {
  const pathname = usePathname();
  const { openAI, closeAI, ai, setPalette } = useShell();
  const group = groupFor(pathname);
  const page = pageFor(pathname);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "j") { e.preventDefault(); if (ai.open) closeAI(); else openAI(); }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [ai.open, openAI, closeAI]);

  return (
    <header className="sticky top-0 z-30 border-b border-[var(--hairline)] bg-[rgb(5_8_7/0.78)] backdrop-blur-xl">
      <div className="flex h-16 items-center gap-3 px-4 sm:px-8 lg:px-10">
        <Link href="/home" aria-label="WealthOS, Today" className="lg:hidden"><Logo size={28} /></Link>

        <nav aria-label="Breadcrumb" className="hidden min-w-0 items-center gap-2 text-body sm:flex">
          {group && group.pages.length > 1 && (
            <>
              <Link href={group.href} className="text-[var(--ink-muted)] hover:text-[var(--ink-primary)]">{group.label}</Link>
              <Icon name="chevronRight" size={14} className="text-[var(--ink-faint)]" />
            </>
          )}
          <span className="truncate font-medium text-[var(--ink-primary)]">{page?.label ?? group?.label ?? "WealthOS"}</span>
        </nav>

        <button onClick={() => setPalette(true)} aria-label="Search pages and stocks, or ask the AI (⌘K)"
          className="ml-auto flex h-10 min-w-0 items-center gap-2.5 rounded-full border border-[var(--hairline-strong)] bg-[rgb(255_255_255/0.03)] px-3.5 text-small text-[var(--ink-muted)] transition-colors hover:border-[rgb(52_211_153/0.35)] hover:text-[var(--ink-secondary)] sm:w-[320px]">
          <Icon name="search" size={16} />
          <span className="hidden truncate sm:inline">Search, jump or ask…</span>
          <kbd className="ml-auto hidden rounded border border-[var(--hairline-strong)] px-1.5 text-micro sm:inline">⌘K</kbd>
        </button>

        <span title="Every order is placed on paper at real prices. Nothing reaches a broker."
          className="hidden items-center gap-1.5 rounded-full border border-[rgb(245_158_11/0.35)] bg-[rgb(245_158_11/0.08)] px-3 py-1.5 text-caption font-medium text-[var(--warning-ink)] md:flex">
          <span className="h-1.5 w-1.5 rounded-full bg-[var(--warning)]" /> Paper
        </span>

        <button onClick={() => openAI()} aria-label="Ask AI (⌘J)" className="btn-glow h-10 px-4 text-small">
          <Icon name="sparkle" size={15} /> <span className="hidden sm:inline">Ask AI</span>
        </button>
        <div className="lg:hidden"><AccountMenu side="top" /></div>
      </div>
    </header>
  );
}
