"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

/** A request to the AI drawer: open it, optionally with a question to fill in or send. */
export type AiRequest = { open: boolean; prompt?: string; send?: boolean; nonce: number };

interface ShellState {
  ai: AiRequest;
  /** Open the AI drawer. With `send`, the prompt is asked at once in a new conversation. */
  openAI: (prompt?: string, send?: boolean) => void;
  closeAI: () => void;
  palette: boolean;
  setPalette: (open: boolean) => void;
}

const ShellContext = createContext<ShellState | null>(null);

export function useShell() {
  const ctx = useContext(ShellContext);
  if (!ctx) throw new Error("useShell must be used inside AppShell");
  return ctx;
}

export function ShellProvider({ children }: { children: ReactNode }) {
  const [ai, setAi] = useState<AiRequest>({ open: false, nonce: 0 });
  const [palette, setPalette] = useState(false);
  const openAI = useCallback((prompt?: string, send?: boolean) => {
    setAi((a) => ({ open: true, prompt, send, nonce: a.nonce + 1 }));
  }, []);
  const closeAI = useCallback(() => setAi((a) => ({ ...a, open: false, prompt: undefined, send: undefined })), []);
  const value = useMemo(() => ({ ai, openAI, closeAI, palette, setPalette }), [ai, openAI, closeAI, palette]);
  return <ShellContext.Provider value={value}>{children}</ShellContext.Provider>;
}
