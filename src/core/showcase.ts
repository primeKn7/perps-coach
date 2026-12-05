// The report excerpt shown on the home page. Figures come from a real Jupiter Perps wallet (the snapshot in
// public/demo/demo-api.json); a test recomputes them from that snapshot so the home page can never drift from it.
import { summarize } from "./stats";
import { tiltReport } from "./tilt";
import { bestRules } from "./rules";
import type { Trade } from "./trades";

export interface Showcase {
  trades: number;
  net: number;
  gross: number;
  fees: number;
  revengeTrades: number;
  revengeAvg: number;
  othersAvg: number;
  revengeCost: number;
  fixLabel: string;
  fixSaved: number;
  /** Cumulative net PnL, sampled to a few points for a sparkline. */
  equity: number[];
}

const round = (x: number) => Math.round(x * 100) / 100;

export function showcaseFrom(trades: Trade[], points = 48): Showcase {
  const s = summarize(trades);
  const tilt = tiltReport(trades);
  const fix = bestRules(trades)[0];
  const byClose = [...trades].sort((a, b) => (a.closeTime ?? 0) - (b.closeTime ?? 0));
  let acc = 0;
  const curve = byClose.map((t) => (acc += t.netPnl));
  const equity = Array.from({ length: points }, (_, i) => round(curve[Math.round((i / (points - 1)) * (curve.length - 1))]));
  return {
    trades: s.trades,
    net: round(s.netPnl),
    gross: round(s.grossPnl),
    fees: round(s.totalFees),
    revengeTrades: tilt.revenge.n,
    revengeAvg: round(tilt.revenge.avgNet),
    othersAvg: round(tilt.normal.avgNet),
    revengeCost: round(-tilt.excessLoss),
    fixLabel: fix?.label ?? "",
    fixSaved: round(fix?.saved ?? 0),
    equity,
  };
}

/** Snapshot of showcaseFrom() on the demo wallet. Checked by a test: regenerate it if the snapshot changes. */
export const HOME_SHOWCASE: Showcase = {"trades":524,"net":-2516.93,"gross":4332.4,"fees":6849.33,"revengeTrades":150,"revengeAvg":-24.07,"othersAvg":2.92,"revengeCost":4048.9,"fixLabel":"Wait 15 min after a loss before trading again","fixSaved":3610.36,"equity":[-68.22,-443.5,-733.27,-708.58,-790.56,-773.51,-1084.81,-861.18,-1138.49,-1440.8,-1559.8,-1604.1,-1646.61,-1569.7,-1433.18,-1482.16,-1214.79,-963.21,-1178.63,-1083.98,-1198.79,-1568.54,-1523.18,-1597.68,-1796.03,-1276.03,-1340.69,-2103.26,-1361.12,-1866.65,-1792.87,-2133.34,-1637.93,-1713.17,-2068.7,-1930.08,-1953.49,-2856.63,-3486.52,-3075.57,-2242.81,-1737.11,-1554.46,-2394.52,-2811.78,480.91,-1151.54,-2516.93]};
