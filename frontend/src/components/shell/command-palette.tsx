"use client";

import clsx from "clsx";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/trade/primitives";
import { allPages } from "@/lib/nav";
import { trade, type Instrument } from "@/lib/trade-api";
import { useShell } from "./shell-context";

type Item =
  | { kind: "ask"; label: string }
  | { kind: "page"; label: string; body?: string; group: string; href: string }
  | { kind: "stock"; label: string; body: string; symbol: string };

/**
 * ⌘K: one box to jump to any page, open any stock's chart, or ask the AI.
 * Arrow keys move, Enter opens, Esc closes.
 */
export function CommandPalette() {
  const { palette, setPalette, openAI } = useShell();
  const router = useRouter();
  const [text, setText] = useState("");
  const [stocks, setStocks] = useState<Instrument[]>([]);
  const [cursor, setCursor] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const pages = useMemo(() => allPages(), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPalette(true); }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [setPalette]);

  useEffect(() => {
    if (!palette) return;
    setText(""); setStocks([]); setCursor(0);
    const id = window.setTimeout(() => input.current?.focus(), 10);
    return () => window.clearTimeout(id);
  }, [palette]);

  useEffect(() => {
    if (!text.trim()) { setStocks([]); return; }
    const id = window.setTimeout(() => {
      trade.search(text).then((r) => setStocks(r.results.slice(0, 6))).catch(() => setStocks([]));
    }, 150);
    return () => window.clearTimeout(id);
  }, [text]);

  const items: Item[] = useMemo(() => {
    const t = text.trim().toLowerCase();
    const matched = pages.filter((p) => !t || `${p.label} ${p.body ?? ""} ${p.group}`.toLowerCase().includes(t));
    const found: Item[] = [
      ...stocks.map((s) => ({ kind: "stock" as const, label: s.symbol, body: s.name, symbol: s.symbol })),
      ...matched.slice(0, t ? 8 : 12).map((p) => ({ kind: "page" as const, label: p.label, body: p.body, group: p.group, href: p.href })),
    ];
    if (!t) return found;
    // A question that matches nothing goes to the AI first; otherwise the AI is the last resort.
    const ask = { kind: "ask" as const, label: text.trim() };
    return found.length ? [...found, ask] : [ask];
  }, [text, stocks, pages]);

  useEffect(() => { setCursor(0); }, [items.length]);

  const run = (it: Item | undefined) => {
    if (!it) return;
    setPalette(false);
    if (it.kind === "ask") openAI(it.label, true);
    else if (it.kind === "stock") router.push(`/chart?symbol=${it.symbol}`);
    else router.push(it.href);
  };

  if (!palette) return null;
  return (
    <div className="fixed inset-0 z-[80] flex items-start justify-center bg-black/60 p-4 pt-[12vh] backdrop-blur-sm" onMouseDown={() => setPalette(false)}>
      <div role="dialog" aria-label="Command palette" onMouseDown={(e) => e.stopPropagation()}
        className="glass fade w-full max-w-2xl overflow-hidden rounded-[var(--radius-lg)] !bg-[rgb(11_16_14/0.96)] shadow-[var(--lift-3)]">
        <div className="flex items-center gap-3 border-b border-[var(--hairline)] px-5">
          <Icon name="search" size={18} className="text-[var(--accent-bright)]" />
          <input ref={input} autoFocus value={text} onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setPalette(false);
              else if (e.key === "ArrowDown") { e.preventDefault(); setCursor((c) => Math.min(items.length - 1, c + 1)); }
              else if (e.key === "ArrowUp") { e.preventDefault(); setCursor((c) => Math.max(0, c - 1)); }
              else if (e.key === "Enter") run(items[cursor]);
            }}
            aria-label="Search pages and stocks, or ask the AI"
            placeholder="Jump to a page, open a stock, or ask the AI…" className="no-focus-ring h-16 flex-1 bg-transparent text-body-lg focus:outline-none focus-visible:outline-none" />
          <kbd className="rounded border border-[var(--hairline-strong)] px-1.5 text-micro text-[var(--ink-muted)]">esc</kbd>
        </div>
        <ul className="max-h-[56vh] overflow-y-auto p-2" role="listbox">
          {items.map((it, i) => (
            <li key={`${it.kind}-${it.label}-${i}`} role="option" aria-selected={i === cursor}>
              <button onMouseEnter={() => setCursor(i)} onClick={() => run(it)}
                className={clsx("flex w-full items-center gap-3 rounded-[var(--radius-sm)] px-3 py-2.5 text-left",
                  i === cursor ? "bg-[var(--accent-wash)] shadow-[inset_0_0_0_1px_rgb(52_211_153/0.25)]" : "")}>
                <span className="icon-tile h-8 w-8 shrink-0 !rounded-[9px]">
                  <Icon name={it.kind === "ask" ? "sparkle" : it.kind === "stock" ? "candles" : "chevronRight"} size={15} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-body font-medium text-[var(--ink-primary)]">
                    {it.kind === "ask" ? <>Ask the AI: <span className="text-[var(--accent-bright)]">{it.label}</span></> : it.label}
                  </span>
                  {it.kind !== "ask" && it.body && <span className="block truncate text-small text-[var(--ink-muted)]">{it.body}</span>}
                </span>
                <span className="shrink-0 text-caption text-[var(--ink-faint)]">
                  {it.kind === "page" ? it.group : it.kind === "stock" ? "Chart" : "AI"}
                </span>
              </button>
            </li>
          ))}
          {items.length === 0 && <li className="px-4 py-6 text-center text-small text-[var(--ink-muted)]">Nothing matches.</li>}
        </ul>
      </div>
    </div>
  );
}
