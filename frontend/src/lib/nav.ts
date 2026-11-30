/**
 * The app's navigation, in one place. The rail, its flyout panels, the
 * breadcrumb, the ⌘K palette and the mobile tab bar all read from here, so a
 * page added once appears everywhere.
 */

export type NavPage = { href: string; label: string; body?: string };
export type NavGroup = {
  key: string;
  label: string;
  icon: string;
  /** Where clicking the group itself goes. */
  href: string;
  /** Path prefixes that make this group the active one. */
  match: string[];
  pages: NavPage[];
};

export const NAV: NavGroup[] = [
  {
    key: "today", label: "Today", icon: "home", href: "/home", match: ["/home"],
    pages: [{ href: "/home", label: "Today", body: "Regime, your paper P&L, Autopilot and today's picks" }],
  },
  {
    key: "markets", label: "Markets", icon: "bars", href: "/market",
    match: ["/market/indices", "/market/heatmap", "/market/news", "/market/calendar", "/market/commodities", "/market/events"],
    pages: [
      { href: "/market", label: "Movers", body: "Top gainers and losers, delayed prices" },
      { href: "/market/indices", label: "Indices", body: "NIFTY, SENSEX, sector indices" },
      { href: "/market/heatmap", label: "Heatmap", body: "Industries and F&O at a glance" },
      { href: "/market/news", label: "News", body: "Stocks in the news" },
      { href: "/market/calendar", label: "Calendar", body: "Results and corporate actions" },
      { href: "/market/events", label: "Stock events", body: "Splits, dividends, bonuses" },
      { href: "/market/commodities", label: "Commodities", body: "Gold, crude and more" },
    ],
  },
  {
    key: "options", label: "Options", icon: "layers", href: "/market/option-chain",
    match: ["/market/option-chain", "/market/oi", "/market/unusual", "/tools"],
    pages: [
      { href: "/market/option-chain", label: "Smart chain", body: "Option chain with OI signals, dealer gamma and setups" },
      { href: "/market/oi", label: "OI analysis", body: "Open interest by strike" },
      { href: "/market/oi?view=multi", label: "Multi-strike OI", body: "Several strikes over time" },
      { href: "/market/oi?view=crossovers", label: "OI crossovers", body: "Where calls and puts cross" },
      { href: "/market/unusual", label: "Unusual activity", body: "Option volume spikes" },
      { href: "/tools/strategy-chart", label: "Strategy chart", body: "Payoff of a multi-leg position" },
      { href: "/tools/strategy-wizard", label: "Strategy wizard", body: "Pick a view, get a structure" },
      { href: "/tools/pairs", label: "Pairs", body: "Build and screen stock pairs" },
    ],
  },
  {
    key: "models", label: "Models", icon: "sparkle", href: "/market/model-picks",
    match: ["/market/model-picks", "/autopilot", "/market/recommendations", "/strategy-templates", "/market/screener", "/strategies"],
    pages: [
      { href: "/market/model-picks", label: "Model picks", body: "NIFTY 100 ranked for the next two weeks" },
      { href: "/strategies/new", label: "Strategy builder", body: "Describe an idea; test it on real prices" },
      { href: "/strategies", label: "My strategies", body: "Saved rules and their paper runs" },
      { href: "/market/model-picks#invest-amount", label: "Invest an amount", body: "Split a sum across sectors" },
      { href: "/autopilot", label: "Autopilot", body: "A paper sleeve the models rebalance weekly" },
      { href: "/market/recommendations", label: "Trade ideas", body: "Intraday, delivery and F&O setups" },
      { href: "/strategy-templates", label: "Strategy library", body: "Rules you can backtest" },
      { href: "/market/screener", label: "Screeners", body: "Technical, fundamental, candlestick" },
    ],
  },
  {
    key: "trade", label: "Trade", icon: "candles", href: "/chart",
    match: ["/chart", "/portfolio", "/import"],
    pages: [
      { href: "/chart", label: "Chart terminal", body: "Candles, indicators and one-tap orders" },
      { href: "/portfolio", label: "Paper portfolio", body: "Holdings, positions and orders" },
      { href: "/portfolio?view=orders", label: "Order book", body: "Open, stop-loss and filled orders, with modify" },
      { href: "/import", label: "Import holdings", body: "A CSV of what you really own" },
    ],
  },
  {
    key: "research", label: "Research", icon: "flask", href: "/analysis/swing-lab",
    match: ["/analysis"],
    pages: [
      { href: "/analysis/swing-lab", label: "Swing Lab", body: "How the trading models were tested" },
      { href: "/analysis/model-lab", label: "Model Lab", body: "Every model's training evidence" },
      { href: "/analysis/data-quality", label: "Data", body: "Sources, gaps and fixes" },
    ],
  },
];

/** Pinned to the bottom of the rail. */
export const NAV_FOOT: NavGroup[] = [
  {
    key: "ai", label: "AI chat", icon: "wave", href: "/ai", match: ["/ai"],
    pages: [{ href: "/ai", label: "AI chat", body: "Every conversation, full screen" }],
  },
  {
    key: "learn", label: "Prompt Book", icon: "play", href: "/prompt-book", match: ["/prompt-book"],
    pages: [{ href: "/prompt-book", label: "Prompt Book", body: "What to ask, with examples" }],
  },
  {
    key: "settings", label: "Settings", icon: "settings", href: "/settings/account", match: ["/settings", "/profile"],
    pages: [
      { href: "/settings/account", label: "Account" },
      { href: "/settings/trading", label: "Trading preferences" },
      { href: "/settings/brokers", label: "Broker APIs" },
      { href: "/settings/memory", label: "AI memory" },
      { href: "/settings/ai-assistants", label: "AI assistants (MCP)" },
      { href: "/settings/notifications", label: "Notifications" },
      { href: "/profile", label: "Risk profile" },
    ],
  },
];

export const ALL_GROUPS = [...NAV, ...NAV_FOOT];

/** The group a path belongs to; the longest matching prefix wins. */
export function groupFor(pathname: string): NavGroup | undefined {
  let best: { g: NavGroup; n: number } | undefined;
  for (const g of ALL_GROUPS) {
    for (const m of g.match) {
      if ((pathname === m || pathname.startsWith(m + "/") || pathname.startsWith(m + "?")) && (!best || m.length > best.n)) {
        best = { g, n: m.length };
      }
    }
  }
  // /market on its own is Movers.
  if (!best && (pathname === "/market" || pathname.startsWith("/market"))) return NAV.find((g) => g.key === "markets");
  return best?.g;
}

/** The page entry for a path, for the breadcrumb. */
export function pageFor(pathname: string): NavPage | undefined {
  const g = groupFor(pathname);
  if (!g) return undefined;
  const exact = g.pages.find((p) => p.href.split(/[?#]/)[0] === pathname);
  if (exact) return exact;
  // A detail page (/strategies/12) belongs to its list page (/strategies).
  return g.pages
    .filter((p) => !/[?#]/.test(p.href) && pathname.startsWith(p.href + "/"))
    .sort((a, b) => b.href.length - a.href.length)[0];
}

/** Every page, flat, for the command palette. */
export function allPages(): (NavPage & { group: string })[] {
  const seen = new Set<string>();
  return ALL_GROUPS.flatMap((g) => g.pages.map((p) => ({ ...p, group: g.label })))
    .filter((p) => (seen.has(p.href) ? false : (seen.add(p.href), true)));
}
