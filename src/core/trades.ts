// Rebuild trades (open → close / liquidation) from raw position events.
import { assetOf, SIDE_LONG, type PerpEvent } from "./jupiter";

const USD = 1e6;
/** Two events belong to the same trade if their position open times are this close (seconds). */
const OPEN_TIME_TOLERANCE = 120;

export interface Trade {
  id: string;
  positionKey: string;
  asset: string;
  side: "long" | "short";
  /** Unix seconds. */
  openTime: number;
  closeTime: number | null;
  durationSec: number | null;
  status: "closed" | "liquidated" | "open";
  /** True when the opening of the trade is older than the fetched history. */
  partial: boolean;
  entryPrice: number;
  exitPrice: number | null;
  maxSizeUsd: number;
  /** Collateral put in at open (USD). */
  collateralUsd: number;
  /** Leverage at open: size / collateral. */
  leverage: number;
  /** Price PnL before fees. */
  grossPnl: number;
  /** Open/close fees. */
  tradingFees: number;
  /** Hourly borrow fees. */
  borrowFees: number;
  liquidationFees: number;
  totalFees: number;
  netPnl: number;
  signatures: string[];
}

const isIncrease = (e: PerpEvent) => e.name === "IncreasePositionEvent" || e.name === "InstantIncreasePositionEvent";
const isLiquidation = (e: PerpEvent) => e.name === "LiquidateFullPositionEvent";

function newTrade(e: PerpEvent): Trade {
  const base: Trade = {
    id: `${e.positionKey}:${e.sig}`,
    positionKey: e.positionKey,
    asset: assetOf(e.positionCustody),
    side: e.positionSide === SIDE_LONG ? "long" : "short",
    openTime: e.blockTime,
    closeTime: null,
    durationSec: null,
    status: "open",
    partial: false,
    entryPrice: e.price / USD,
    exitPrice: null,
    maxSizeUsd: 0,
    collateralUsd: 0,
    leverage: 0,
    grossPnl: 0,
    tradingFees: 0,
    borrowFees: 0,
    liquidationFees: 0,
    totalFees: 0,
    netPnl: 0,
    signatures: [],
  };
  if (isIncrease(e)) {
    base.collateralUsd = (e.collateralUsdDelta ?? 0) / USD;
    const size = (e.sizeUsdDelta ?? 0) / USD;
    base.leverage = base.collateralUsd > 0 ? size / base.collateralUsd : 0;
  } else {
    // We only see the end of this trade: rebuild its opening from what the event carries.
    base.partial = true;
    base.openTime = e.positionOpenTime ?? e.blockTime;
    base.entryPrice = (e.positionPrice ?? e.price) / USD;
    base.collateralUsd = (e.originalPositionCollateralUsd ?? 0) / USD;
    const sizeBefore = (e.positionSizeUsd + (isLiquidation(e) ? 0 : (e.sizeUsdDelta ?? 0))) / USD;
    base.leverage = base.collateralUsd > 0 ? sizeBefore / base.collateralUsd : 0;
    base.maxSizeUsd = sizeBefore;
  }
  return base;
}

function apply(t: Trade, e: PerpEvent) {
  t.signatures.push(e.sig);
  t.tradingFees += e.positionFeeUsd / USD;
  t.borrowFees += e.fundingFeeUsd / USD;
  t.liquidationFees += (e.liquidationFeeUsd ?? 0) / USD;
  if (isIncrease(e)) {
    t.maxSizeUsd = Math.max(t.maxSizeUsd, e.positionSizeUsd / USD);
    if (t.leverage === 0 && (e.collateralUsdDelta ?? 0) > 0) {
      t.collateralUsd = (e.collateralUsdDelta ?? 0) / USD;
      t.leverage = (e.sizeUsdDelta ?? 0) / (e.collateralUsdDelta ?? 1);
    }
  } else {
    t.grossPnl += ((e.hasProfit ? 1 : -1) * (e.pnlDelta ?? 0)) / USD;
    t.exitPrice = e.price / USD;
  }
}

function close(t: Trade, e: PerpEvent, status: Trade["status"]) {
  t.status = status;
  t.closeTime = e.blockTime;
  t.durationSec = Math.max(0, e.blockTime - t.openTime);
}

function finish(t: Trade): Trade {
  t.totalFees = t.tradingFees + t.borrowFees + t.liquidationFees;
  t.netPnl = t.grossPnl - t.totalFees;
  return t;
}

/** Chronological order: slot, then position inside the transaction. */
export function sortEvents(events: PerpEvent[]): PerpEvent[] {
  return [...events].sort((a, b) => a.slot - b.slot || (a.sig === b.sig ? a.seq - b.seq : a.sig < b.sig ? -1 : 1));
}

/** Deduplicate events (same tx + same index) coming from overlapping fetches. */
export function dedupeEvents(events: PerpEvent[]): PerpEvent[] {
  const seen = new Set<string>();
  return events.filter((e) => {
    const k = `${e.sig}:${e.seq}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Group events into trades. Newest trade first. */
export function buildTrades(events: PerpEvent[]): Trade[] {
  const open = new Map<string, Trade>();
  const trades: Trade[] = [];
  for (const e of sortEvents(dedupeEvents(events))) {
    let t = open.get(e.positionKey);
    // A decrease that belongs to another position lifetime: the previous one ended outside our window.
    if (t && !isIncrease(e) && e.positionOpenTime && Math.abs(e.positionOpenTime - t.openTime) > OPEN_TIME_TOLERANCE) {
      trades.push(finish(t));
      open.delete(e.positionKey);
      t = undefined;
    }
    if (!t) {
      t = newTrade(e);
      open.set(e.positionKey, t);
    }
    apply(t, e);
    if (isLiquidation(e)) close(t, e, "liquidated");
    else if (!isIncrease(e) && e.positionSizeUsd === 0) close(t, e, "closed");
    if (t.status !== "open") {
      trades.push(finish(t));
      open.delete(e.positionKey);
    }
  }
  for (const t of open.values()) trades.push(finish(t));
  return trades.sort((a, b) => b.openTime - a.openTime);
}

export const closedTrades = (trades: Trade[]) => trades.filter((t) => t.status !== "open");

/**
 * Closed trades whose whole life is in the fetched history. Partial trades (opened before the history starts) have
 * no opening fees and no known leverage: they stay in the totals and the table, but not in habits, risk or rules.
 */
export const analysableTrades = (trades: Trade[]) => trades.filter((t) => t.status !== "open" && !t.partial && t.leverage > 0);
