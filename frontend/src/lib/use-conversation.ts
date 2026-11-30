"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { trade, type ChatMessage } from "@/lib/trade-api";

/**
 * One AI conversation: loads a thread's messages, sends a question (creating
 * the thread on the first one) and tracks the pending turn. Shared by the
 * full-screen chat at /ai and the AI drawer.
 */
export function useConversation(threadId: number | null, opts: {
  onThreadCreated?: (id: number) => void;
  onSent?: () => void;
} = {}) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [pending, setPending] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A thread this hook just created already has its messages on screen.
  const created = useRef<number | null>(null);
  const cb = useRef(opts);
  cb.current = opts;

  useEffect(() => {
    setError(null);
    if (!threadId) { setMessages([]); return; }
    if (created.current === threadId) return;
    let live = true;
    setLoading(true);
    trade.thread(threadId)
      .then((t) => { if (live) setMessages(t.messages ?? []); })
      .catch((err: Error) => { if (live) setError(err.message); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [threadId]);

  const send = useCallback(async (text: string) => {
    setError(null);
    setPending(text);
    try {
      let id = threadId;
      if (!id) {
        id = (await trade.newThread()).id;
        created.current = id;
        cb.current.onThreadCreated?.(id);
      }
      const { message } = await trade.send(id, text);
      const asked: ChatMessage = { id: -Date.now(), role: "user", content: text, cards: [], meta: {}, created_at: null };
      setMessages((m) => [...m, asked, message]);
      cb.current.onSent?.();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPending(null);
    }
  }, [threadId]);

  return { messages, pending, loading, error, send };
}
