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
export const HOUR_BUCKETS = ["00h–04h", "04h–08h", "08h–12h", "12h–16h", "16h–20h", "20h–24h"];
export const hourBucket = (t: Trade) => HOUR_BUCKETS[Math.floor(new Date(t.openTime * 1000).getHours() / 4)];

export const WEEKDAYS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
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
  const s = Math.abs(x).toLocaleString("fr-FR", { maximumFractionDigits: Math.abs(x) < 100 ? 2 : 0 });
  const sign = x < 0 ? "−" : signed && x > 0 ? "+" : "";
  return `${sign}${s} $`;
};
export const fmtPct = (x: number) => `${Math.round(x * 100)} %`;
export function fmtDuration(sec: number | null): string {
  if (sec == null) return "—";
  if (sec < 3600) return `${Math.round(sec / 60)} min`;
  if (sec < 86400) return `${(sec / 3600).toFixed(1).replace(".", ",")} h`;
  return `${(sec / 86400).toFixed(1).replace(".", ",")} j`;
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
      title: "Pas assez de trades pour conclure",
      detail: `Seulement ${trades.length} trade(s) clôturé(s) trouvé(s). Les tendances ci-dessous sont à prendre avec des pincettes.`,
    });
  }
  const s = summarize(trades);
  const b = breakdowns(trades);

  // Fees vs profits.
  if (s.totalFees > 0) {
    if (s.grossPnl > 0 && s.netPnl <= 0) {
      out.push({
        level: "bad",
        title: "Les frais mangent tout ton edge",
        detail: `Avant frais tu gagnes ${fmtUsd(s.grossPnl, true)}, mais ${fmtUsd(s.totalFees)} de frais te font finir à ${fmtUsd(s.netPnl, true)}.`,
      });
    } else if (s.grossPnl > 0) {
      out.push({
        level: s.totalFees / s.grossPnl > 0.3 ? "warn" : "info",
        title: `Les frais coûtent ${fmtPct(s.totalFees / s.grossPnl)} de tes gains bruts`,
        detail: `${fmtUsd(s.totalFees)} de frais au total, dont ${fmtUsd(s.borrowFees)} d'intérêts d'emprunt (borrow) et ${fmtUsd(s.tradingFees)} d'ouverture/fermeture.`,
      });
    } else {
      out.push({
        level: "warn",
        title: `${fmtUsd(s.totalFees)} de frais en plus de tes pertes`,
        detail: `Perte brute ${fmtUsd(s.grossPnl, true)}, et les frais (${fmtUsd(s.borrowFees)} de borrow, ${fmtUsd(s.tradingFees)} d'ouverture/fermeture) l'aggravent.`,
      });
    }
  }
  if (s.borrowFees > 0 && s.totalFees > 0 && s.borrowFees / s.totalFees > 0.4) {
    out.push({
      level: "warn",
      title: "Tu paies beaucoup d'intérêts d'emprunt",
      detail: `${fmtPct(s.borrowFees / s.totalFees)} de tes frais sont du borrow horaire : tes positions restent ouvertes longtemps.`,
    });
  }

  // Liquidations.
  if (s.liquidations > 0) {
    out.push({
      level: "bad",
      title: `${s.liquidations} liquidation(s) sur ${s.trades} trades (${fmtPct(s.liquidations / s.trades)})`,
      detail: `Elles t'ont coûté ${fmtUsd(s.liquidationLoss, true)} au total, frais de liquidation compris (${fmtUsd(s.liquidationFees)}).`,
    });
  }

  // Leverage.
  const lev = extremes(b.leverage, trades, (t) => leverageBucket(t.leverage));
  if (lev && lev.worst.avgNet < 0 && lev.worst.key !== lev.best.key) {
    out.push({
      level: "bad",
      title: `Ton levier qui te coûte le plus : ${lev.worst.key}`,
      detail: `${lev.worst.n} trades, ${fmtPct(lev.worst.winRate)} gagnants, ${fmtUsd(lev.worst.avgNet, true)} en moyenne par trade (${fmtPct(lev.worst.liqRate)} liquidés). À ${lev.best.key} : ${fmtUsd(lev.best.avgNet, true)} par trade.`,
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
        title: "Au-dessus de ×20, tu te fais liquider beaucoup plus",
        detail: `${fmtPct(hl)} de liquidations au-dessus de ×20 (${high.length} trades), contre ${fmtPct(ll)} en dessous (${low.length} trades).`,
      });
    }
  }

  // Asset, hour, side.
  const asset = extremes(b.asset, trades, (t) => t.asset);
  if (asset && asset.worst.avgNet < 0) {
    out.push({
      level: "warn",
      title: `Ton pire actif : ${asset.worst.key}`,
      detail: `${asset.worst.n} trades, ${fmtUsd(asset.worst.netPnl, true)} au total (${fmtPct(asset.worst.winRate)} gagnants). Meilleur : ${asset.best.key} (${fmtUsd(asset.best.netPnl, true)}).`,
    });
  }
  const hour = extremes(b.hour, trades, hourBucket);
  if (hour && hour.worst.avgNet < 0) {
    out.push({
      level: "warn",
      title: `Tes pires heures : ${hour.worst.key}`,
      detail: `${hour.worst.n} trades ouverts sur ce créneau, ${fmtUsd(hour.worst.avgNet, true)} en moyenne. Ton meilleur créneau : ${hour.best.key} (${fmtUsd(hour.best.avgNet, true)} par trade). Heure locale de ton navigateur.`,
    });
  }
  const side = extremes(b.side, trades, (t) => (t.side === "long" ? "Long" : "Short"));
  if (side && side.worst.avgNet < 0 && side.best.avgNet > 0) {
    out.push({
      level: "info",
      title: `Tu es meilleur en ${side.best.key.toLowerCase()} qu'en ${side.worst.key.toLowerCase()}`,
      detail: `${side.best.key} : ${fmtUsd(side.best.avgNet, true)} par trade (${side.best.n}). ${side.worst.key} : ${fmtUsd(side.worst.avgNet, true)} par trade (${side.worst.n}).`,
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
      title: "Tu laisses courir tes pertes",
      detail: `Durée médiane d'un trade perdant : ${fmtDuration(ml)}, contre ${fmtDuration(mw)} pour un gagnant. Tu coupes vite tes gains et tu gardes tes pertes.`,
    });
  }

  if (s.trades >= MIN_SAMPLE && s.netPnl > 0 && s.liquidations === 0) {
    out.push({
      level: "good",
      title: "Bilan positif et aucune liquidation",
      detail: `${fmtUsd(s.netPnl, true)} net après tous les frais sur ${s.trades} trades.`,
    });
  }
  return out;
}
