// Loading a wallet's events: demo snapshot, localStorage cache, RPC.
import { fetchHistory, PUBLIC_RPC, type Progress } from "./core/fetchHistory";
import type { PerpEvent } from "./core/jupiter";
import { dedupeEvents } from "./core/trades";

export interface Settings {
  rpcUrl: string;
  maxTransactions: number;
}

const SETTINGS_KEY = "perps-coach:settings";
const CACHE_PREFIX = "perps-coach:v1:";

export function loadSettings(): Settings {
  try {
    const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "{}");
    return { rpcUrl: s.rpcUrl ?? "", maxTransactions: s.maxTransactions ?? 1500 };
  } catch {
    return { rpcUrl: "", maxTransactions: 1500 };
  }
}

export function saveSettings(s: Settings) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
}

export interface Dataset {
  wallet: string;
  events: PerpEvent[];
  fetchedAt: string;
  truncated: boolean;
  source: "demo" | "rpc" | "cache";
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
  const res = await fetch(`${import.meta.env.BASE_URL}demo/demo.json`);
  if (!res.ok) throw new Error("Démo introuvable (public/demo/demo.json).");
  const d = await res.json();
  return { wallet: d.wallet, events: d.events, fetchedAt: d.fetchedAt, truncated: d.truncated, source: "demo" };
}

/** Fetch a wallet's history, reusing cached transactions and only pulling new ones. */
export async function loadWallet(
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
  return { wallet, events, fetchedAt: entry.fetchedAt, truncated: entry.truncated, source: "rpc" };
}

export function download(filename: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
