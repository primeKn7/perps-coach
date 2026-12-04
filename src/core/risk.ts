// Personal pre-trade risk, estimated from the trader's own closed trades only.
import { median } from "./stats";
import type { Trade } from "./trades";

export interface PlannedTrade {
  leverage: number;
  asset?: string;
  side?: "long" | "short";
}

export interface RateEstimate {
  /** Events (liquidations or wins) among n. */
  k: number;
  n: number;
  /** Raw rate k / n (null when n = 0). */
  raw: number | null;
  /** Rate shrunk towards the trader's overall rate: stable on small samples. */
  smoothed: number;
  /** 95 % Wilson interval on the raw rate. */
  low: number;
  high: number;
}

export interface RiskEstimate {
  /** Leverage range considered "similar" to the planned trade. */
  range: [number, number];
  /** Similar trades (leverage range + asset/side filters when they leave enough data). */
  similar: Trade[];
  filters: string[];
  liquidation: RateEstimate;
  win: RateEstimate;
  avgNet: number | null;
  avgFees: number | null;
  medianDurationSec: number | null;
  /** Price move against the position that wipes the collateral, ignoring fees: ≈ 1 / leverage. */
  adverseMoveToLiquidation: number;
  confidence: "aucune" | "faible" | "moyenne" | "bonne";
}

/** Weight of the prior, in "virtual trades". */
const PRIOR_STRENGTH = 5;
const MIN_FILTERED = 8;

export function wilson(k: number, n: number, z = 1.96): [number, number] {
  if (n === 0) return [0, 1];
  const p = k / n;
  const d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d;
  const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [Math.max(0, c - h), Math.min(1, c + h)];
}

/** Beta-binomial shrinkage: (k + m·p0) / (n + m). */
export function rate(k: number, n: number, prior: number): RateEstimate {
  const [low, high] = wilson(k, n);
  return {
    k,
    n,
    raw: n ? k / n : null,
    smoothed: (k + PRIOR_STRENGTH * prior) / (n + PRIOR_STRENGTH),
    low,
    high,
  };
}

export function estimateRisk(trades: Trade[], plan: PlannedTrade): RiskEstimate {
  const closed = trades.filter((t) => t.status !== "open" && t.leverage > 0);
  const range: [number, number] = [plan.leverage / 1.5, plan.leverage * 1.5];
  let similar = closed.filter((t) => t.leverage >= range[0] && t.leverage <= range[1]);
  const filters = [`levier ×${range[0].toFixed(1)}–×${range[1].toFixed(1)}`];

  // Narrow down by asset and side only when it still leaves a usable sample.
  if (plan.asset) {
    const f = similar.filter((t) => t.asset === plan.asset);
    if (f.length >= MIN_FILTERED) {
      similar = f;
      filters.push(plan.asset);
    }
  }
  if (plan.side) {
    const f = similar.filter((t) => t.side === plan.side);
    if (f.length >= MIN_FILTERED) {
      similar = f;
      filters.push(plan.side);
    }
  }

  // Priors: the trader's overall rates (Laplace-smoothed so they are never 0 or 1).
  const allLiq = closed.filter((t) => t.status === "liquidated").length;
  const allWin = closed.filter((t) => t.netPnl > 0).length;
  const liqPrior = (allLiq + 1) / (closed.length + 2);
  const winPrior = (allWin + 1) / (closed.length + 2);

  const n = similar.length;
  const k = similar.filter((t) => t.status === "liquidated").length;
  const w = similar.filter((t) => t.netPnl > 0).length;
  return {
    range,
    similar,
    filters,
    liquidation: rate(k, n, liqPrior),
    win: rate(w, n, winPrior),
    avgNet: n ? similar.reduce((a, t) => a + t.netPnl, 0) / n : null,
    avgFees: n ? similar.reduce((a, t) => a + t.totalFees, 0) / n : null,
    medianDurationSec: median(similar.map((t) => t.durationSec ?? 0)),
    adverseMoveToLiquidation: 1 / Math.max(plan.leverage, 1),
    confidence: n === 0 ? "aucune" : n < 10 ? "faible" : n < 30 ? "moyenne" : "bonne",
  };
}
