"use client";

import clsx from "clsx";
import { usePathname } from "next/navigation";
import {
  createContext, useCallback, useContext, useEffect, useId, useMemo, useState, type ReactNode,
} from "react";
import { AIDrawer } from "@/components/shell/ai-drawer";
import { CommandPalette } from "@/components/shell/command-palette";
import { MobileTabs } from "@/components/shell/mobile-tabs";
import { Rail } from "@/components/shell/rail";
import { ShellProvider } from "@/components/shell/shell-context";
import { StatusBar } from "@/components/shell/status-bar";
import { Topbar } from "@/components/shell/topbar";
import { useAuth } from "@/lib/auth";
import { editorial } from "@/lib/editorial";
import { trade, type ChatThread } from "@/lib/trade-api";
import { OrderTicketProvider } from "./order-ticket";
import { SettingsProvider } from "./settings-context";

/* ─────────────────────────── chat threads context ─────────────────────────── */

interface ChatState {
  threads: ChatThread[];
  refresh: () => Promise<void>;
  activeId: number | null;
  setActiveId: (id: number | null) => void;
}

const ChatContext = createContext<ChatState | null>(null);

export function useChatThreads() {
  const ctx = useContext(ChatContext);
  if (!ctx) throw new Error("useChatThreads must be used inside AppShell");
  return ctx;
}

function ChatProvider({ children }: { children: ReactNode }) {
  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [activeId, setActiveId] = useState<number | null>(null);
  const refresh = useCallback(async () => {
    try { setThreads((await trade.threads()).threads ?? []); } catch { /* sidebar stays as it was */ }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  const value = useMemo(() => ({ threads, refresh, activeId, setActiveId }), [threads, refresh, activeId]);
  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>;
}

/* ─────────────────────────── shell ─────────────────────────── */

/**
 * The signed-in frame: the workspace rail on the left, a top bar with the
 * breadcrumb, ⌘K and the AI button, a status bar of index prices along the
 * bottom, and the AI drawer on the right. `bare` (the chart terminal) keeps
 * only a compact rail, so the chart gets the whole screen.
 */
export function AppShell({ children, bare = false }: { children: ReactNode; bare?: boolean }) {
  const { user, loading } = useAuth();

  useEffect(() => {
    if (!loading && !user && typeof window !== "undefined") window.location.href = "/login";
  }, [loading, user]);

  if (loading || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center text-body text-[var(--ink-secondary)]">
        <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-[var(--surface-3)] border-t-[var(--ink-primary)]" />
        <span className="ml-3">Loading…</span>
      </div>
    );
  }

  return (
    <SettingsProvider>
      <ChatProvider>
        <ShellProvider>
          <OrderTicketProvider>
            <Frame bare={bare}>{children}</Frame>
          </OrderTicketProvider>
        </ShellProvider>
      </ChatProvider>
    </SettingsProvider>
  );
}

function Frame({ children, bare }: { children: ReactNode; bare: boolean }) {
  const pathname = usePathname();
  const [expanded, setExpanded] = useState(false);
  useEffect(() => { setExpanded(window.localStorage.getItem("wealthos.rail") === "wide"); }, []);
  const toggle = () => setExpanded((v) => {
    window.localStorage.setItem("wealthos.rail", v ? "narrow" : "wide");
    return !v;
  });
  const wide = expanded && !bare;
  const railW = wide ? "224px" : "76px";

  return (
    <div style={{ ["--rail-w" as string]: railW }}>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[90] focus:rounded-full focus:bg-[var(--surface-2)] focus:px-4 focus:py-2">
        Skip to content
      </a>
      <Rail expanded={expanded} onToggle={toggle} compact={bare} />
      <div className={clsx("min-h-screen transition-[padding] duration-300 lg:pl-[var(--rail-w)]", !bare && "pb-20 lg:pb-8")}>
        {bare ? children : (
          <>
            <Topbar />
            <main id="main" key={pathname} className="page-enter mx-auto w-full max-w-[1440px] px-4 py-8 sm:px-8 lg:px-10">
              {children}
            </main>
          </>
        )}
      </div>
      {!bare && <StatusBar left={railW} />}
      {!bare && <MobileTabs />}
      <AIDrawer />
      <CommandPalette />
    </div>
  );
}

export function Logo({ size = 26 }: { size?: number }) {
  // An original mark: a rising bar inside a rounded square. Each copy needs
  // its own gradient id: a shared id resolves to the first copy in the page,
  // and when that copy is hidden (the rail on a phone) the fill disappears.
  const id = `wl-g-${useId().replace(/:/g, "")}`;
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
      <defs><linearGradient id={id} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#34d399" /><stop offset="1" stopColor="#059669" /></linearGradient></defs>
      <rect x="1" y="1" width="26" height="26" rx="8" fill={`url(#${id})`} style={{ filter: "drop-shadow(0 0 6px rgb(16 185 129 / 0.55))" }} />
      <path d="M8 19v-3M12.5 19v-6M17 19v-9M21 19V7" stroke="#03140d" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}

export function TradeHead({ title, lede, aside, eyebrow }: { title: ReactNode; lede?: ReactNode; aside?: ReactNode; eyebrow?: string }) {
  return (
    <div className="rise mb-8 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow && <div className="label mb-3 text-[var(--accent)]">{eyebrow}</div>}
        <h1 className="display text-display">{editorial(title)}</h1>
        {lede && <p className="mt-3 max-w-3xl text-body-lg leading-relaxed text-[var(--ink-secondary)]">{lede}</p>}
      </div>
      {aside}
    </div>
  );
}
