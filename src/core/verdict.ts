// The coach's verdict: one sentence on where the trader stands, and the single leak worth fixing first.
import type { RuleResult } from "./rules";
import type { Summary } from "./stats";
import { TILT_MIN_SAMPLE, type TiltReport } from "./tilt";

export type Leak =
  | { kind: "revenge"; amount: number; trades: number; windowMin: number; medianDelaySec: number | null }
  | { kind: "rule"; amount: number; trades: number; label: string }
  | { kind: "fees"; amount: number; gross: number }
  | { kind: "none" };

export interface Verdict {
  net: number;
  trades: number;
  leak: Leak;
  /** The golden rule that fixes the leak, when there is one. */
  fix: RuleResult | null;
}

/**
 * Picks the leak to show first. Revenge trading wins when the data supports it, because it is a behaviour the trader
 * can change today; otherwise the rule that would have saved the most; otherwise fees that turned a gross gain into
 * a net loss.
 */
export function verdict(s: Summary, tilt: TiltReport, rules: RuleResult[]): Verdict {
  const base = { net: s.netPnl, trades: s.trades };
  const revengeRule = rules.find((r) => r.rule.kind === "noRevenge") ?? null;
  const excess = -tilt.excessLoss;
  if (tilt.revenge.n >= TILT_MIN_SAMPLE && tilt.strength !== "weak" && excess > 0) {
    return {
      ...base,
      leak: {
        kind: "revenge",
        amount: excess,
        trades: tilt.revenge.n,
        windowMin: tilt.windowMin,
        medianDelaySec: tilt.medianDelaySec,
      },
      fix: revengeRule,
    };
  }
  const top = rules[0];
  if (top && top.saved > 0) {
    return { ...base, leak: { kind: "rule", amount: top.saved, trades: top.broken, label: top.label }, fix: top };
  }
  if (s.grossPnl > 0 && s.netPnl <= 0) {
    return { ...base, leak: { kind: "fees", amount: s.totalFees, gross: s.grossPnl }, fix: null };
  }
  return { ...base, leak: { kind: "none" }, fix: null };
}
