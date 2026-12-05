// Revenge trading ("tilt"): trades opened shortly after a losing trade closed, compared with all the others.
import { median, welchT } from "./stats";
import type { Trade } from "./trades";

/** A trade opened within this delay after a loss closed counts as a revenge trade. Fixed, not tuned per wallet. */
export const TILT_WINDOW_MIN = 15;
/** Below this many revenge trades (or normal trades) we draw no conclusion. */
export const TILT_MIN_SAMPLE = 8;

export interface GroupStats {
  n: number;
  winRate: number;
  avgNet: number;
  sumNet: number;
  liqRate: number;
  avgLeverage: number;
}

export interface TiltReport {
  windowMin: number;
  revenge: GroupStats;
  normal: GroupStats;
  /** Ids of the revenge trades. */
  revengeIds: Set<string>;
  /** Median delay between the losing close and the revenge open (seconds). */
  medianDelaySec: number | null;
  /** Revenge leverage divided by the leverage of the loss that triggered it (median). */
  leverageRatio: number | null;
  /** Revenge trades triggered by a liquidation. */
  afterLiquidation: GroupStats;
  /** What revenge trades cost compared with trading them like the trader's other trades: sumNet − n·normal.avgNet. */
  excessLoss: number;
  /** Welch t-statistic of the difference in average net PnL (revenge − normal). */
  t: number;
  /** Enough data and a clear difference (|t| ≥ 2). */
  significant: boolean;
  /** How much the data supports the difference: nette (|t| ≥ 2), probable (|t| ≥ 1.5), faible otherwise. */
  strength: "nette" | "probable" | "faible";
}

function stats(ts: Trade[]): GroupStats {
  const n = ts.length;
  const sumNet = ts.reduce((a, t) => a + t.netPnl, 0);
  return {
    n,
    winRate: n ? ts.filter((t) => t.netPnl > 0).length / n : 0,
    avgNet: n ? sumNet / n : 0,
    sumNet,
    liqRate: n ? ts.filter((t) => t.status === "liquidated").length / n : 0,
    avgLeverage: n ? ts.reduce((a, t) => a + t.leverage, 0) / n : 0,
  };
}

/**
 * The losing trade that "triggers" each trade: the most recent loss that closed at most `windowMin` minutes
 * before it opened (any asset, any position). Trades must be closed and analysable.
 */
export function revengeTriggers(trades: Trade[], windowMin = TILT_WINDOW_MIN): Map<string, Trade> {
  const losses = trades
    .filter((t) => t.closeTime != null && t.netPnl < 0)
    .sort((a, b) => (a.closeTime ?? 0) - (b.closeTime ?? 0));
  const out = new Map<string, Trade>();
  for (const t of trades) {
    let trigger: Trade | undefined;
    for (const l of losses) {
      if (l.id === t.id) continue;
      const close = l.closeTime ?? 0;
      if (close > t.openTime) break;
      if (t.openTime - close <= windowMin * 60) trigger = l;
    }
    if (trigger) out.set(t.id, trigger);
  }
  return out;
}

export function tiltReport(trades: Trade[], windowMin = TILT_WINDOW_MIN): TiltReport {
  const triggers = revengeTriggers(trades, windowMin);
  const revenge = trades.filter((t) => triggers.has(t.id));
  const normal = trades.filter((t) => !triggers.has(t.id));
  const r = stats(revenge);
  const nm = stats(normal);
  const delays = revenge.map((t) => t.openTime - (triggers.get(t.id)!.closeTime ?? t.openTime));
  const ratios = revenge
    .map((t) => {
      const l = triggers.get(t.id)!;
      return l.leverage > 0 ? t.leverage / l.leverage : NaN;
    })
    .filter(Number.isFinite);
  const t = welchT(
    revenge.map((x) => x.netPnl),
    normal.map((x) => x.netPnl),
  );
  const enough = r.n >= TILT_MIN_SAMPLE && nm.n >= TILT_MIN_SAMPLE;
  return {
    windowMin,
    revenge: r,
    normal: nm,
    revengeIds: new Set(revenge.map((x) => x.id)),
    medianDelaySec: median(delays),
    leverageRatio: median(ratios),
    afterLiquidation: stats(revenge.filter((x) => triggers.get(x.id)!.status === "liquidated")),
    excessLoss: r.sumNet - r.n * nm.avgNet,
    t,
    significant: enough && Math.abs(t) >= 2,
    strength: enough && Math.abs(t) >= 2 ? "nette" : enough && Math.abs(t) >= 1.5 ? "probable" : "faible",
  };
}
