// Loading a wallet: Jupiter Perps API (default, fast), or on-chain events via RPC (verification mode), or the demo.
import { fetchHistory, PUBLIC_RPC, type Progress } from "./core/fetchHistory";
import type { PerpEvent } from "./core/jupiter";
import { fetchApiTrades, fetchOpenPositions, toOpenPosition, tradesFromApi, type OpenPosition } from "./core/jupApi";
import { buildTrades, dedupeEvents, type Trade } from "./core/trades";

export type Source = "api" | "rpc";

export interface Settings {
  source: Source;
  rpcUrl: string;
  maxTransactions: number;
}

const SETTINGS_KEY = "perps-coach:settings";
const CACHE_PREFIX = "perps-coach:v1:";
const DEFAULTS: Settings = { source: "api", rpcUrl: "", maxTransactions: 1500 };

export function loadSettings(): Settings {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "{}") };
  } catch {
    return DEFAULTS;
  }
}

export function saveSettings(s: Settings) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
}

export interface Dataset {
  wallet: string;
  trades: Trade[];
  positions: OpenPosition[];
  fetchedAt: string;
  truncated: boolean;
  source: "demo" | "api" | "rpc";
}

interface CacheEntry {
  events: PerpEvent[];
  signatures: string[];
  fetchedAt: string;
  truncated: boolean;
}

function readCache(wallet: string): CacheEntry | null {
  try {
    return JSON.parse(localStorage.getItem(CACHE_PREFIX + wallet) ?? "null");
  } catch {
    return null;
  }
}

function writeCache(wallet: string, entry: CacheEntry) {
  try {
    localStorage.setItem(CACHE_PREFIX + wallet, JSON.stringify(entry));
  } catch {
    // Storage full: the analysis still works, it just won't be cached.
  }
}

export async function loadDemo(): Promise<Dataset> {
  const res = await fetch(`${import.meta.env.BASE_URL}demo/demo-api.json`);
  if (!res.ok) throw new Error("Demo snapshot not found (public/demo/demo-api.json).");
  const d = await res.json();
  return {
    wallet: d.wallet,
    trades: tradesFromApi(d.trades),
    positions: (d.positions ?? []).map(toOpenPosition),
    fetchedAt: d.fetchedAt,
    truncated: false,
    source: "demo",
  };
}

export function loadWallet(wallet: string, settings: Settings, onProgress: (p: Progress) => void, signal: AbortSignal) {
  return settings.source === "rpc" ? loadFromRpc(wallet, settings, onProgress, signal) : loadFromApi(wallet, signal);
}

async function loadFromApi(wallet: string, signal: AbortSignal): Promise<Dataset> {
  const [rows, positions] = await Promise.all([
    fetchApiTrades(wallet, signal),
    fetchOpenPositions(wallet, signal).catch(() => []),
  ]);
  return {
    wallet,
    trades: tradesFromApi(rows),
    positions,
    fetchedAt: new Date().toISOString(),
    truncated: false,
    source: "api",
  };
}

/** Verification mode: decode the on-chain events ourselves, reusing cached transactions. */
async function loadFromRpc(
  wallet: string,
  settings: Settings,
  onProgress: (p: Progress) => void,
  signal: AbortSignal,
): Promise<Dataset> {
  const cached = readCache(wallet);
  const res = await fetchHistory(wallet, {
    rpcUrl: settings.rpcUrl || PUBLIC_RPC,
    maxTransactions: settings.maxTransactions,
    knownSignatures: new Set(cached?.signatures ?? []),
    onProgress,
    signal,
  });
  const events = dedupeEvents([...(cached?.events ?? []), ...res.events]);
  const entry: CacheEntry = {
    events,
    signatures: [...new Set([...(cached?.signatures ?? []), ...res.signatures])],
    fetchedAt: new Date().toISOString(),
    truncated: res.truncated,
  };
  writeCache(wallet, entry);
  const positions = await fetchOpenPositions(wallet, signal).catch(() => []);
  return {
    wallet,
    trades: buildTrades(events),
    positions,
    fetchedAt: entry.fetchedAt,
    truncated: entry.truncated,
    source: "rpc",
  };
}

export function download(filename: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
