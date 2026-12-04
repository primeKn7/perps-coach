// Jupiter's public Perps API (perps-api.jup.ag): a wallet's full trade history and open positions in one call.
// Much faster than decoding on-chain events through a public RPC; the RPC path stays available for verification.
// Every record carries its tx hash, so each trade can still be checked on Solscan.
import type { Trade } from "./trades";

export const PERPS_API = "https://perps-api.jup.ag/v1";

/** One row of /v1/trades. Amounts are USD strings with 2 decimals. */
export interface ApiTrade {
  positionName: string; // "SOL-PERP"
  side: "long" | "short";
  action: "Increase" | "Decrease";
  orderType: "Market" | "Trigger" | "Liquidation" | string;
  /** Collateral moved by this action: negative = put in, positive = taken out. */
  collateralUsdDelta: string;
  price: string;
  /** Size change (always positive). */
  size: string;
  baseFee: string;
  borrowFee: string;
  liquidationFee: string;
  priceImpactFee: string;
  /** Total fee of the action (base + price impact + borrow + liquidation). */
  fee: string;
  /** Price PnL before fees (decreases only). */
  pnl: string | null;
  txHash: string;
  createdTime: number;
  positionPubkey: string;
}

/** One row of /v1/positions (open positions). */
export interface ApiPosition {
  positionPubkey: string;
  marketMint: string;
  side: "long" | "short";
  size: string;
  collateral: string;
  leverage: string;
  entryPrice: string;
  markPrice: string;
  liquidationPrice: string;
  pnlAfterFeesUsd: string;
  totalFeesUsd: string;
  createdTime: number;
}

export interface OpenPosition {
  key: string;
  asset: string;
  side: "long" | "short";
  sizeUsd: number;
  collateralUsd: number;
  leverage: number;
  entryPrice: number;
  markPrice: number;
  liquidationPrice: number;
  /** Price move against the position, from mark, before liquidation (fraction). */
  distanceToLiquidation: number;
  pnlAfterFees: number;
  openTime: number;
}

const MINT_ASSET: Record<string, string> = {
  So11111111111111111111111111111111111111112: "SOL",
  "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs": "ETH",
  "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh": "BTC",
};

const n = (s: string | null | undefined) => (s == null ? 0 : Number(s));
const assetOfName = (name: string) => name.replace(/-PERP$/, "");
/** Below this size (USD) a position is considered closed: the API rounds to cents. */
const DUST = 0.05;

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { signal });
    if (res.ok) return res.json() as Promise<T>;
    if (attempt < 3 && (res.status === 429 || res.status >= 500)) {
      await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
      continue;
    }
    throw new Error(`API Jupiter ${res.status}`);
  }
}

/** Every trade action of a wallet, newest first. */
export async function fetchApiTrades(wallet: string, signal?: AbortSignal, max = 20000): Promise<ApiTrade[]> {
  const url = `${PERPS_API}/trades?walletAddress=${wallet}&start=0&end=${max}`;
  const j = await getJson<{ dataList: ApiTrade[]; count: number }>(url, signal);
  return j.dataList;
}

export async function fetchOpenPositions(wallet: string, signal?: AbortSignal): Promise<OpenPosition[]> {
  const j = await getJson<{ dataList: ApiPosition[] }>(`${PERPS_API}/positions?walletAddress=${wallet}`, signal);
  return j.dataList.map(toOpenPosition);
}

export function toOpenPosition(p: ApiPosition): OpenPosition {
  const mark = n(p.markPrice);
  const liq = n(p.liquidationPrice);
  return {
    key: p.positionPubkey,
    asset: MINT_ASSET[p.marketMint] ?? p.marketMint.slice(0, 4),
    side: p.side,
    sizeUsd: n(p.size),
    collateralUsd: n(p.collateral),
    leverage: n(p.leverage),
    entryPrice: n(p.entryPrice),
    markPrice: mark,
    liquidationPrice: liq,
    distanceToLiquidation: mark > 0 && liq > 0 ? Math.abs(mark - liq) / mark : 0,
    pnlAfterFees: n(p.pnlAfterFeesUsd),
    openTime: p.createdTime,
  };
}

/**
 * Group API actions into trades. A trade starts when a position goes from 0 to some size and ends when the size
 * is back to 0 (close) or on a liquidation. Net PnL = Σ price PnL − Σ fees, which equals the collateral
 * actually returned minus the collateral put in (checked in the tests).
 */
export function tradesFromApi(rows: ApiTrade[]): Trade[] {
  const sorted = [...rows].sort((a, b) => a.createdTime - b.createdTime);
  const byPos = new Map<string, ApiTrade[]>();
  for (const r of sorted) {
    const list = byPos.get(r.positionPubkey) ?? [];
    list.push(r);
    byPos.set(r.positionPubkey, list);
  }

  const trades: Trade[] = [];
  for (const [key, list] of byPos) {
    let t: Trade | null = null;
    let size = 0;
    for (const r of list) {
      const inc = r.action === "Increase";
      if (!t) {
        t = {
          id: `${key}:${r.txHash}`,
          positionKey: key,
          asset: assetOfName(r.positionName),
          side: r.side,
          openTime: r.createdTime,
          closeTime: null,
          durationSec: null,
          status: "open",
          // The history starts in the middle of this trade: its opening is unknown.
          partial: !inc,
          entryPrice: n(r.price),
          exitPrice: null,
          maxSizeUsd: inc ? 0 : n(r.size),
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
        size = inc ? 0 : n(r.size);
      }
      t.signatures.push(r.txHash);
      const borrow = n(r.borrowFee);
      const liqFee = n(r.liquidationFee);
      t.borrowFees += borrow;
      t.liquidationFees += liqFee;
      t.tradingFees += n(r.fee) - borrow - liqFee;
      if (inc) {
        size += n(r.size);
        t.maxSizeUsd = Math.max(t.maxSizeUsd, size);
        const col = -n(r.collateralUsdDelta);
        if (col > 0) t.collateralUsd += col;
        // Leverage at open: the first fill that sets the size.
        if (t.leverage === 0 && col > 0 && n(r.size) > 0) t.leverage = n(r.size) / col;
      } else {
        size -= n(r.size);
        t.grossPnl += n(r.pnl);
        t.exitPrice = n(r.price);
      }
      const liquidated = r.orderType === "Liquidation";
      if (liquidated || (!inc && size <= DUST)) {
        t.status = liquidated ? "liquidated" : "closed";
        t.closeTime = r.createdTime;
        t.durationSec = Math.max(0, r.createdTime - t.openTime);
        trades.push(finish(t));
        t = null;
        size = 0;
      }
    }
    if (t) trades.push(finish(t));
  }
  return trades.sort((a, b) => b.openTime - a.openTime);
}

function finish(t: Trade): Trade {
  t.totalFees = t.tradingFees + t.borrowFees + t.liquidationFees;
  t.netPnl = t.grossPnl - t.totalFees;
  return t;
}
