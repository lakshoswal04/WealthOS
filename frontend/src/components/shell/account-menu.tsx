"use client";

import clsx from "clsx";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Icon, Modal } from "@/components/trade/primitives";
import { useAuth } from "@/lib/auth";
import { useDismiss, usePoll } from "@/lib/hooks";
import { account, paper as paperClient } from "@/lib/trade-api";

const SHORTCUTS: [string, string][] = [
  ["⌘ K", "Search pages and stocks, or ask the AI"],
  ["⌘ J", "Open or close the AI drawer"],
  ["⌘ /", "Show keyboard shortcuts"],
  ["Enter", "Send a message to the AI"],
  ["Shift + Enter", "New line in a message"],
  ["Esc", "Close a menu or dialog"],
];

function ShortcutsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title="Keyboard shortcuts" width={420}>
      <ul className="divide-y divide-[var(--hairline)]">
        {SHORTCUTS.map(([keys, label]) => (
          <li key={keys} className="flex items-center justify-between py-2.5 text-body">
            <span className="text-[var(--ink-secondary)]">{label}</span>
            <kbd className="rounded-[6px] border border-[var(--hairline-strong)] bg-[var(--surface-2)] px-2 py-0.5 text-small">{keys}</kbd>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

/** The avatar and its menu. `side` places the menu beside the rail or under the mobile top bar. */
export function AccountMenu({ side = "rail" }: { side?: "rail" | "top" }) {
  const { user, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const [shortcuts, setShortcuts] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const ref = useDismiss(open, close);
  const wallet = usePoll(() => Promise.all([paperClient.portfolio(), account.brokers()]), open ? 60_000 : null, [open]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "/") { e.preventDefault(); setShortcuts(true); }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  if (!user) return null;
  const name = user.full_name || user.email.split("@")[0];
  const initials = name.split(/\s+/).map((p) => p[0]).join("").slice(0, 2).toUpperCase();
  const brokers = wallet.data?.[1]?.brokers;
  const upstox = Array.isArray(brokers) ? brokers.find((b) => b.broker === "upstox") : undefined;
  const available = wallet.data?.[0]?.available;
  const brokerLine = !upstox || !upstox.credentials_saved ? "No broker connected"
    : upstox.state === "connected" ? "Upstox connected" : upstox.state === "expired" ? "Upstox: log in again" : "Upstox: not logged in";

  const row = "flex w-full items-center gap-3 rounded-[var(--radius-sm)] px-3 py-2.5 text-body-lg text-[var(--ink-primary)] hover:bg-[var(--surface-3)]";
  const items: { href: string; label: string; icon: string }[] = [
    { href: "/autopilot", label: "Autopilot", icon: "bolt" },
    { href: "/settings/brokers", label: "Broker APIs", icon: "link" },
    { href: "/settings/trading", label: "Trading Preferences", icon: "sliders" },
    { href: "/settings/memory", label: "Memory", icon: "brain" },
    { href: "/settings/account", label: "Account", icon: "user" },
    { href: "/settings/notifications", label: "Notifications", icon: "bell" },
  ];
  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen((v) => !v)} aria-label="Account menu" aria-expanded={open}
        className="flex h-11 w-11 items-center justify-center rounded-full border border-[rgb(52_211_153/0.35)] bg-[radial-gradient(circle_at_30%_20%,rgb(52_211_153/0.3),rgb(16_185_129/0.08))] text-body font-semibold text-[#a7f3d0]">
        {initials}
      </button>
      {open && (
        <div className={clsx("glass fade absolute z-[70] w-[300px] rounded-[var(--radius-lg)] !bg-[rgb(11_16_14/0.96)] p-2 shadow-[var(--lift-3)]", side === "rail" ? "bottom-0 left-[calc(100%+12px)]" : "right-0 top-[calc(100%+8px)]")}>
          <div className="truncate px-3 pb-2 pt-2 text-body text-[var(--ink-secondary)]">{user.email}</div>
          <Link href="/portfolio" onClick={close} className={clsx(row, "items-start")}>
            <Icon name="wallet" size={19} className="mt-0.5 text-[var(--ink-secondary)]" />
            <span>
              <span className="block">Wallet</span>
              <span className="block text-small text-[var(--ink-muted)]">
                {typeof available === "number" ? `Paper ₹${Math.round(available).toLocaleString("en-IN")} · ${brokerLine}` : brokerLine}
              </span>
            </span>
          </Link>
          <div className="my-1.5 h-px bg-[var(--hairline)]" />
          {items.map((it) => (
            <Link key={it.href} href={it.href} onClick={close} className={row}>
              <Icon name={it.icon} size={19} className="text-[var(--ink-secondary)]" /> {it.label}
            </Link>
          ))}
          <div className="my-1.5 h-px bg-[var(--hairline)]" />
          <Link href="/prompt-book" onClick={close} className={row}>
            <Icon name="play" size={19} className="text-[var(--ink-secondary)]" /> Tutorials
          </Link>
          <button onClick={() => { close(); setShortcuts(true); }} className={clsx(row, "justify-between")}>
            <span className="flex items-center gap-3"><Icon name="keyboard" size={19} className="text-[var(--ink-secondary)]" /> Keyboard shortcuts</span>
            <span className="text-small text-[var(--ink-muted)]">⌘/</span>
          </button>
          <div className="my-1.5 h-px bg-[var(--hairline)]" />
          <div className="flex items-center justify-between">
            <button onClick={signOut} className={clsx(row, "flex-1")}>
              <Icon name="logout" size={19} className="text-[var(--ink-secondary)]" /> Log out
            </button>
          </div>
        </div>
      )}
      <ShortcutsModal open={shortcuts} onClose={() => setShortcuts(false)} />
    </div>
  );
}
