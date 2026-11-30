/**
 * Saved views for the smart chain: which columns show, the OI bars, and the
 * signal filter. Built-in presets plus the user's own, kept in localStorage.
 */
import type { ChainSignal } from "@/lib/trade-api";

/** Row-level columns (shared by both sides) and per-leg columns. */
export type ColKey = "flow" | "pcr" | "gex" | "oi" | "ltp" | "volume" | "vol_oi" | "iv" | "delta" | "gamma" | "theta" | "vega";

export const COLUMNS: Record<ColKey, { label: string; help: string; leg: boolean }> = {
  flow: { label: "Net OI flow", help: "Put OI change minus call OI change at this strike. Positive: more put writing (support building).", leg: false },
  pcr: { label: "Strike PCR", help: "Put OI ÷ call OI at this strike.", leg: false },
  gex: { label: "Net GEX", help: "Estimated dealer gamma exposure in ₹ per 1% move. Positive dampens moves, negative adds to them.", leg: false },
  oi: { label: "OI", help: "Open interest, with today's change and what it signals.", leg: true },
  ltp: { label: "LTP", help: "Last traded premium and its change today.", leg: true },
  volume: { label: "Volume", help: "Contracts traded today.", leg: true },
  vol_oi: { label: "Vol/OI", help: "Volume ÷ open interest: how actively the strike is trading.", leg: true },
  iv: { label: "IV", help: "Implied volatility, %.", leg: true },
  delta: { label: "Δ", help: "Delta.", leg: true },
  gamma: { label: "Γ", help: "Gamma.", leg: true },
  theta: { label: "Θ", help: "Theta, ₹ per day.", leg: true },
  vega: { label: "Vega", help: "Vega.", leg: true },
};

/** Left to right on the call side; the put side mirrors it. */
export const CALL_ORDER: ColKey[] = ["flow", "pcr", "delta", "gamma", "theta", "vega", "iv", "volume", "vol_oi", "ltp", "oi"];
export const PUT_ORDER: ColKey[] = ["oi", "ltp", "vol_oi", "volume", "iv", "vega", "theta", "gamma", "delta", "gex"];

export interface ChainView {
  name: string;
  cols: ColKey[];
  bars: boolean;
  signals: ChainSignal[];
  mode: "any" | "all";
  builtin?: boolean;
}

export const PRESETS: ChainView[] = [
  { name: "Standard", builtin: true, cols: ["flow", "pcr", "iv", "volume", "ltp", "oi", "gex"], bars: true, signals: [], mode: "any" },
  { name: "Writer", builtin: true, cols: ["flow", "pcr", "iv", "ltp", "oi", "gex"], bars: true, signals: ["top_oi", "buildup"], mode: "any" },
  { name: "Scalper", builtin: true, cols: ["volume", "vol_oi", "iv", "ltp", "oi"], bars: false, signals: [], mode: "any" },
  { name: "Greeks", builtin: true, cols: ["delta", "gamma", "theta", "vega", "iv", "ltp", "oi"], bars: false, signals: [], mode: "any" },
  { name: "Gamma", builtin: true, cols: ["pcr", "gamma", "ltp", "oi", "gex"], bars: true, signals: [], mode: "any" },
];

const KEY = "wealthos.chainViews";
const LAST = "wealthos.chainView";

export function loadViews(): ChainView[] {
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) ?? "[]") as ChainView[];
    return Array.isArray(raw) ? raw.filter((v) => v && typeof v.name === "string" && Array.isArray(v.cols)) : [];
  } catch {
    return [];
  }
}

export function saveViews(views: ChainView[]) {
  window.localStorage.setItem(KEY, JSON.stringify(views.filter((v) => !v.builtin)));
}

export function lastView(): string | null {
  try { return window.localStorage.getItem(LAST); } catch { return null; }
}

export function rememberView(name: string) {
  try { window.localStorage.setItem(LAST, name); } catch { /* private mode */ }
}

export const SIGNAL_STYLE: Record<ChainSignal, { letter: string; color: string }> = {
  top_oi: { letter: "T", color: "var(--series-2)" },
  buildup: { letter: "B", color: "var(--series-1)" },
  unwinding: { letter: "U", color: "var(--series-3)" },
  max_pain: { letter: "M", color: "var(--series-4)" },
  vol_spike: { letter: "V", color: "var(--series-5)" },
};
export const SIGNAL_ORDER: ChainSignal[] = ["top_oi", "buildup", "unwinding", "max_pain", "vol_spike"];
