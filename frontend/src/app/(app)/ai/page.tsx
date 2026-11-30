"use client";

import clsx from "clsx";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useChatThreads } from "@/components/trade/app-shell";
import { ChipRow, Composer, MessageList } from "@/components/trade/chat";
import { Icon, Loading } from "@/components/trade/primitives";
import { trade } from "@/lib/trade-api";
import { useConversation } from "@/lib/use-conversation";

export default function AIPage() {
  return (
    <Suspense fallback={<Loading />}>
      <AIChat />
    </Suspense>
  );
}

function monthKey(iso: string | null) {
  if (!iso) return "Earlier";
  const d = new Date(iso);
  return d.toLocaleString("en-IN", { month: "long", year: "numeric" });
}

/** The full-screen AI chat: past conversations on the left, the current one on the right. */
function AIChat() {
  const params = useSearchParams();
  const router = useRouter();
  const { threads, refresh, setActiveId } = useChatThreads();
  const threadParam = params.get("thread");
  const threadId = threadParam ? Number(threadParam) : null;
  const [draft, setDraft] = useState("");
  const [filter, setFilter] = useState("");
  const [listOpen, setListOpen] = useState(false);

  const convo = useConversation(threadId, {
    onThreadCreated: (id) => router.replace(`/ai?thread=${id}`),
    onSent: () => void refresh(),
  });

  useEffect(() => { setActiveId(threadId); return () => setActiveId(null); }, [threadId, setActiveId]);
  // The Prompt Book's "Try it" links arrive with ?prompt=…: prefill, never auto-send.
  const promptParam = params.get("prompt");
  useEffect(() => { if (promptParam) setDraft(promptParam.slice(0, 2000)); }, [promptParam]);

  const groups = useMemo(() => {
    const out: { month: string; items: typeof threads }[] = [];
    for (const t of threads.filter((t) => t.title.toLowerCase().includes(filter.toLowerCase()))) {
      const key = monthKey(t.updated_at);
      const g = out.find((x) => x.month === key);
      if (g) g.items.push(t); else out.push({ month: key, items: [t] });
    }
    return out;
  }, [threads, filter]);

  async function remove(id: number) {
    await trade.deleteThread(id).catch(() => {});
    await refresh();
    if (threadId === id) router.push("/ai");
  }

  const empty = !threadId && convo.messages.length === 0 && !convo.pending;

  const list = (
    <div className="flex h-full flex-col">
      <Link href="/ai?new=1" onClick={() => setListOpen(false)} className="btn-ghost justify-center py-2.5 text-body">
        <Icon name="plus" size={16} /> New conversation
      </Link>
      <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Search conversations" aria-label="Search conversations"
        className="mt-3 w-full rounded-full border border-[var(--hairline)] bg-[var(--surface-2)] px-4 py-2 text-small focus:outline-none" />
      <div className="no-scrollbar mt-3 min-h-0 flex-1 overflow-y-auto">
        {threads.length === 0 && <p className="px-2 py-3 text-small leading-relaxed text-[var(--ink-muted)]">Your conversations appear here.</p>}
        {groups.map((g) => (
          <div key={g.month} className="mt-3">
            <div className="px-2 pb-1 text-micro font-semibold uppercase tracking-[0.14em] text-[var(--ink-faint)]">{g.month}</div>
            {g.items.map((t) => (
              <div key={t.id} className={clsx("group flex items-center rounded-[10px]",
                t.id === threadId ? "bg-[var(--accent-wash)] shadow-[inset_2px_0_0_var(--accent)]" : "hover:bg-[var(--surface-2)]")}>
                <Link href={`/ai?thread=${t.id}`} onClick={() => setListOpen(false)}
                  className="min-w-0 flex-1 truncate px-3 py-2 text-body text-[var(--ink-secondary)] group-hover:text-[var(--ink-primary)]">{t.title}</Link>
                <button aria-label={`Delete ${t.title}`} onClick={() => remove(t.id)}
                  className="mr-1 hidden rounded p-1 text-[var(--ink-faint)] hover:text-[var(--down)] group-hover:block">
                  <Icon name="trash" size={14} />
                </button>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <div className="grid gap-6 lg:grid-cols-[260px_1fr]">
      <aside className="glass hidden h-[calc(100vh-11rem)] rounded-[var(--radius-lg)] p-4 lg:sticky lg:top-24 lg:block">{list}</aside>

      <section className="flex min-h-[calc(100vh-11rem)] min-w-0 flex-col">
        <button onClick={() => setListOpen((v) => !v)} className="btn-ghost mb-4 w-fit px-3.5 py-1.5 text-small lg:hidden">
          <Icon name="history" size={15} /> Conversations
        </button>
        {listOpen && <div className="glass mb-4 h-[50vh] rounded-[var(--radius-lg)] p-4 lg:hidden">{list}</div>}

        {empty ? (
          <div className="flex flex-1 flex-col items-center justify-center py-10 text-center">
            <span className="icon-tile mb-6 h-14 w-14 !rounded-[16px]"><Icon name="sparkle" size={24} /></span>
            <h1 className="display text-[clamp(30px,3.6vw,48px)] leading-[1.05]">What would you like to know?</h1>
            <p className="mt-3 max-w-lg text-body-lg text-[var(--ink-secondary)]">
              Ask about a stock, the models, an option chain or your paper portfolio. Every figure in an answer is checked.
            </p>
            <div className="mt-8 w-full max-w-[760px]">
              <Composer large onSubmit={(t) => { setDraft(""); void convo.send(t); }} value={draft} onValueChange={setDraft} autoFocus />
            </div>
            <div className="mt-6"><ChipRow onPick={setDraft} /></div>
            {convo.error && <p className="mt-6 text-small text-[var(--down)]">{convo.error}</p>}
          </div>
        ) : (
          <div className="mx-auto flex w-full max-w-[820px] flex-1 flex-col">
            <h1 className="sr-only">AI chat</h1>
            <div className="flex-1 pb-6">
              {convo.loading ? <Loading label="Loading conversation" /> : <MessageList messages={convo.messages} pending={convo.pending} />}
              {convo.error && <p className="mt-4 text-small text-[var(--down)]">{convo.error}</p>}
            </div>
            <div className="sticky bottom-20 bg-gradient-to-t from-[var(--surface-0)] via-[var(--surface-0)] to-transparent pb-4 pt-6 lg:bottom-8">
              <Composer onSubmit={(t) => void convo.send(t)} busy={!!convo.pending} placeholder="Ask a follow-up…" />
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
