"use client";

import clsx from "clsx";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Logo } from "@/components/trade/app-shell";
import { Icon } from "@/components/trade/primitives";
import { NAV, NAV_FOOT, groupFor, type NavGroup } from "@/lib/nav";
import { AccountMenu } from "./account-menu";

/**
 * The workspace rail: a column of section icons down the left. Hovering or
 * clicking a section opens its pages in a panel beside the rail; one click on
 * a page goes there. The rail can be widened to show labels.
 */
export function Rail({ expanded, onToggle, compact = false }: {
  expanded: boolean; onToggle: () => void; compact?: boolean;
}) {
  const pathname = usePathname();
  const active = groupFor(pathname)?.key;
  const [open, setOpen] = useState<NavGroup | null>(null);
  const closeTimer = useRef<number | null>(null);
  // A click that lands just after the hover opened the panel should keep it open, not toggle it shut.
  const hoveredAt = useRef(0);
  const root = useRef<HTMLDivElement>(null);
  const wide = expanded && !compact;

  const cancelClose = () => { if (closeTimer.current) window.clearTimeout(closeTimer.current); closeTimer.current = null; };
  const scheduleClose = useCallback(() => {
    cancelClose();
    closeTimer.current = window.setTimeout(() => setOpen(null), 220);
  }, []);

  useEffect(() => { setOpen(null); }, [pathname]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(null); };
    const onDown = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(null); };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => { document.removeEventListener("keydown", onKey); document.removeEventListener("mousedown", onDown); };
  }, [open]);

  const item = (g: NavGroup) => {
    const isActive = active === g.key;
    const single = g.pages.length <= 1;
    const cls = clsx(
      "group relative flex items-center gap-3 rounded-[14px] transition-colors",
      wide ? "h-11 px-3" : "h-12 w-12 justify-center",
      isActive ? "bg-[var(--accent-wash)] text-[var(--accent-bright)] shadow-[inset_0_0_0_1px_rgb(52_211_153/0.22)]"
        : open?.key === g.key ? "bg-[var(--surface-3)] text-[var(--ink-primary)]"
          : "text-[var(--ink-muted)] hover:bg-[var(--surface-2)] hover:text-[var(--ink-primary)]",
    );
    const inner = (
      <>
        {isActive && <span aria-hidden="true" className="absolute -left-[14px] top-1/2 h-6 w-[3px] -translate-y-1/2 rounded-r-full bg-[var(--accent-bright)] shadow-[0_0_12px_var(--accent-bright)]" />}
        <Icon name={g.icon} size={20} strokeWidth={1.8} />
        {wide ? <span className="truncate text-body font-medium">{g.label}</span>
          : single && <span className="pointer-events-none absolute left-[calc(100%+10px)] z-50 hidden whitespace-nowrap rounded-[8px] bg-[var(--surface-4)] px-2.5 py-1 text-small text-[var(--ink-primary)] shadow-[var(--lift-2)] group-hover:block group-focus-visible:block">{g.label}</span>}
      </>
    );
    if (single) {
      return <Link key={g.key} href={g.href} aria-label={g.label} aria-current={isActive ? "page" : undefined} className={cls}
        onMouseEnter={() => { cancelClose(); setOpen(null); }}>{inner}</Link>;
    }
    return (
      <button key={g.key} type="button" aria-label={g.label} aria-expanded={open?.key === g.key} className={cls}
        onMouseEnter={() => { cancelClose(); if (open?.key !== g.key) hoveredAt.current = Date.now(); setOpen(g); }} onMouseLeave={scheduleClose}
        onClick={() => setOpen((o) => (o?.key === g.key && Date.now() - hoveredAt.current > 400 ? null : g))}>
        {inner}
      </button>
    );
  };

  return (
    <div ref={root} className="contents">
      <nav aria-label="Sections"
        className={clsx("fixed inset-y-0 left-0 z-40 hidden flex-col border-r border-[var(--hairline)] bg-[rgb(8_12_10/0.85)] py-4 backdrop-blur-xl lg:flex",
          wide ? "w-[224px] px-[14px]" : "w-[76px] items-center px-[14px]")}>
        <div className={clsx("mb-5 flex items-center", wide ? "justify-between pl-1" : "flex-col gap-3")}>
          <Link href="/home" aria-label="WealthOS, Today" className="flex items-center gap-2">
            <Logo size={30} />
            {wide && <span className="display text-[19px] font-bold">Wealth<span className="metal">OS</span></span>}
          </Link>
          {!compact && (
            <button onClick={onToggle} aria-label={wide ? "Hide labels" : "Show labels"} title={wide ? "Hide labels" : "Show labels"}
              className="rounded-full p-1.5 text-[var(--ink-faint)] hover:bg-[var(--surface-3)] hover:text-[var(--ink-primary)]">
              <Icon name={wide ? "chevronLeft" : "chevronRight"} size={15} />
            </button>
          )}
        </div>
        <div className={clsx("flex flex-1 flex-col gap-1.5", !wide && "items-center")}>{NAV.map(item)}</div>
        <div className={clsx("flex flex-col gap-1.5 border-t border-[var(--hairline)] pt-3", !wide && "items-center")}>
          {NAV_FOOT.map(item)}
          <div className={clsx("mt-2", wide ? "pl-0.5" : "")}><AccountMenu side="rail" /></div>
        </div>
      </nav>

      {open && (
        <nav aria-label={`${open.label} pages`} onMouseEnter={cancelClose} onMouseLeave={scheduleClose}
          className={clsx("fade fixed inset-y-0 z-[39] hidden w-[300px] flex-col border-r border-[var(--hairline-strong)] bg-[rgb(10_15_13/0.96)] px-4 pb-6 pt-6 shadow-[var(--lift-3)] backdrop-blur-xl lg:flex",
            wide ? "left-[224px]" : "left-[76px]")}>
          <div className="mb-1 px-2 text-micro font-semibold uppercase tracking-[0.16em] text-[var(--ink-faint)]">Section</div>
          <div className="mb-5 flex items-center gap-2.5 px-2">
            <span className="icon-tile h-9 w-9 !rounded-[10px]"><Icon name={open.icon} size={17} /></span>
            <span className="text-h3 font-semibold tracking-[-0.02em]">{open.label}</span>
          </div>
          <ul className="space-y-0.5 overflow-y-auto">
            {open.pages.map((p) => {
              const here = pathname === p.href.split(/[?#]/)[0] && !p.href.includes("?") && !p.href.includes("#");
              return (
                <li key={p.href}>
                  <Link href={p.href} onClick={() => setOpen(null)}
                    className={clsx("block rounded-[12px] px-3 py-2.5 transition-colors",
                      here ? "bg-[var(--accent-wash)]" : "hover:bg-[var(--surface-2)]")}>
                    <span className={clsx("block text-body font-medium", here ? "text-[var(--accent-bright)]" : "text-[var(--ink-primary)]")}>{p.label}</span>
                    {p.body && <span className="mt-0.5 block text-small leading-snug text-[var(--ink-muted)]">{p.body}</span>}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      )}
    </div>
  );
}
