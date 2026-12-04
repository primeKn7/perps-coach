// Pull a wallet's Jupiter Perps history straight from a Solana RPC node.
// Works in the browser and in Node (uses global fetch only).
import { eventsFromTransaction, positionAccounts, type PerpEvent, type RpcTransaction } from "./jupiter";

export const PUBLIC_RPC = "https://api.mainnet-beta.solana.com";

export interface Progress {
  phase: "signatures" | "transactions" | "done";
  done: number;
  total: number;
}

export interface FetchOptions {
  rpcUrl?: string;
  /** Keep only the most recent N transactions (the public RPC is slow: ~1 tx/s). */
  maxTransactions?: number;
  /** Signatures already fetched (from a cache): they are skipped. */
  knownSignatures?: Set<string>;
  onProgress?: (p: Progress) => void;
  signal?: AbortSignal;
  /** Transactions per JSON-RPC batch. */
  batchSize?: number;
}

export interface FetchResult {
  events: PerpEvent[];
  /** Every successful signature looked at, including those that held no event for this wallet. */
  signatures: string[];
  /** True when older history exists beyond `maxTransactions`. */
  truncated: boolean;
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(t);
      reject(new DOMException("Aborted", "AbortError"));
    });
  });

type RpcReply<T> = { id: number; result?: T; error?: { code: number; message: string } };

/** POST a JSON-RPC body, retrying on HTTP 429 / 5xx with exponential backoff. */
async function post<T>(url: string, body: unknown, signal?: AbortSignal): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        signal,
      });
    } catch (e) {
      if (signal?.aborted || attempt >= 6) throw e;
      await sleep(1000 * 2 ** Math.min(attempt, 4), signal);
      continue;
    }
    if (res.status === 429 || res.status >= 500) {
      if (attempt >= 8) throw new Error(`RPC ${res.status} après ${attempt} essais`);
      await sleep(1000 * 2 ** Math.min(attempt, 4), signal);
      continue;
    }
    if (!res.ok) throw new Error(`RPC HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return (await res.json()) as T;
  }
}

async function call<T>(url: string, method: string, params: unknown[], signal?: AbortSignal): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const r = await post<RpcReply<T>>(url, { jsonrpc: "2.0", id: 1, method, params }, signal);
    if (!r.error) return r.result as T;
    if (attempt >= 6) throw new Error(`RPC ${method}: ${r.error.message}`);
    await sleep(1000 * 2 ** Math.min(attempt, 4), signal);
  }
}

interface SigInfo {
  signature: string;
  slot: number;
  err: unknown;
}

/** All signatures of an address, newest first, stopping once `limit` is reached. */
async function signaturesFor(url: string, addr: string, limit: number, signal?: AbortSignal): Promise<SigInfo[]> {
  const out: SigInfo[] = [];
  let before: string | undefined;
  while (out.length < limit) {
    const page = await call<SigInfo[]>(url, "getSignaturesForAddress", [addr, { limit: 1000, before }], signal);
    out.push(...page);
    if (page.length < 1000) break;
    before = page[page.length - 1].signature;
  }
  return out;
}

/**
 * Fetch transactions by batches. A batch can come back with some items in error
 * (rate limiting): those items are retried, never silently dropped.
 */
async function fetchTransactions(
  url: string,
  sigs: string[],
  batchSize: number,
  onTx: (tx: RpcTransaction | null, sig: string) => void,
  onProgress: (done: number) => void,
  signal?: AbortSignal,
) {
  const params = (s: string) => [s, { encoding: "json", maxSupportedTransactionVersion: 0, commitment: "confirmed" }];
  let done = 0;
  for (let i = 0; i < sigs.length; i += batchSize) {
    let pending = sigs.slice(i, i + batchSize);
    for (let attempt = 0; pending.length; attempt++) {
      const body = pending.map((s, id) => ({ jsonrpc: "2.0", id, method: "getTransaction", params: params(s) }));
      const reply = await post<RpcReply<RpcTransaction | null>[] | RpcReply<unknown>>(url, body, signal);
      if (!Array.isArray(reply)) {
        // Provider without batch support: fall back to one call per transaction.
        for (const s of pending) onTx(await call<RpcTransaction | null>(url, "getTransaction", params(s), signal), s);
        done += pending.length;
        onProgress(done);
        break;
      }
      const failed: string[] = [];
      for (const r of reply) {
        const s = pending[r.id];
        if (r.error) failed.push(s);
        else onTx(r.result ?? null, s);
      }
      done += pending.length - failed.length;
      onProgress(done);
      if (failed.length && attempt >= 8) throw new Error(`RPC: ${failed.length} transactions impossibles à récupérer`);
      if (failed.length) await sleep(1000 * 2 ** Math.min(attempt, 4), signal);
      pending = failed;
    }
  }
}

export async function fetchHistory(owner: string, opts: FetchOptions = {}): Promise<FetchResult> {
  const url = opts.rpcUrl || PUBLIC_RPC;
  const max = opts.maxTransactions ?? 1500;
  const known = opts.knownSignatures ?? new Set<string>();
  const progress = opts.onProgress ?? (() => {});
  const accounts = await positionAccounts(owner);

  // 1. Signatures of the 9 position PDAs, merged and deduplicated.
  const bySig = new Map<string, SigInfo>();
  let truncated = false;
  for (let i = 0; i < accounts.length; i++) {
    progress({ phase: "signatures", done: i, total: accounts.length });
    const list = await signaturesFor(url, accounts[i].address, max, opts.signal);
    if (list.length >= max) truncated = true;
    for (const s of list) if (!s.err) bySig.set(s.signature, s);
  }
  const all = [...bySig.values()].sort((a, b) => b.slot - a.slot);
  if (all.length > max) truncated = true;
  const recent = all.slice(0, max).map((s) => s.signature);
  const todo = recent.filter((s) => !known.has(s));

  // 2. Transactions, decoded into this wallet's position events.
  const events: PerpEvent[] = [];
  progress({ phase: "transactions", done: 0, total: todo.length });
  await fetchTransactions(
    url,
    todo,
    opts.batchSize ?? 10,
    (tx) => {
      if (tx) events.push(...eventsFromTransaction(tx, owner));
    },
    (done) => progress({ phase: "transactions", done, total: todo.length }),
    opts.signal,
  );
  progress({ phase: "done", done: todo.length, total: todo.length });
  return { events, signatures: recent, truncated };
}
