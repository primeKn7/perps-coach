import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { tradesFromApi } from "./jupApi";
import { estimateRisk } from "./risk";
import { bestRules, evaluateRule, violations } from "./rules";
import { welchT } from "./stats";
import { revengeTriggers, tiltEpisodes, tiltReport } from "./tilt";
import { analysableTrades, type Trade } from "./trades";

let seq = 0;
function trade(p: Partial<Trade> & { openTime: number; netPnl: number }): Trade {
  const durationSec = p.durationSec ?? 600;
  return {
    id: `t${seq++}`,
    positionKey: "k",
    asset: "SOL",
    side: "long",
    closeTime: p.openTime + durationSec,
    durationSec,
    status: "closed",
    partial: false,
    entryPrice: 100,
    exitPrice: 101,
    maxSizeUsd: 1000,
    collateralUsd: 100,
    leverage: 10,
    grossPnl: p.netPnl,
    tradingFees: 0,
    borrowFees: 0,
    liquidationFees: 0,
    totalFees: 0,
    signatures: [],
    ...p,
  };
}

describe("tilt", () => {
  it("flags a trade opened shortly after a loss, not after a win or a long pause", () => {
    const loss = trade({ openTime: 0, netPnl: -50, durationSec: 100 }); // closes at 100
    const revenge = trade({ openTime: 100 + 5 * 60, netPnl: -20 });
    const late = trade({ openTime: 100 + 60 * 60, netPnl: 10 });
    const win = trade({ openTime: 10_000, netPnl: 30, durationSec: 100 });
    const afterWin = trade({ openTime: 10_100 + 60, netPnl: 5 });
    const triggers = revengeTriggers([loss, revenge, late, win, afterWin]);
    expect([...triggers.keys()]).toEqual([revenge.id]);
    expect(triggers.get(revenge.id)?.id).toBe(loss.id);
  });

  it("measures the excess loss against the trader's own normal trades", () => {
    const ts: Trade[] = [];
    for (let i = 0; i < 10; i++) {
      const base = i * 100_000;
      ts.push(trade({ openTime: base, netPnl: -10, durationSec: 100 }));
      ts.push(trade({ openTime: base + 160, netPnl: -40, leverage: 20 })); // revenge, 1 min after
      ts.push(trade({ openTime: base + 50_000, netPnl: 20 }));
    }
    const r = tiltReport(ts);
    expect(r.revenge.n).toBe(10);
    expect(r.normal.n).toBe(20);
    expect(r.medianDelaySec).toBe(60);
    expect(r.leverageRatio).toBe(2);
    // normal avg = (−10 + 20) / 2 = 5 ; revenge sum = −400 ; excess = −400 − 10·5
    expect(r.excessLoss).toBeCloseTo(-450);
    expect(r.strength).toBe("strong");
  });

  it("finds revenge trading on the demo wallet", () => {
    const d = JSON.parse(readFileSync("public/demo/demo-api.json", "utf8"));
    const ok = analysableTrades(tradesFromApi(d.trades));
    const r = tiltReport(ok);
    expect(r.revenge.n).toBeGreaterThan(50);
    expect(r.revenge.avgNet).toBeLessThan(r.normal.avgNet);
  });
});

describe("rules", () => {
  const ts = [
    trade({ openTime: 0, netPnl: 10, leverage: 5 }),
    trade({ openTime: 1000, netPnl: -30, leverage: 40 }),
    trade({ openTime: 2000, netPnl: -20, leverage: 60 }),
  ];

  it("counts the money a rule would have saved", () => {
    const r = evaluateRule({ kind: "maxLeverage", max: 20 }, ts);
    expect(r.broken).toBe(2);
    expect(r.saved).toBe(50);
  });

  it("only keeps rules that also hold on recent trades", () => {
    const old = Array.from({ length: 30 }, (_, i) => trade({ openTime: i * 10_000, netPnl: -10, leverage: 40 }));
    const recent = Array.from({ length: 15 }, (_, i) => trade({ openTime: 1e6 + i * 10_000, netPnl: 30, leverage: 40 }));
    const filler = Array.from({ length: 30 }, (_, i) => trade({ openTime: 5e5 + i * 1000, netPnl: 1, leverage: 5 }));
    const rules = bestRules([...old, ...filler, ...recent]);
    expect(rules.find((r) => r.rule.kind === "maxLeverage")).toBeUndefined();
  });

  it("detects the rules a planned trade breaks", () => {
    const r = evaluateRule({ kind: "maxLeverage", max: 20 }, ts);
    const rev = evaluateRule({ kind: "noRevenge", windowMin: 15 }, ts);
    const now = 1_000_000;
    const v = violations([r, rev], { leverage: 35, asset: "SOL", time: now, lastClose: { time: now - 120, netPnl: -5 } });
    expect(v.map((x) => x.rule.kind)).toEqual(["maxLeverage", "noRevenge"]);
    expect(violations([r, rev], { leverage: 10, asset: "SOL", time: now })).toEqual([]);
  });
});

describe("analysable trades", () => {
  it("keeps partial trades out of the risk estimate", () => {
    const partial = trade({ openTime: 0, netPnl: -100, partial: true, leverage: 0, status: "liquidated" });
    const r = estimateRisk([partial, trade({ openTime: 1, netPnl: 5 })], { leverage: 10 });
    expect(r.liquidation.n).toBe(1);
    expect(r.liquidation.k).toBe(0);
  });

  it("welchT is 0 on tiny samples and signed otherwise", () => {
    expect(welchT([1], [2, 3])).toBe(0);
    expect(welchT([1, 2, 1, 2], [10, 11, 10, 11])).toBeLessThan(-2);
  });
});

describe("verdict", () => {
  it("leads with revenge trading on the demo wallet", async () => {
    const { verdict } = await import("./verdict");
    const { summarize } = await import("./stats");
    const d = JSON.parse(readFileSync("public/demo/demo-api.json", "utf8"));
    const ok = analysableTrades(tradesFromApi(d.trades));
    const v = verdict(summarize(ok), tiltReport(ok), bestRules(ok));
    expect(v.leak.kind).toBe("revenge");
    expect(v.fix?.rule.kind).toBe("noRevenge");
    expect(v.net).toBeLessThan(0);
  });

  it("falls back to fees when gross is positive but net is not, and nothing else stands out", async () => {
    const { verdict } = await import("./verdict");
    const { summarize } = await import("./stats");
    const ts = Array.from({ length: 6 }, (_, i) =>
      trade({ openTime: i * 100_000, netPnl: -1, grossPnl: 4, totalFees: 5, tradingFees: 5 }),
    );
    const v = verdict(summarize(ts), tiltReport(ts), []);
    expect(v.leak.kind).toBe("fees");
  });
});

describe("home showcase", () => {
  it("matches the real wallet snapshot exactly", async () => {
    const { showcaseFrom, HOME_SHOWCASE } = await import("./showcase");
    const d = JSON.parse(readFileSync("public/demo/demo-api.json", "utf8"));
    expect(showcaseFrom(analysableTrades(tradesFromApi(d.trades)))).toEqual(HOME_SHOWCASE);
  });
});

describe("tilt episodes", () => {
  it("groups close revenge trades into sessions, most expensive first", () => {
    const a = trade({ openTime: 0, netPnl: -10 });
    const b = trade({ openTime: 600, netPnl: -30 });
    const c = trade({ openTime: 100_000, netPnl: -5 });
    const eps = tiltEpisodes([a, b, c], new Set([a.id, b.id, c.id]));
    expect(eps.map((e) => e.trades.length)).toEqual([2, 1]);
    expect(eps[0].net).toBe(-40);
  });
});
