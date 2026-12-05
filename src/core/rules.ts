// Personal rules, proven on the trader's own history: "what would my PnL have been if I had never done X?"
// Counterfactual = drop the trades that break the rule. This assumes the dropped trades did not change the others
// (no compounding, no knock-on decisions): an estimate, shown as such in the UI.
import { HOUR_BUCKETS, hourBucket } from "./stats";
import { revengeTriggers, TILT_WINDOW_MIN } from "./tilt";
import type { Trade } from "./trades";

export type Rule =
  | { kind: "maxLeverage"; max: number }
  | { kind: "noHours"; bucket: string }
  | { kind: "noAsset"; asset: string }
  | { kind: "noRevenge"; windowMin: number };

export interface RuleResult {
  rule: Rule;
  label: string;
  /** Trades that break the rule. */
  broken: number;
  /** PnL saved by skipping them: −Σ net of the broken trades. */
  saved: number;
  /** Same computation on the most recent 30 % of trades only (out-of-sample check). */
  recentBroken: number;
  recentSaved: number;
  /** The rule also saves money on recent trades. */
  holdsRecently: boolean;
}

export interface PlanContext {
  leverage: number;
  asset: string;
  /** Unix seconds of the planned open (now by default). */
  time: number;
  /** Close time and net PnL of the last closed trade, to check the revenge rule. */
  lastClose?: { time: number; netPnl: number };
}

const LEVERAGE_CAPS = [5, 10, 15, 20, 30, 50];
/** A rule must concern at least this many trades, and at most this share of them (a rule that bans everything is useless). */
const MIN_BROKEN = 10;
const MAX_BROKEN_SHARE = 0.6;
const RECENT_SHARE = 0.3;

export function ruleLabel(r: Rule): string {
  switch (r.kind) {
    case "maxLeverage":
      return `Jamais au-dessus de ×${r.max}`;
    case "noHours":
      return `Pas de trade entre ${r.bucket.replace("–", " et ")} (heure locale)`;
    case "noAsset":
      return `Ne plus trader ${r.asset}`;
    case "noRevenge":
      return `Attendre ${r.windowMin} min après une perte avant de retrader`;
  }
}

/** Which of `trades` break the rule. `revenge` = ids of revenge trades (precomputed on the full history). */
function breaks(rule: Rule, t: Trade, revenge: Set<string>): boolean {
  switch (rule.kind) {
    case "maxLeverage":
      return t.leverage > rule.max;
    case "noHours":
      return hourBucket(t) === rule.bucket;
    case "noAsset":
      return t.asset === rule.asset;
    case "noRevenge":
      return revenge.has(t.id);
  }
}

export function evaluateRule(rule: Rule, trades: Trade[]): RuleResult {
  const revenge = new Set(revengeTriggers(trades, rule.kind === "noRevenge" ? rule.windowMin : TILT_WINDOW_MIN).keys());
  const byOpen = [...trades].sort((a, b) => a.openTime - b.openTime);
  const recent = byOpen.slice(Math.floor(byOpen.length * (1 - RECENT_SHARE)));
  const broken = trades.filter((t) => breaks(rule, t, revenge));
  const recentBroken = recent.filter((t) => breaks(rule, t, revenge));
  const saved = -broken.reduce((a, t) => a + t.netPnl, 0);
  const recentSaved = -recentBroken.reduce((a, t) => a + t.netPnl, 0);
  return {
    rule,
    label: ruleLabel(rule),
    broken: broken.length,
    saved,
    recentBroken: recentBroken.length,
    recentSaved,
    holdsRecently: recentBroken.length > 0 && recentSaved > 0,
  };
}

/**
 * The rules that would have saved the most money, at most one per family (leverage, hours, asset, revenge).
 * Only rules that also hold on the most recent trades are kept, to limit over-fitting to the past.
 */
export function bestRules(trades: Trade[], max = 3): RuleResult[] {
  const assets = [...new Set(trades.map((t) => t.asset))];
  const families: Rule[][] = [
    LEVERAGE_CAPS.map((m) => ({ kind: "maxLeverage", max: m }) as Rule),
    HOUR_BUCKETS.map((b) => ({ kind: "noHours", bucket: b }) as Rule),
    assets.length > 1 ? assets.map((a) => ({ kind: "noAsset", asset: a }) as Rule) : [],
    [{ kind: "noRevenge", windowMin: TILT_WINDOW_MIN }],
  ];
  const picks: RuleResult[] = [];
  for (const family of families) {
    const ok = family
      .map((r) => evaluateRule(r, trades))
      .filter((r) => r.saved > 0 && r.holdsRecently && r.broken >= MIN_BROKEN && r.broken <= trades.length * MAX_BROKEN_SHARE)
      .sort((a, b) => b.saved - a.saved);
    if (ok.length) picks.push(ok[0]);
  }
  return picks.sort((a, b) => b.saved - a.saved).slice(0, max);
}

/** Rules the planned trade would break. */
export function violations(rules: RuleResult[], plan: PlanContext): RuleResult[] {
  const hour = HOUR_BUCKETS[Math.floor(new Date(plan.time * 1000).getHours() / 4)];
  return rules.filter(({ rule }) => {
    switch (rule.kind) {
      case "maxLeverage":
        return plan.leverage > rule.max;
      case "noHours":
        return hour === rule.bucket;
      case "noAsset":
        return plan.asset === rule.asset;
      case "noRevenge":
        return !!plan.lastClose && plan.lastClose.netPnl < 0 && plan.time - plan.lastClose.time <= rule.windowMin * 60;
    }
  });
}
