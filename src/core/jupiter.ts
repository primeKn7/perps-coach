// Jupiter Perps on-chain constants and the decoder for its position events.
// Layouts come from the program's on-chain Anchor IDL (legacy IDL account 38GK1i4c…).
import { address, getAddressEncoder, getBase58Decoder, getBase58Encoder, getProgramDerivedAddress } from "@solana/kit";
import { sha256 } from "@noble/hashes/sha2";

export const PERPS_PROGRAM = "PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu";
export const JLP_POOL = "5BUwFW4nRbftYTDMbgxykoFWqWHPzahFSNAaaaJtVKsq";

export const CUSTODIES = {
  SOL: "7xS2gz2bTp3fwCC7knJvUWTEU9Tycczu6VhJYKgi1wdz",
  ETH: "AQCGyheWPLeo6Qp9WpYS9m3Qj479t7R636N9ey1rEjEn",
  BTC: "5Pv3gM9JrFFH883SWAhvJC9RPYmo8UNxuFtv5bMMALkm",
  USDC: "G18jKKXQwBbrHeiK3C9MRXhkHsLHf7XgCSisykV46EZa",
  USDT: "4vkNeXiYEUizLdrpdPS1eC2mccyM4NUPRtERrk6ZETkk",
} as const;

export const TRADABLE = ["SOL", "ETH", "BTC"] as const;
export type Asset = (typeof TRADABLE)[number];

const ASSET_BY_CUSTODY = new Map<string, string>(Object.entries(CUSTODIES).map(([k, v]) => [v, k]));
export const assetOf = (custody: string): string => ASSET_BY_CUSTODY.get(custody) ?? custody.slice(0, 4);

/** Side byte used in position PDAs and events. */
export const SIDE_LONG = 1;
export const SIDE_SHORT = 2;

export interface PositionAccount {
  address: string;
  asset: Asset;
  side: "long" | "short";
  collateral: string;
}

/**
 * Every position PDA a wallet can own: longs use the traded asset as collateral,
 * shorts use USDC or USDT. Each PDA is reused across successive positions.
 */
export async function positionAccounts(owner: string): Promise<PositionAccount[]> {
  const enc = getAddressEncoder();
  const combos: [Asset, string, number][] = [];
  for (const a of TRADABLE) {
    combos.push([a, a, SIDE_LONG], [a, "USDC", SIDE_SHORT], [a, "USDT", SIDE_SHORT]);
  }
  return Promise.all(
    combos.map(async ([asset, col, side]) => {
      const [pda] = await getProgramDerivedAddress({
        programAddress: address(PERPS_PROGRAM),
        seeds: [
          "position",
          enc.encode(address(owner)),
          enc.encode(address(JLP_POOL)),
          enc.encode(address(CUSTODIES[asset])),
          enc.encode(address(CUSTODIES[col as keyof typeof CUSTODIES])),
          new Uint8Array([side]),
        ],
      });
      return { address: pda, asset, side: side === SIDE_LONG ? "long" : "short", collateral: col } as PositionAccount;
    }),
  );
}

