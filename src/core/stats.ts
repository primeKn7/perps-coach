// Aggregate statistics and "bad habit" insights over closed trades.
import type { Trade } from "./trades";

/** Groups smaller than this are shown but never used to draw conclusions. */
export const MIN_SAMPLE = 5;

export interface Summary {
  trades: number;
  wins: number;
  winRate: number;
  grossPnl: number;
  netPnl: number;
  tradingFees: number;
  borrowFees: number;
  liquidationFees: number;
  totalFees: number;
  liquidations: number;
  /** Net PnL lost on liquidated trades. */
  liquidationLoss: number;
  volumeUsd: number;
  avgLeverage: number;
  firstTrade: number | null;
  lastTrade: number | null;
}

export interface GroupRow {
  key: string;
  n: number;
  wins: number;
  winRate: number;
  netPnl: number;
  avgNet: number;
  fees: number;
  liquidations: number;
  liqRate: number;
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** Welch t-statistic for the difference of two means (a − b). 0 when either sample is too small. */
export function welchT(a: number[], b: number[]): number {
  if (a.length < 2 || b.length < 2) return 0;
  const mean = (xs: number[]) => sum(xs) / xs.length;
  const variance = (xs: number[], m: number) => sum(xs.map((x) => (x - m) ** 2)) / (xs.length - 1);
  const ma = mean(a);
  const mb = mean(b);
  const se = Math.sqrt(variance(a, ma) / a.length + variance(b, mb) / b.length);
  return se > 0 ? (ma - mb) / se : 0;
}

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function summarize(trades: Trade[]): Summary {
  const wins = trades.filter((t) => t.netPnl > 0).length;
  const liq = trades.filter((t) => t.status === "liquidated");
  const times = trades.map((t) => t.openTime);
  return {
    trades: trades.length,
    wins,
    winRate: trades.length ? wins / trades.length : 0,
    grossPnl: sum(trades.map((t) => t.grossPnl)),
    netPnl: sum(trades.map((t) => t.netPnl)),
    tradingFees: sum(trades.map((t) => t.tradingFees)),
    borrowFees: sum(trades.map((t) => t.borrowFees)),
    liquidationFees: sum(trades.map((t) => t.liquidationFees)),
    totalFees: sum(trades.map((t) => t.totalFees)),
    liquidations: liq.length,
    liquidationLoss: sum(liq.map((t) => t.netPnl)),
    volumeUsd: sum(trades.map((t) => t.maxSizeUsd)),
    avgLeverage: trades.length ? sum(trades.map((t) => t.leverage)) / trades.length : 0,
    firstTrade: times.length ? Math.min(...times) : null,
    lastTrade: times.length ? Math.max(...times) : null,
  };
}

export function groupBy(trades: Trade[], keyOf: (t: Trade) => string, order?: string[]): GroupRow[] {
  const groups = new Map<string, Trade[]>();
  for (const t of trades) {
    const k = keyOf(t);
    groups.set(k, [...(groups.get(k) ?? []), t]);
  }
  const keys = order ? order.filter((k) => groups.has(k)) : [...groups.keys()].sort();
  return keys.map((key) => {
    const g = groups.get(key)!;
    const wins = g.filter((t) => t.netPnl > 0).length;
    const liquidations = g.filter((t) => t.status === "liquidated").length;
    const netPnl = sum(g.map((t) => t.netPnl));
    return {
      key,
      n: g.length,
      wins,
      winRate: wins / g.length,
      netPnl,
      avgNet: netPnl / g.length,
      fees: sum(g.map((t) => t.totalFees)),
      liquidations,
      liqRate: liquidations / g.length,
    };
  });
}

export const LEVERAGE_BUCKETS = ["≤ 5×", "5–10×", "10–20×", "20–50×", "> 50×"];
export function leverageBucket(lev: number): string {
  if (lev <= 5) return LEVERAGE_BUCKETS[0];
  if (lev <= 10) return LEVERAGE_BUCKETS[1];
  if (lev <= 20) return LEVERAGE_BUCKETS[2];
  if (lev <= 50) return LEVERAGE_BUCKETS[3];
  return LEVERAGE_BUCKETS[4];
}

/** 4-hour blocks in the viewer's local time zone, so samples stay large enough. */
export const HOUR_BUCKETS = ["00:00–04:00", "04:00–08:00", "08:00–12:00", "12:00–16:00", "16:00–20:00", "20:00–24:00"];
export const hourBucket = (t: Trade) => HOUR_BUCKETS[Math.floor(new Date(t.openTime * 1000).getHours() / 4)];

export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export const weekday = (t: Trade) => WEEKDAYS[(new Date(t.openTime * 1000).getDay() + 6) % 7];

export const DURATION_BUCKETS = ["< 15 min", "15 min – 1 h", "1 h – 6 h", "6 h – 24 h", "> 24 h"];
export function durationBucket(t: Trade): string {
  const m = (t.durationSec ?? 0) / 60;
  if (m < 15) return DURATION_BUCKETS[0];
  if (m < 60) return DURATION_BUCKETS[1];
  if (m < 360) return DURATION_BUCKETS[2];
  if (m < 1440) return DURATION_BUCKETS[3];
  return DURATION_BUCKETS[4];
}

export interface Breakdowns {
  leverage: GroupRow[];
  asset: GroupRow[];
  side: GroupRow[];
  hour: GroupRow[];
  weekday: GroupRow[];
  duration: GroupRow[];
}

export function breakdowns(trades: Trade[]): Breakdowns {
  return {
    leverage: groupBy(trades, (t) => leverageBucket(t.leverage), LEVERAGE_BUCKETS),
    asset: groupBy(trades, (t) => t.asset),
    side: groupBy(trades, (t) => (t.side === "long" ? "Long" : "Short"), ["Long", "Short"]),
    hour: groupBy(trades, hourBucket, HOUR_BUCKETS),
    weekday: groupBy(trades, weekday, WEEKDAYS),
    duration: groupBy(trades, durationBucket, DURATION_BUCKETS),
  };
}

// ---------------------------------------------------------------- insights

export interface Insight {
  level: "bad" | "warn" | "good" | "info";
  title: string;
  detail: string;
}

export const fmtUsd = (x: number, signed = false) => {
  const s = Math.abs(x).toLocaleString("en-US", { maximumFractionDigits: Math.abs(x) < 100 ? 2 : 0 });
  const sign = x < 0 ? "−" : signed && x > 0 ? "+" : "";
  return `${sign}$${s}`;
};
export const fmtPct = (x: number) => `${Math.round(x * 100)}%`;
export function fmtDuration(sec: number | null): string {
  if (sec == null) return "—";
  if (sec < 3600) return `${Math.round(sec / 60)} min`;
  if (sec < 86400) return `${(sec / 3600).toFixed(1)} h`;
  return `${(sec / 86400).toFixed(1)} d`;
}

/**
 * Worst and best groups with enough trades to mean something. With 6 hour blocks or several assets there is always
 * a "worst" one by pure chance, so the worst group must also differ clearly from the rest (|Welch t| ≥ 2).
 */
function extremes(rows: GroupRow[], trades: Trade[], keyOf: (t: Trade) => string) {
  const ok = rows.filter((r) => r.n >= MIN_SAMPLE);
  if (ok.length < 2) return null;
  const sorted = [...ok].sort((a, b) => a.avgNet - b.avgNet);
  const worst = sorted[0];
  const inWorst = trades.filter((t) => keyOf(t) === worst.key).map((t) => t.netPnl);
  const rest = trades.filter((t) => keyOf(t) !== worst.key).map((t) => t.netPnl);
  if (Math.abs(welchT(inWorst, rest)) < 2) return null;
  return { worst, best: sorted[sorted.length - 1] };
}

export function insights(trades: Trade[]): Insight[] {
  const out: Insight[] = [];
  if (trades.length < MIN_SAMPLE) {
    out.push({
      level: "info",
      title: "Not enough trades to conclude",
      detail: `Only ${trades.length} closed trade(s) found. Take the trends below with a grain of salt.`,
    });
  }
  const s = summarize(trades);
  const b = breakdowns(trades);

  // Fees vs profits.
  if (s.totalFees > 0) {
    if (s.grossPnl > 0 && s.netPnl <= 0) {
      out.push({
        level: "bad",
        title: "Fees eat your whole edge",
        detail: `Before fees you make ${fmtUsd(s.grossPnl, true)}, but ${fmtUsd(s.totalFees)} of fees leave you at ${fmtUsd(s.netPnl, true)}.`,
      });
    } else if (s.grossPnl > 0) {
      out.push({
        level: s.totalFees / s.grossPnl > 0.3 ? "warn" : "info",
        title: `Fees cost ${fmtPct(s.totalFees / s.grossPnl)} of your gross gains`,
        detail: `${fmtUsd(s.totalFees)} of fees in total: ${fmtUsd(s.borrowFees)} of borrow interest and ${fmtUsd(s.tradingFees)} of open/close fees.`,
      });
    } else {
      out.push({
        level: "warn",
        title: `${fmtUsd(s.totalFees)} of fees on top of your losses`,
        detail: `Gross loss ${fmtUsd(s.grossPnl, true)}, and fees (${fmtUsd(s.borrowFees)} borrow, ${fmtUsd(s.tradingFees)} open/close) make it worse.`,
      });
    }
  }
  if (s.borrowFees > 0 && s.totalFees > 0 && s.borrowFees / s.totalFees > 0.4) {
    out.push({
      level: "warn",
      title: "You pay a lot of borrow interest",
      detail: `${fmtPct(s.borrowFees / s.totalFees)} of your fees are hourly borrow: your positions stay open a long time.`,
    });
  }

  // Liquidations.
  if (s.liquidations > 0) {
    out.push({
      level: "bad",
      title: `${s.liquidations} liquidation(s) out of ${s.trades} trades (${fmtPct(s.liquidations / s.trades)})`,
      detail: `They cost you ${fmtUsd(s.liquidationLoss, true)} in total, liquidation fees included (${fmtUsd(s.liquidationFees)}).`,
    });
  }

  // Leverage.
  const lev = extremes(b.leverage, trades, (t) => leverageBucket(t.leverage));
  if (lev && lev.worst.avgNet < 0 && lev.worst.key !== lev.best.key) {
    out.push({
      level: "bad",
      title: `The leverage that costs you the most: ${lev.worst.key}`,
      detail: `${lev.worst.n} trades, ${fmtPct(lev.worst.winRate)} winners, ${fmtUsd(lev.worst.avgNet, true)} per trade on average (${fmtPct(lev.worst.liqRate)} liquidated). At ${lev.best.key}: ${fmtUsd(lev.best.avgNet, true)} per trade.`,
    });
  }
  const high = trades.filter((t) => t.leverage > 20);
  const low = trades.filter((t) => t.leverage <= 20);
  if (high.length >= MIN_SAMPLE && low.length >= MIN_SAMPLE) {
    const hl = high.filter((t) => t.status === "liquidated").length / high.length;
    const ll = low.filter((t) => t.status === "liquidated").length / low.length;
    if (hl > ll + 0.05) {
      out.push({
        level: "warn",
        title: "Above 20×, you get liquidated far more often",
        detail: `${fmtPct(hl)} liquidated above 20× (${high.length} trades), against ${fmtPct(ll)} below (${low.length} trades).`,
      });
    }
  }

  // Asset, hour, side.
  const asset = extremes(b.asset, trades, (t) => t.asset);
  if (asset && asset.worst.avgNet < 0) {
    out.push({
      level: "warn",
      title: `Your worst asset: ${asset.worst.key}`,
      detail: `${asset.worst.n} trades, ${fmtUsd(asset.worst.netPnl, true)} in total (${fmtPct(asset.worst.winRate)} winners). Best: ${asset.best.key} (${fmtUsd(asset.best.netPnl, true)}).`,
    });
  }
  const hour = extremes(b.hour, trades, hourBucket);
  if (hour && hour.worst.avgNet < 0) {
    out.push({
      level: "warn",
      title: `Your worst hours: ${hour.worst.key}`,
      detail: `${hour.worst.n} trades opened in this slot, ${fmtUsd(hour.worst.avgNet, true)} on average. Your best slot: ${hour.best.key} (${fmtUsd(hour.best.avgNet, true)} per trade). Your browser's local time.`,
    });
  }
  const side = extremes(b.side, trades, (t) => (t.side === "long" ? "Long" : "Short"));
  if (side && side.worst.avgNet < 0 && side.best.avgNet > 0) {
    out.push({
      level: "info",
      title: `You do better ${side.best.key.toLowerCase()} than ${side.worst.key.toLowerCase()}`,
      detail: `${side.best.key}: ${fmtUsd(side.best.avgNet, true)} per trade (${side.best.n}). ${side.worst.key}: ${fmtUsd(side.worst.avgNet, true)} per trade (${side.worst.n}).`,
    });
  }

  // Holding time: do losers run longer than winners?
  const winners = trades.filter((t) => t.netPnl > 0).map((t) => t.durationSec ?? 0);
  const losers = trades.filter((t) => t.netPnl <= 0).map((t) => t.durationSec ?? 0);
  const mw = median(winners);
  const ml = median(losers);
  if (winners.length >= MIN_SAMPLE && losers.length >= MIN_SAMPLE && mw != null && ml != null && ml > mw * 1.5) {
    out.push({
      level: "warn",
      title: "You let your losers run",
      detail: `Median duration of a losing trade: ${fmtDuration(ml)}, against ${fmtDuration(mw)} for a winner. You cut your winners early and hold your losers.`,
    });
  }

  if (s.trades >= MIN_SAMPLE && s.netPnl > 0 && s.liquidations === 0) {
    out.push({
      level: "good",
      title: "Profitable and never liquidated",
      detail: `${fmtUsd(s.netPnl, true)} net after every fee over ${s.trades} trades.`,
    });
  }
  return out;
}
