import { V1, del, post, put, q, request } from "./http";

/* ── the rule format (mirrors backend/app/services/strategy_engine.py) ── */

export const OPERAND_NAMES = [
  "close", "open", "high", "low", "volume", "sma", "ema", "rsi", "macd", "macd_signal", "macd_hist",
  "highest_high", "lowest_low", "return_pct", "volume_sma", "atr", "bb_upper", "bb_lower", "number",
] as const;
export type OperandName = (typeof OPERAND_NAMES)[number];
export const PERIODIC: Partial<Record<OperandName, number>> = {
  sma: 50, ema: 20, rsi: 14, highest_high: 20, lowest_low: 20, return_pct: 20, volume_sma: 20, atr: 14, bb_upper: 20, bb_lower: 20,
};
export const OPERAND_LABELS: Record<OperandName, string> = {
  close: "Close", open: "Open", high: "High", low: "Low", volume: "Volume", sma: "SMA", ema: "EMA", rsi: "RSI",
  macd: "MACD", macd_signal: "MACD signal", macd_hist: "MACD histogram", highest_high: "Highest high (past N)",
  lowest_low: "Lowest low (past N)", return_pct: "Return % over N", volume_sma: "Average volume", atr: "ATR",
  bb_upper: "Upper Bollinger", bb_lower: "Lower Bollinger", number: "Number",
};
export const OPS = [">", "<", ">=", "<=", "crosses_above", "crosses_below"] as const;
export type Op = (typeof OPS)[number];
export const OP_LABELS: Record<Op, string> = {
  ">": "is above", "<": "is below", ">=": "is at or above", "<=": "is at or below",
  crosses_above: "crosses above", crosses_below: "crosses below",
};

export interface Operand { name: OperandName; period?: number | null; value?: number | null }
export interface Condition { left: Operand; op: Op; right: Operand }
export interface StrategySpec {
  name: string;
  universe: { kind: "symbols" | "nifty100" | "sector"; symbols: string[]; sector?: string | null };
  entry: Condition[];
  exit: { any: Condition[]; stop_loss_pct?: number | null; take_profit_pct?: number | null; max_hold_days?: number | null };
  sizing: { per_trade_pct: number; max_positions: number };
}
export interface StrategyRules { universe: string; entry: string; exits: string[]; sizing: string; timeframe: string }

export interface BacktestTrade {
  symbol: string; entry_date: string; entry_price: number; exit_date: string | null; exit_price: number;
  quantity: number; pnl: number; return_pct: number; sessions: number; reason: string;
}
export interface StrategyBacktest {
  available: true; rules: StrategyRules; symbols: string[]; missing_symbols: string[]; capital: number; final_value: number;
  total_return_pct: number | null; annualized_return_pct: number | null; max_drawdown_pct: number | null;
  sharpe_ratio: number | null; benchmark_return_pct: number | null; benchmark_max_drawdown_pct: number | null;
  trades: number; open_positions: number; win_rate_pct: number | null; avg_trade_pct: number | null;
  avg_hold_sessions: number | null; slot_usage_pct: number; fees_paid: number;
  equity_curve: { date: string; strategy: number; benchmark: number }[];
  trade_list: BacktestTrade[];
  disclosures: {
    window: { start: string; end: string; sessions: number }; warmup_sessions: number; fee_pct_per_side: number;
    slippage_pct: number; execution: string; benchmark: string; data: string; survivorship: string;
  };
  disclaimer: string;
}
export interface BacktestSummary {
  available: boolean; reason?: string; years?: number; total_return_pct?: number | null; annualized_return_pct?: number | null;
  max_drawdown_pct?: number | null; sharpe_ratio?: number | null; benchmark_return_pct?: number | null; trades?: number;
  win_rate_pct?: number | null; avg_hold_sessions?: number | null; window?: { start: string; end: string; sessions: number };
}
export interface SavedStrategy {
  id: number; name: string; description: string | null; spec: StrategySpec; rules: StrategyRules;
  last_backtest: BacktestSummary | null; deployment: { id: number; status: string } | null;
  created_at: string | null; updated_at: string | null;
}
export interface DeployPreview {
  strategy: { id: number; name: string }; mode: string; capital: number; available_cash: number; per_trade_amount: number;
  max_positions: number; timeframe: string; universe: string; entry: string; exits: string[]; sizing: string;
  last_backtest: BacktestSummary | null; warnings: string[]; problems: string[]; can_deploy: boolean;
}
export interface DeploymentRun { id: number; run_on: string; mode: string; orders: { side: string; symbol: string; quantity: number; price: number; reason: string }[]; notes: string[]; value: number | null }
export interface Deployment {
  id: number; strategy_id: number; strategy_name: string | null; status: "running" | "paused" | "stopped";
  capital: number; cash: number; value: number; pnl: number; pnl_pct: number | null; rules: StrategyRules;
  positions: { symbol: string; quantity: number; entry_price: number; entry_date: string; price: number | null; value: number; return_pct: number | null; sessions: number }[];
  last_run_on: string | null; created_at: string | null; runs: DeploymentRun[]; notes?: string[];
}
export interface ParseResult { spec: StrategySpec; source: "ai" | "rules"; notes: string[]; rules: StrategyRules }
export interface ApiTokenInfo { id: number; name: string; prefix: string; created_at: string | null; last_used_at: string | null; uses: number; revoked: boolean }

/** Strategies the user writes: describe, test, save, deploy on paper. */
export const strategies = {
  parse: (text: string) => post<ParseResult>(`${V1}/my-strategies/parse`, { text }),
  validate: (spec: StrategySpec) => post<{ spec: StrategySpec; rules: StrategyRules }>(`${V1}/my-strategies/validate`, spec),
  backtest: (spec: StrategySpec, years: 1 | 2 | 5 = 2) => post<StrategyBacktest>(`${V1}/my-strategies/backtest`, { spec, years }),
  list: () => request<{ strategies: SavedStrategy[] }>(`${V1}/my-strategies`),
  get: (id: number) => request<SavedStrategy>(`${V1}/my-strategies/${id}`),
  create: (spec: StrategySpec, description?: string | null) => post<SavedStrategy>(`${V1}/my-strategies`, { spec, description }),
  update: (id: number, spec: StrategySpec, description?: string | null) => put<SavedStrategy>(`${V1}/my-strategies/${id}`, { spec, description }),
  remove: (id: number) => del(`${V1}/my-strategies/${id}`),
  deployPreview: (id: number, capital: number) => request<DeployPreview>(`${V1}/my-strategies/${id}/deploy-preview${q({ capital })}`),
  deploy: (id: number, capital: number) => post<Deployment>(`${V1}/my-strategies/${id}/deploy`, { capital, confirm: true }),
  deployments: () => request<{ deployments: Deployment[] }>(`${V1}/my-strategies/deployments`),
  deployment: (id: number) => request<Deployment>(`${V1}/my-strategies/deployments/${id}`),
  runNow: (id: number) => post<{ result: { status: string; reason?: string }; deployment: Deployment }>(`${V1}/my-strategies/deployments/${id}/run`, {}),
  setStatus: (id: number, action: "pause" | "resume" | "stop", sell = true) =>
    post<Deployment>(`${V1}/my-strategies/deployments/${id}/${action}${q({ sell })}`, {}),
};

export const tokens = {
  list: () => request<{ tokens: ApiTokenInfo[] }>(`${V1}/me/tokens`),
  create: (name: string) => post<ApiTokenInfo & { token: string }>(`${V1}/me/tokens`, { name }),
  revoke: (id: number) => del(`${V1}/me/tokens/${id}`),
};