export function isValidAddress(s: string): boolean {
  try {
    address(s.trim());
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- events

export type EventName =
  | "IncreasePositionEvent"
  | "InstantIncreasePositionEvent"
  | "DecreasePositionEvent"
  | "InstantDecreasePositionEvent"
  | "LiquidateFullPositionEvent";

/**
 * A decoded position event. USD amounts and prices are integers with 6 decimals.
 * Fields absent from an event type are undefined.
 */
export interface PerpEvent {
  name: EventName;
  sig: string;
  slot: number;
  blockTime: number;
  /** Order of the event inside its transaction. */
  seq: number;
  positionKey: string;
  positionSide: number;
  positionCustody: string;
  /** Position size after the event (0 = fully closed). For liquidations: size at liquidation. */
  positionSizeUsd: number;
  owner: string;
  price: number;
  feeUsd: number;
  positionFeeUsd: number;
  fundingFeeUsd: number;
  priceImpactFeeUsd: number;
  sizeUsdDelta?: number;
  collateralUsdDelta?: number;
  openTime?: number;
  hasProfit?: boolean;
  pnlDelta?: number;
  transferAmountUsd?: number;
  liquidationFeeUsd?: number;
  originalPositionCollateralUsd?: number;
  positionCollateralUsd?: number;
  positionOpenTime?: number;
  positionPrice?: number;
}

type FieldType = "pk" | "u8" | "bool" | "u64" | "i64" | "opt_u64" | "opt_pk";

// Field order matters: borsh has no field names on the wire.
const LAYOUTS: Record<EventName, [string, FieldType][]> = {
  IncreasePositionEvent: [
    ["positionKey", "pk"], ["positionSide", "u8"], ["positionCustody", "pk"], ["positionCollateralCustody", "pk"],
    ["positionSizeUsd", "u64"], ["positionMint", "pk"], ["positionRequestKey", "pk"], ["positionRequestMint", "pk"],
    ["positionRequestChange", "u8"], ["positionRequestType", "u8"], ["positionRequestCollateralDelta", "u64"],
    ["owner", "pk"], ["pool", "pk"], ["sizeUsdDelta", "u64"], ["collateralUsdDelta", "u64"], ["collateralTokenDelta", "u64"],
    ["price", "u64"], ["priceSlippage", "opt_u64"], ["feeToken", "u64"], ["feeUsd", "u64"], ["openTime", "i64"],
    ["referral", "opt_pk"], ["positionFeeUsd", "u64"], ["fundingFeeUsd", "u64"], ["priceImpactFeeUsd", "u64"],
  ],
  InstantIncreasePositionEvent: [
    ["positionKey", "pk"], ["positionSide", "u8"], ["positionCustody", "pk"], ["positionCollateralCustody", "pk"],
    ["positionSizeUsd", "u64"], ["positionMint", "pk"], ["owner", "pk"], ["pool", "pk"], ["sizeUsdDelta", "u64"],
    ["collateralUsdDelta", "u64"], ["collateralTokenDelta", "u64"], ["price", "u64"], ["priceSlippage", "u64"],
    ["feeToken", "u64"], ["feeUsd", "u64"], ["openTime", "i64"], ["referral", "opt_pk"], ["positionFeeUsd", "u64"],
    ["fundingFeeUsd", "u64"], ["priceImpactFeeUsd", "u64"],
  ],
  DecreasePositionEvent: [
    ["positionKey", "pk"], ["positionSide", "u8"], ["positionCustody", "pk"], ["positionCollateralCustody", "pk"],
    ["positionSizeUsd", "u64"], ["positionMint", "pk"], ["positionRequestKey", "pk"], ["positionRequestMint", "pk"],
    ["positionRequestChange", "u8"], ["positionRequestType", "u8"], ["hasProfit", "bool"], ["pnlDelta", "u64"],
    ["owner", "pk"], ["pool", "pk"], ["sizeUsdDelta", "u64"], ["transferAmountUsd", "u64"], ["transferToken", "opt_u64"],
    ["price", "u64"], ["priceSlippage", "opt_u64"], ["feeUsd", "u64"], ["openTime", "i64"], ["referral", "opt_pk"],
    ["positionFeeUsd", "u64"], ["fundingFeeUsd", "u64"], ["priceImpactFeeUsd", "u64"],
    ["originalPositionCollateralUsd", "u64"], ["positionCollateralUsd", "u64"], ["positionOpenTime", "i64"],
    ["positionPrice", "u64"],
  ],
  InstantDecreasePositionEvent: [
    ["positionKey", "pk"], ["positionSide", "u8"], ["positionCustody", "pk"], ["positionCollateralCustody", "pk"],
    ["positionSizeUsd", "u64"], ["positionMint", "pk"], ["desiredMint", "pk"], ["hasProfit", "bool"], ["pnlDelta", "u64"],
    ["owner", "pk"], ["pool", "pk"], ["sizeUsdDelta", "u64"], ["transferAmountUsd", "u64"], ["transferToken", "u64"],
    ["price", "u64"], ["priceSlippage", "u64"], ["feeUsd", "u64"], ["openTime", "i64"], ["referral", "opt_pk"],
    ["positionFeeUsd", "u64"], ["fundingFeeUsd", "u64"], ["originalPositionCollateralUsd", "u64"],
    ["positionCollateralUsd", "u64"], ["priceImpactFeeUsd", "u64"], ["positionOpenTime", "i64"], ["positionPrice", "u64"],
    ["positionRequest", "opt_pk"],
  ],
  LiquidateFullPositionEvent: [
    ["positionKey", "pk"], ["positionSide", "u8"], ["positionCustody", "pk"], ["positionCollateralCustody", "pk"],
    ["positionCollateralMint", "pk"], ["positionMint", "pk"], ["positionSizeUsd", "u64"], ["hasProfit", "bool"],
    ["pnlDelta", "u64"], ["owner", "pk"], ["pool", "pk"], ["transferAmountUsd", "u64"], ["transferToken", "u64"],
    ["price", "u64"], ["feeUsd", "u64"], ["liquidationFeeUsd", "u64"], ["openTime", "i64"], ["positionFeeUsd", "u64"],
    ["fundingFeeUsd", "u64"], ["priceImpactFeeUsd", "u64"], ["originalPositionCollateralUsd", "u64"],
    ["positionCollateralUsd", "u64"], ["positionOpenTime", "i64"], ["positionPrice", "u64"],
  ],
};

/** Anchor `emit_cpi!` prefix: sha256("anchor:event")[0..8]. */
const EVENT_IX_TAG = "e445a52e51cb9a1d";

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const eventDiscriminator = (name: string) => hex(sha256(new TextEncoder().encode("event:" + name)).subarray(0, 8));
const NAME_BY_DISC = new Map<string, EventName>(
  (Object.keys(LAYOUTS) as EventName[]).map((n) => [eventDiscriminator(n), n]),
);

const b58dec = getBase58Decoder();
const b58enc = getBase58Encoder();

/** Decode the borsh payload of a known event (bytes after the 16-byte prefix). */
export function decodeEventPayload(name: EventName, data: Uint8Array): Record<string, unknown> {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let o = 0;
  const read = (t: FieldType): unknown => {
    switch (t) {
      case "pk": {
        const v = b58dec.decode(data.subarray(o, o + 32));
        o += 32;
        return v;
      }
      case "u8":
        return data[o++];
      case "bool":
        return data[o++] === 1;
      case "u64": {
        const v = Number(view.getBigUint64(o, true));
        o += 8;
        return v;
      }
      case "i64": {
        const v = Number(view.getBigInt64(o, true));
        o += 8;
        return v;
      }
      case "opt_u64":
        return data[o++] ? read("u64") : null;
      case "opt_pk":
        return data[o++] ? read("pk") : null;
    }
  };
  const out: Record<string, unknown> = {};
  for (const [field, type] of LAYOUTS[name]) out[field] = read(type);
  return out;
}

/**
 * Decode a base58 instruction data string if it is one of the five position events.
 * Returns null for anything else.
 */
export function decodeEventIx(dataB58: string): { name: EventName; fields: Record<string, unknown> } | null {
  const bytes = new Uint8Array(b58enc.encode(dataB58));
  if (bytes.length < 16 || hex(bytes.subarray(0, 8)) !== EVENT_IX_TAG) return null;
  const name = NAME_BY_DISC.get(hex(bytes.subarray(8, 16)));
  if (!name) return null;
  return { name, fields: decodeEventPayload(name, bytes.subarray(16)) };
}

/** Minimal shape of a `getTransaction` (encoding "json") result we rely on. */
export interface RpcTransaction {
  slot: number;
  blockTime: number | null;
  transaction: { signatures: string[]; message: { accountKeys: string[] } };
  meta: {
    err: unknown;
    innerInstructions?: { instructions: { programIdIndex: number; data: string }[] }[] | null;
    loadedAddresses?: { writable: string[]; readonly: string[] } | null;
  } | null;
}

// Fields kept on PerpEvent (the rest of the payload is dropped to keep the cache small).
const KEEP = [
  "positionKey", "positionSide", "positionCustody", "positionSizeUsd", "owner", "price", "feeUsd", "positionFeeUsd",
  "fundingFeeUsd", "priceImpactFeeUsd", "sizeUsdDelta", "collateralUsdDelta", "openTime", "hasProfit", "pnlDelta",
  "transferAmountUsd", "liquidationFeeUsd", "originalPositionCollateralUsd", "positionCollateralUsd",
  "positionOpenTime", "positionPrice",
];

/** Extract the position events of `owner` (or of everyone when omitted) from one transaction. */
export function eventsFromTransaction(tx: RpcTransaction, owner?: string): PerpEvent[] {
  if (!tx.meta || tx.meta.err) return [];
  const keys = [
    ...tx.transaction.message.accountKeys,
    ...(tx.meta.loadedAddresses?.writable ?? []),
    ...(tx.meta.loadedAddresses?.readonly ?? []),
  ];
  const out: PerpEvent[] = [];
  let seq = 0;
  for (const inner of tx.meta.innerInstructions ?? []) {
    for (const ix of inner.instructions) {
      if (keys[ix.programIdIndex] !== PERPS_PROGRAM) continue;
      const decoded = decodeEventIx(ix.data);
      if (!decoded || (owner && decoded.fields.owner !== owner)) continue;
      const kept: Record<string, unknown> = {};
      for (const k of KEEP) if (decoded.fields[k] !== undefined) kept[k] = decoded.fields[k];
      out.push({
        ...(kept as Omit<PerpEvent, "name" | "sig" | "slot" | "blockTime" | "seq">),
        name: decoded.name,
        sig: tx.transaction.signatures[0],
        slot: tx.slot,
        blockTime: tx.blockTime ?? 0,
        seq: seq++,
      });
    }
  }
  return out;
}
