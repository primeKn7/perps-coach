// Precompute a wallet's history into public/demo/<name>.json so the demo works without hitting the RPC.
// Usage: npm run snapshot -- <wallet> [name] [maxTransactions]   (RPC_URL env var optional)
import { mkdirSync, writeFileSync } from "node:fs";
import { fetchHistory } from "../src/core/fetchHistory";
import { buildTrades, closedTrades } from "../src/core/trades";
import { summarize } from "../src/core/stats";

const [wallet, name = "demo", max = "1500"] = process.argv.slice(2);
if (!wallet) {
  console.error("usage: npm run snapshot -- <wallet> [name] [maxTransactions]");
  process.exit(1);
}
const t0 = Date.now();
const res = await fetchHistory(wallet, {
  rpcUrl: process.env.RPC_URL,
  maxTransactions: Number(max),
  onProgress: (p) => process.stdout.write(`\r${p.phase} ${p.done}/${p.total}   `),
});
console.log(`\n${res.events.length} events from ${res.signatures.length} txs in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
const s = summarize(closedTrades(buildTrades(res.events)));
console.log(`${s.trades} closed trades, ${s.liquidations} liquidations, net ${s.netPnl.toFixed(2)} $`);
mkdirSync("public/demo", { recursive: true });
writeFileSync(
  `public/demo/${name}.json`,
  JSON.stringify({ wallet, fetchedAt: new Date().toISOString(), truncated: res.truncated, events: res.events }),
);
console.log(`wrote public/demo/${name}.json`);
