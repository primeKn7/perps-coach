import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { eventsFromTransaction, positionAccounts, isValidAddress, type PerpEvent, type RpcTransaction } from "./jupiter";
import { buildTrades, closedTrades, type Trade } from "./trades";
import { breakdowns, insights, leverageBucket, summarize } from "./stats";
import { estimateRisk, wilson } from "./risk";
import { coinTrackerCsv, koinlyCsv } from "./csv";
import { tradesFromApi, toOpenPosition, type ApiTrade } from "./jupApi";

const WALLET = "48kRcThPvvLe4vxy1zh9PX7T4AF3vbufekL5iyZTyAVU";
const fixture = (f: string) => JSON.parse(readFileSync(new URL(`./__fixtures__/${f}`, import.meta.url), "utf8"));
const events: PerpEvent[] = fixture("events-48kRcT.json");

describe("jupiter decoding", () => {
  it("decodes the position event of a real mainnet transaction", () => {
    const tx: RpcTransaction = fixture("tx-decrease.json");
    const out = eventsFromTransaction(tx, WALLET);
    expect(out).toHaveLength(1);
    const expected = events.find((e) => e.sig === tx.transaction.signatures[0])!;
    expect(out[0]).toEqual(expected);
    expect(out[0].name).toBe("DecreasePositionEvent");
    expect(out[0].positionSizeUsd).toBe(0);
  });

  it("ignores events of other wallets", () => {
    const tx: RpcTransaction = fixture("tx-decrease.json");
    expect(eventsFromTransaction(tx, "11111111111111111111111111111111")).toHaveLength(0);
  });

  it("derives the position PDA seen on-chain", async () => {
    const accounts = await positionAccounts(WALLET);
    expect(accounts).toHaveLength(9);
    // The real position account of this wallet's SOL shorts.
    const key = events.find((e) => e.positionSide === 2)!.positionKey;
    expect(accounts.map((a) => a.address)).toContain(key);
  });

  it("validates addresses", () => {
    expect(isValidAddress(WALLET)).toBe(true);
    expect(isValidAddress("not-a-wallet")).toBe(false);
  });
});

describe("trade reconstruction", () => {
  const trades = buildTrades(events);
  const closed = closedTrades(trades);

  it("rebuilds the wallet's trades", () => {
    expect(closed.length).toBeGreaterThanOrEqual(45);
    for (const t of closed) {
      expect(t.closeTime).not.toBeNull();
      expect(t.leverage).toBeGreaterThan(1);
      expect(t.leverage).toBeLessThan(3);
      expect(["SOL", "BTC", "ETH"]).toContain(t.asset);
    }
  });

  it("net PnL = gross PnL − fees, and matches the cash flow on fully seen trades", () => {
    const byKeyEvents = (t: Trade) => events.filter((e) => t.signatures.includes(e.sig) && e.positionKey === t.positionKey);
    let checked = 0;
    for (const t of closed.filter((t) => !t.partial)) {
      expect(t.netPnl).toBeCloseTo(t.grossPnl - t.totalFees, 6);
      const evs = byKeyEvents(t);
      const cashIn = evs.reduce((a, e) => a + (e.collateralUsdDelta ?? 0), 0) / 1e6;
      const cashOut = evs.reduce((a, e) => a + (e.transferAmountUsd ?? 0), 0) / 1e6;
      expect(t.netPnl).toBeCloseTo(cashOut - cashIn, 2);
      checked++;
    }
    expect(checked).toBeGreaterThan(20);
  });

  it("handles a decrease without its opening (history cut)", () => {
    const firstDecrease = events.find((e) => e.name === "DecreasePositionEvent")!;
    const [t] = buildTrades([firstDecrease]);
    expect(t.partial).toBe(true);
    expect(t.openTime).toBe(firstDecrease.positionOpenTime);
    expect(t.status).toBe("closed");
  });

  it("marks liquidations", () => {
    const base = events.find((e) => e.name.includes("IncreasePositionEvent"))!;
    const liq: PerpEvent = {
      ...base,
      name: "LiquidateFullPositionEvent",
      sig: "liq",
      slot: base.slot + 10,
      blockTime: base.blockTime + 600,
      hasProfit: false,
      pnlDelta: 9_000_000,
      liquidationFeeUsd: 500_000,
      feeUsd: 600_000,
      positionFeeUsd: 100_000,
      fundingFeeUsd: 0,
      positionOpenTime: base.blockTime,
    };
    const [t] = buildTrades([base, liq]);
    expect(t.status).toBe("liquidated");
    expect(t.liquidationFees).toBeCloseTo(0.5);
    expect(t.netPnl).toBeLessThan(-9);
  });
});

