// The report's at-a-glance bento, rendered with the component's exact demo styling
// (default colors, radii, Geist fonts, credit badge) but fed with the wallet's real
// closed trades: cumulative net PnL, trading rhythm, fee exposure and monthly PnL.
import { useEffect, useMemo } from "react";
import { AnalyticsBento, type AnalyticsBentoProps } from "@/components/ui/analytics-bento";
import type { Trade } from "./core/trades";
import { fmtPct, fmtUsd, LEVERAGE_BUCKETS, leverageBucket, type Summary } from "./core/stats";

/* Geist + Geist Mono, as in the demo */
function useFonts() {
  useEffect(() => {
    const id = "geist-fonts";
    if (document.getElementById(id)) return;
    const l = document.createElement("link");
    l.id = id;
    l.rel = "stylesheet";
    l.href = "https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600&family=Geist+Mono:wght@400;500&display=swap";
    document.head.appendChild(l);
  }, []);
}

const DAY = 86_400;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const dateLabel = (sec: number | null) =>
  sec == null ? "—" : new Date(sec * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric" });

const hourOf = (sec: number) => new Date(sec * 1000).getHours();

/* Demo palette, mapped onto the three fee types. */
const FEE_GROUPS = [
  { id: "trade", name: "Open / close", short: "open", color: "#7CFF5B", ink: "dark" as const },
  { id: "borrow", name: "Borrow", short: "borrow", color: "#FFB800", ink: "dark" as const },
  { id: "liq", name: "Liquidation", short: "liq", color: "#8B3DFF", ink: "light" as const },
];

const feeOf = (t: Trade, id: string) =>
  id === "trade" ? t.tradingFees : id === "borrow" ? t.borrowFees : t.liquidationFees;

type BentoData = Pick<AnalyticsBentoProps, "currency" | "revenue" | "sessions" | "categories" | "seasonality">;

function buildModel(trades: Trade[], summary: Summary): BentoData {
  const closed = trades.filter((t) => t.closeTime != null).sort((a, b) => (a.closeTime ?? 0) - (b.closeTime ?? 0));
  const lastTime = closed.length ? Math.max(...closed.map((t) => t.closeTime ?? t.openTime)) : Date.now() / 1000;
  const firstTime = closed.length ? Math.min(...closed.map((t) => t.openTime)) : lastTime - DAY;

  /* ---- revenue: the cumulative net PnL curve ---- */
  let acc = 0;
  const cumulative = [0, ...closed.map((t) => (acc += t.netPnl))];
  const step = Math.max(1, Math.ceil((cumulative.length - 1) / 29));
  const indexes = [...new Set([...cumulative.map((_, i) => i).filter((i) => i % step === 0), cumulative.length - 1])];
  const series = indexes.map((i) => ({
    label: i === 0 ? "start" : dateLabel(closed[i - 1]?.closeTime ?? null),
    value: cumulative[i],
  }));
  if (series.length < 2) {
    series.push({ label: "now", value: summary.netPnl });
  }

  /* ---- sessions: trades per hour, recent window vs the one before ---- */
  const longHistory = lastTime - firstTime >= 20 * DAY;
  const cutRecent = longHistory ? lastTime - 30 * DAY : firstTime + (lastTime - firstTime) / 2;
  const cutEarlier = longHistory ? lastTime - 60 * DAY : firstTime;
  const counts = (from: number, to: number) => {
    const out = new Array(25).fill(0) as number[];
    for (const t of closed) {
      if (t.openTime >= from && t.openTime < to) out[hourOf(t.openTime)]++;
    }
    out[24] = out[0];
    return out;
  };
  const recent = counts(cutRecent, lastTime + 1);
  const earlier = counts(cutEarlier, cutRecent);
  const recentN = recent.slice(0, 24).reduce((a, b) => a + b, 0);
  const earlierN = earlier.slice(0, 24).reduce((a, b) => a + b, 0);
  const change = earlierN ? (recentN - earlierN) / earlierN : null;
  const sessionLabels = longHistory
    ? { desktop: "Last 30 days", mobile: "Prior 30 days", prior: "Older", current: "recent trades" }
    : { desktop: "Recent", mobile: "Earlier", prior: "Prior", current: "recent trades" };

  /* ---- categories: fee treemap, leverage bucket × fee type ---- */
  const cut7 = lastTime - 7 * DAY;
  const cut30 = lastTime - 30 * DAY;
  const feeIn = (list: Trade[], id: string, from: number) =>
    list.reduce((a, t) => (t.closeTime != null && t.closeTime >= from ? a + feeOf(t, id) : a), 0);
  const byBucket = new Map<string, Trade[]>(LEVERAGE_BUCKETS.map((b) => [b, []]));
  for (const t of closed) byBucket.get(leverageBucket(t.leverage))!.push(t);
  const feeItems: AnalyticsBentoProps["categories"]["items"] = [];
  for (const [bucket, list] of byBucket) {
    if (!list.length) continue;
    for (const g of FEE_GROUPS) {
      const values = [feeIn(list, g.id, cut7), feeIn(list, g.id, cut30), feeIn(list, g.id, 0)];
      if (values[2] > 0.005) feeItems.push({ name: `${bucket} · ${g.short}`, group: g.id, values });
    }
  }
  feeItems.sort((a, b) => b.values[2] - a.values[2]);
  const periodSum = (p: number) => feeItems.reduce((a, i) => a + i.values[p], 0);
  const allFees = periodSum(2);
  const share = (p: number) => (allFees > 0 ? `${Math.round((periodSum(p) / allFees) * 100)}% of total` : "no fees");
  const feeDrag = summary.totalFees / Math.max(1, Math.abs(summary.grossPnl));
  const countSince = (from: number) => closed.filter((t) => (t.closeTime ?? 0) >= from).length;
  const feeTable = {
    columns: ["Fee type", "7 days", "30 days", "All time"],
    rows: FEE_GROUPS.map((g) => {
      const values = [
        closed.reduce((a, t) => (t.closeTime != null && t.closeTime >= cut7 ? a + feeOf(t, g.id) : a), 0),
        closed.reduce((a, t) => (t.closeTime != null && t.closeTime >= cut30 ? a + feeOf(t, g.id) : a), 0),
        closed.reduce((a, t) => a + feeOf(t, g.id), 0),
      ];
      return { label: g.name, values: values.map((v) => fmtUsd(v)) };
    }),
  };

  /* ---- seasonality: monthly net PnL, one radar per calendar year ---- */
  const byYear = new Map<number, Trade[]>();
  for (const t of closed) {
    const y = new Date((t.closeTime ?? t.openTime) * 1000).getFullYear();
    byYear.set(y, [...(byYear.get(y) ?? []), t]);
  }
  const years: AnalyticsBentoProps["seasonality"]["years"] = [...byYear.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([label, list]) => {
      const buckets = Array.from({ length: 12 }, () => ({ net: 0, n: 0 }));
      let wins = 0;
      for (const t of list) {
        const m = new Date((t.closeTime ?? t.openTime) * 1000).getMonth();
        buckets[m].net += t.netPnl;
        buckets[m].n++;
        if (t.netPnl > 0) wins++;
      }
      const active = buckets.map((b, i) => ({ ...b, i })).filter((b) => b.n > 0);
      const total = buckets.reduce((a, b) => a + b.net, 0);
      const best = active.length ? active.reduce((a, b) => (b.net > a.net ? b : a)) : null;
      const worst = active.length ? active.reduce((a, b) => (b.net < a.net ? b : a)) : null;
      const winTone = (list.length ? wins / list.length : 0) >= 0.5 ? "good" as const : "bad" as const;
      return {
        label: String(label),
        values: buckets.map((b) => b.net),
        stats: [
          {
            label: "Monthly average",
            value: total / Math.max(1, active.length),
            delta: `${fmtPct(list.length ? wins / list.length : 0)} win rate`,
            deltaTone: winTone,
            note: `${active.length} active months`,
          },
          {
            label: "Year total",
            value: total,
            delta: `${list.length} trades`,
            deltaTone: "neutral",
            note: `${fmtPct(list.length ? wins / list.length : 0)} winners`,
          },
        ],
        rows: [
          { label: "Best month", value: best ? `${MONTHS[best.i]} · ${fmtUsd(best.net, true)}` : "—" },
          { label: "Worst month", value: worst ? `${MONTHS[worst.i]} · ${fmtUsd(worst.net, true)}` : "—" },
        ],
      };
    });
  const seasonality: AnalyticsBentoProps["seasonality"] = years.length
    ? { title: "Monthly net PnL", axis: MONTHS, years }
    : {
        title: "Monthly net PnL",
        axis: MONTHS,
        years: [
          {
            label: String(new Date().getFullYear()),
            values: new Array(12).fill(0),
            stats: [
              { label: "Monthly average", value: 0, delta: "0% win rate", deltaTone: "neutral", note: "no closed trades" },
              { label: "Year total", value: 0, delta: "0 trades", deltaTone: "neutral", note: "0% winners" },
            ],
            rows: [
              { label: "Best month", value: "—" },
              { label: "Worst month", value: "—" },
            ],
          },
        ],
      };

  return {
    currency: "$",
    revenue: {
      label: "Net PnL after fees",
      value: summary.netPnl,
      delta: `${fmtPct(summary.winRate)} win rate`,
      deltaTone: summary.winRate >= 0.5 ? "good" : "bad",
      note: <>Fees {fmtUsd(summary.totalFees)} · gross {fmtUsd(summary.grossPnl, true)}</>,
      caption: "Cumulative net PnL",
      series,
    },
    sessions: {
      label: "Trades by hour",
      value: summary.trades,
      delta: change == null ? `${recentN} recent` : `${change >= 0 ? "+" : "−"}${fmtPct(Math.abs(change))} vs prior`,
      deltaTone: change == null ? "neutral" : change >= 0 ? "good" : "bad",
      note: longHistory ? "Opening hour · last 30 days vs prior 30" : "Opening hour · recent half vs earlier half",
      desktop: [recent],
      mobile: [earlier],
      labels: sessionLabels,
    },
    categories: {
      title: "Fee exposure by leverage",
      groups: FEE_GROUPS.map((g) => ({ id: g.id, name: g.name, color: g.color, ink: g.ink })),
      periods: [
        { label: "7 days", total: periodSum(0), delta: share(0), deltaTone: "neutral", compare: `${countSince(cut7)} trades` },
        { label: "30 days", total: periodSum(1), delta: share(1), deltaTone: "neutral", compare: `${countSince(cut30)} trades` },
        { label: "All time", total: allFees, delta: `${fmtPct(feeDrag)} fee drag`, deltaTone: "bad", compare: `${summary.trades} trades` },
      ],
      items: feeItems,
      table: feeTable,
    },
    seasonality,
  };
}

export function AnalyticsOverview({ trades, summary }: { trades: Trade[]; summary: Summary }) {
  useFonts();
  const model = useMemo(() => buildModel(trades, summary), [trades, summary]);
  return (
    <section
      className="report-bento dark"
      style={{
        backgroundImage: "radial-gradient(circle, color-mix(in oklab, #fafafa 7%, transparent) 0 1px, transparent 1.4px)",
        backgroundSize: "20px 13px",
        backgroundPosition: "-6px -1px",
      }}
    >
      <AnalyticsBento {...model} className="mx-auto max-w-[1240px]" />
    </section>
  );
}
