// Save a wallet's Jupiter Perps history (API) into public/demo/<name>.json so the demo works offline.
// Usage: npm run snapshot -- <wallet> [name]
import { mkdirSync, writeFileSync } from "node:fs";
import { PERPS_API, fetchApiTrades, tradesFromApi } from "../src/core/jupApi";
import { closedTrades } from "../src/core/trades";
import { summarize } from "../src/core/stats";

const [wallet, name = "demo-api"] = process.argv.slice(2);
if (!wallet) {
  console.error("usage: npm run snapshot -- <wallet> [name]");
  process.exit(1);
}
const trades = await fetchApiTrades(wallet);
const positions = (await (await fetch(`${PERPS_API}/positions?walletAddress=${wallet}`)).json()).dataList;
const s = summarize(closedTrades(tradesFromApi(trades)));
console.log(`${trades.length} actions, ${s.trades} closed trades, ${s.liquidations} liquidations, net ${s.netPnl.toFixed(2)} $`);
mkdirSync("public/demo", { recursive: true });
writeFileSync(`public/demo/${name}.json`, JSON.stringify({ wallet, fetchedAt: new Date().toISOString(), trades, positions }));
console.log(`wrote public/demo/${name}.json`);