describe("stats, risk and export", () => {
  const closed = closedTrades(buildTrades(events));

  it("summarizes and breaks down", () => {
    const s = summarize(closed);
    expect(s.trades).toBe(closed.length);
    expect(s.totalFees).toBeCloseTo(s.tradingFees + s.borrowFees + s.liquidationFees, 6);
    const b = breakdowns(closed);
    expect(b.leverage.reduce((a, r) => a + r.n, 0)).toBe(closed.length);
    expect(insights(closed).length).toBeGreaterThan(0);
  });

  it("buckets leverage", () => {
    expect(leverageBucket(2)).toBe("≤ 5×");
    expect(leverageBucket(20)).toBe("10–20×");
    expect(leverageBucket(75)).toBe("> 50×");
  });

  it("wilson interval", () => {
    const [lo, hi] = wilson(11, 40);
    expect(lo).toBeLessThan(11 / 40);
    expect(hi).toBeGreaterThan(11 / 40);
    expect(lo).toBeCloseTo(0.16, 1);
    expect(hi).toBeCloseTo(0.42, 1);
  });

  it("estimates liquidation risk from similar trades", () => {
    const mk = (lev: number, liquidated: boolean): Trade =>
      ({ ...closed[0], partial: false, leverage: lev, status: liquidated ? "liquidated" : "closed", netPnl: liquidated ? -10 : 1 }) as Trade;
    const trades = [
      ...Array.from({ length: 40 }, (_, i) => mk(20, i < 11)),
      ...Array.from({ length: 40 }, () => mk(3, false)),
    ];
    const r = estimateRisk(trades, { leverage: 20 });
    expect(r.liquidation.n).toBe(40);
    expect(r.liquidation.raw).toBeCloseTo(0.275);
    // Shrunk towards the overall rate (11/80), so a bit lower.
    expect(r.liquidation.smoothed).toBeLessThan(0.275);
    expect(r.confidence).toBe("bonne");
    expect(estimateRisk(trades, { leverage: 100 }).confidence).toBe("aucune");
  });

  it("exports Koinly and CoinTracker CSV", () => {
    const k = koinlyCsv(closed).trim().split("\n");
    expect(k[0]).toMatch(/^Date,Sent Amount,Sent Currency,Received Amount/);
    expect(k).toHaveLength(closed.length + 1);
    expect(k[1]).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d UTC,/);
    const c = coinTrackerCsv(closed).trim().split("\n");
    expect(c[1]).toMatch(/^\d\d\/\d\d\/\d{4} \d\d:\d\d:\d\d,/);
  });
});

describe("jupiter perps API", () => {
  const rows: ApiTrade[] = fixture("api-trades-Dwuj6t.json");
  const trades = tradesFromApi(rows);
  const closed = closedTrades(trades);

  it("rebuilds every trade, liquidations included", () => {
    const liqRows = rows.filter((r) => r.orderType === "Liquidation").length;
    expect(liqRows).toBeGreaterThan(0);
    expect(closed.filter((t) => t.status === "liquidated")).toHaveLength(liqRows);
    expect(trades.every((t) => !t.partial)).toBe(true);
  });

  it("first trade: two fills then liquidation", () => {
    const first = [...trades].sort((a, b) => a.openTime - b.openTime)[0];
    expect(first.status).toBe("liquidated");
    expect(first.signatures).toHaveLength(3);
    expect(first.maxSizeUsd).toBeCloseTo(6194.58, 2);
    expect(first.leverage).toBeCloseTo(1538.23 / 16.64, 2);
    expect(first.liquidationFees).toBeCloseTo(11.99, 2);
    // Whole collateral lost: 16.64 + 51.58.
    expect(first.netPnl).toBeCloseTo(-68.22, 1);
  });

  it("net PnL equals the real collateral cash flow of each closed trade", () => {
    const bySig = new Map(rows.map((r) => [r.txHash, r]));
    for (const t of closed) {
      const flow = t.signatures.reduce((a, s) => a + Number(bySig.get(s)!.collateralUsdDelta), 0);
      // Liquidations return nothing; the API rounds each field to the cent.
      expect(Math.abs(t.netPnl - flow)).toBeLessThan(0.02 * t.signatures.length + 0.01);
    }
  });

  it("open position: distance to liquidation from mark price", () => {
    const p = toOpenPosition({
      positionPubkey: "x", marketMint: "So11111111111111111111111111111111111111112", side: "long", size: "7407.85",
      collateral: "493.91", leverage: "14.99", entryPrice: "62.84", markPrice: "60.81", liquidationPrice: "58.82",
      pnlAfterFeesUsd: "-248.23", totalFeesUsd: "9.24", createdTime: 1,
    });
    expect(p.asset).toBe("SOL");
    expect(p.distanceToLiquidation).toBeCloseTo((60.81 - 58.82) / 60.81, 6);
  });
});
