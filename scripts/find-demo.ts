// Scan recent Jupiter Perps transactions for wallets that got liquidated: candidates for a demo snapshot.
// Usage: npx tsx scripts/find-demo.ts [signatures=1000]
import { PERPS_PROGRAM, eventsFromTransaction, type RpcTransaction } from "../src/core/jupiter";
import { PUBLIC_RPC } from "../src/core/fetchHistory";

const url = process.env.RPC_URL || PUBLIC_RPC;
const n = Number(process.argv[2] ?? 1000);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function post(body: unknown): Promise<any> {
  for (let i = 0; ; i++) {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (r.status === 429 || r.status >= 500) { await sleep(1000 * 2 ** Math.min(i, 4)); continue; }
    return r.json();
  }
}
const sigs: string[] = [];
let before: string | undefined;
while (sigs.length < n) {
  const r = await post({ jsonrpc: "2.0", id: 1, method: "getSignaturesForAddress", params: [PERPS_PROGRAM, { limit: 1000, before }] });
  const page = r.result as { signature: string; err: unknown }[];
  sigs.push(...page.filter((s) => !s.err).map((s) => s.signature));
  if (page.length < 1000) break;
  before = page[page.length - 1].signature;
}
const owners = new Map<string, { events: number; liq: number }>();
for (let i = 0; i < Math.min(n, sigs.length); i += 10) {
  let pending = sigs.slice(i, i + 10);
  while (pending.length) {
    const res = await post(pending.map((s, id) => ({ jsonrpc: "2.0", id, method: "getTransaction", params: [s, { encoding: "json", maxSupportedTransactionVersion: 0 }] })));
    const failed: string[] = [];
    for (const r of res) {
      if (r.error) { failed.push(pending[r.id]); continue; }
      if (!r.result) continue;
      for (const e of eventsFromTransaction(r.result as RpcTransaction)) {
        const o = owners.get(e.owner) ?? { events: 0, liq: 0 };
        o.events++;
        if (e.name === "LiquidateFullPositionEvent") o.liq++;
        owners.set(e.owner, o);
      }
    }
    pending = failed;
    if (failed.length) await sleep(1500);
  }
  process.stdout.write(`\r${i + 10}/${n} owners=${owners.size}   `);
}
console.log();
const ranked = [...owners.entries()].sort((a, b) => b[1].liq - a[1].liq || b[1].events - a[1].events);
for (const [o, c] of ranked.slice(0, 25)) console.log(o, JSON.stringify(c));
