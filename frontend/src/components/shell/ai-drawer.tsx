"use client";

import clsx from "clsx";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useChatThreads } from "@/components/trade/app-shell";
import { Composer, MessageList } from "@/components/trade/chat";
import { Icon, Loading } from "@/components/trade/primitives";
import { useConversation } from "@/lib/use-conversation";
import { useShell } from "./shell-context";

/** Questions that fit the page the drawer was opened on. */
function useContextPrompts(): string[] {
  const pathname = usePathname();
  const params = useSearchParams();
  const symbol = params.get("symbol");
  return useMemo(() => {
    if (symbol) return [`What do the models say about ${symbol}?`, `How is ${symbol} doing today?`, `Backtest a golden cross on ${symbol}`];
    if (pathname.startsWith("/market/model-picks")) return ["Explain today's top model pick", "How can I invest ₹50,000 across banking and IT?", "Is the market risky right now?"];
    if (pathname.startsWith("/autopilot")) return ["What would Autopilot buy today, and why?", "How does Autopilot size its positions?"];
    if (pathname.startsWith("/portfolio") || pathname.startsWith("/import")) return ["Review my portfolio", "Which of my holdings do the models rank lowest?"];
    if (pathname.startsWith("/market/option-chain") || pathname.startsWith("/market/oi")) return ["Where is the max pain for NIFTY this expiry?", "Explain the put-call ratio"];
    if (pathname.startsWith("/analysis")) return ["How were the swing models tested?", "What is a rank IC, in simple words?"];
    return ["Is the market risky right now?", "What are today's top model picks?", "Review my portfolio"];
  }, [pathname, symbol]);
}

export function AIDrawer() {
  return (
    <Suspense fallback={null}>
      <Drawer />
    </Suspense>
  );
}

function Drawer() {
  const { ai, closeAI } = useShell();
  const { threads, refresh } = useChatThreads();
  const [threadId, setThreadId] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  const [ask, setAsk] = useState<string | null>(null);
  const prompts = useContextPrompts();
  const convo = useConversation(threadId, { onThreadCreated: setThreadId, onSent: () => void refresh() });

  // A request from elsewhere (the Today box, the palette): fill in, or ask in a new conversation.
  useEffect(() => {
    if (!ai.open || !ai.prompt) return;
    if (ai.send) { setThreadId(null); setDraft(""); setAsk(ai.prompt); }
    else setDraft(ai.prompt);
  }, [ai.nonce]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (ask && threadId === null) { const q = ask; setAsk(null); void convo.send(q); }
  }, [ask, threadId, convo]);

  useEffect(() => {
    if (!ai.open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") closeAI(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [ai.open, closeAI]);

  const empty = convo.messages.length === 0 && !convo.pending && !convo.loading;

  return (
    <>
      <div aria-hidden="true" onClick={closeAI}
        className={clsx("fixed inset-0 z-[60] bg-black/50 backdrop-blur-[2px] transition-opacity duration-300",
          ai.open ? "opacity-100" : "pointer-events-none opacity-0")} />
      <aside role="dialog" aria-label="AI assistant" aria-hidden={!ai.open} inert={!ai.open}
        className={clsx("fixed inset-y-0 right-0 z-[61] flex w-full max-w-[460px] flex-col border-l border-[var(--hairline-strong)] bg-[rgb(9_13_11/0.97)] shadow-[var(--lift-3)] backdrop-blur-xl transition-transform duration-300 ease-[var(--ease)]",
          ai.open ? "translate-x-0" : "translate-x-full")}>
        <header className="flex items-center gap-2 border-b border-[var(--hairline)] px-4 py-3">
          <span className="icon-tile h-8 w-8 !rounded-[9px]"><Icon name="sparkle" size={15} /></span>
          <select aria-label="Conversation" value={threadId ?? ""} onChange={(e) => setThreadId(e.target.value ? Number(e.target.value) : null)}
            className="min-w-0 flex-1 truncate rounded-[var(--radius-sm)] border border-[var(--hairline)] bg-[var(--surface-2)] px-2.5 py-1.5 text-small text-[var(--ink-primary)] focus:outline-none">
            <option value="">New conversation</option>
            {threads.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
          </select>
          <Link href={threadId ? `/ai?thread=${threadId}` : "/ai"} onClick={closeAI} title="Open full chat"
            className="rounded-full p-2 text-[var(--ink-secondary)] hover:bg-[var(--surface-3)] hover:text-[var(--ink-primary)]">
            <Icon name="expand" size={17} />
          </Link>
          <button onClick={closeAI} aria-label="Close AI" className="rounded-full p-2 text-[var(--ink-secondary)] hover:bg-[var(--surface-3)] hover:text-[var(--ink-primary)]">
            <Icon name="x" size={18} />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
          {convo.loading ? <Loading label="Loading conversation" /> : empty ? (
            <div className="flex h-full flex-col justify-end gap-2 pb-2">
              <p className="mb-2 text-small text-[var(--ink-muted)]">Ask about this page, a stock, the models or your paper portfolio. Every figure in the answer is checked.</p>
              {prompts.map((p) => (
                <button key={p} onClick={() => setDraft(p)}
                  className="rounded-[var(--radius)] border border-[var(--hairline)] bg-[rgb(255_255_255/0.02)] px-4 py-3 text-left text-body text-[var(--ink-secondary)] transition-colors hover:border-[rgb(52_211_153/0.35)] hover:text-[var(--ink-primary)]">
                  {p}
                </button>
              ))}
            </div>
          ) : <MessageList messages={convo.messages} pending={convo.pending} compact />}
          {convo.error && <p className="mt-3 text-small text-[var(--down)]">{convo.error}</p>}
        </div>

        <div className="border-t border-[var(--hairline)] p-3">
          {/* Mounted only while open, so the page's own chat box stays the only one. */}
          {ai.open && <Composer onSubmit={(t) => { setDraft(""); void convo.send(t); }} busy={!!convo.pending}
            value={draft} onValueChange={setDraft} placeholder="Ask the AI…" autoFocus />}
        </div>
      </aside>
    </>
  );
}
