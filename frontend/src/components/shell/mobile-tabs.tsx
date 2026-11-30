"use client";

import clsx from "clsx";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Icon } from "@/components/trade/primitives";
import { NAV, NAV_FOOT, groupFor, type NavGroup } from "@/lib/nav";

const TABS = ["today", "markets", "models", "trade"];

/** Phones and tablets: a bottom tab bar; a section opens its pages in a sheet. */
export function MobileTabs() {
  const pathname = usePathname();
  const active = groupFor(pathname)?.key;
  const [sheet, setSheet] = useState<NavGroup[] | null>(null);
  useEffect(() => { setSheet(null); }, [pathname]);

  const tabs = NAV.filter((g) => TABS.includes(g.key));
  const more = [...NAV.filter((g) => !TABS.includes(g.key)), ...NAV_FOOT];
  const moreActive = more.some((g) => g.key === active);

  const tab = (key: string, label: string, icon: string, on: boolean, onClick: () => void, href?: string) => {
    const cls = clsx("flex flex-1 flex-col items-center justify-center gap-1 text-[11px] font-medium",
      on ? "text-[var(--accent-bright)]" : "text-[var(--ink-muted)]");
    const body = <><Icon name={icon} size={20} /><span>{label}</span></>;
    return href ? <Link key={key} href={href} className={cls}>{body}</Link>
      : <button key={key} onClick={onClick} className={cls} aria-expanded={!!sheet}>{body}</button>;
  };

  return (
    <>
      {sheet && (
        <div className="fixed inset-0 z-50 lg:hidden" onClick={() => setSheet(null)}>
          <div className="absolute inset-0 bg-black/60" />
          <div onClick={(e) => e.stopPropagation()}
            className="rise absolute inset-x-0 bottom-0 max-h-[75vh] overflow-y-auto rounded-t-[22px] border-t border-[var(--hairline-strong)] bg-[rgb(10_15_13/0.98)] px-4 pb-24 pt-3">
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-[var(--surface-4)]" />
            {sheet.map((g) => (
              <div key={g.key} className="mb-4">
                <div className="mb-1.5 flex items-center gap-2 px-2 text-small font-semibold text-[var(--ink-secondary)]">
                  <Icon name={g.icon} size={15} /> {g.label}
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {g.pages.map((p) => (
                    <Link key={p.href} href={p.href} className="rounded-[12px] border border-[var(--hairline)] bg-[rgb(255_255_255/0.02)] px-3 py-2.5 text-body text-[var(--ink-primary)]">
                      {p.label}
                    </Link>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      <nav aria-label="Sections" className="fixed inset-x-0 bottom-0 z-50 flex h-16 border-t border-[var(--hairline)] bg-[rgb(5_8_7/0.94)] pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden">
        {tabs.map((g) => g.pages.length <= 1
          ? tab(g.key, g.label, g.icon, active === g.key, () => {}, g.href)
          : tab(g.key, g.label, g.icon, active === g.key, () => setSheet([g])))}
        {tab("more", "More", "grid", moreActive, () => setSheet(more))}
      </nav>
    </>
  );
}
