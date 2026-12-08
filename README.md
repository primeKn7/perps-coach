# Perps Coach

**Paste a Solana wallet. See what your Jupiter Perps trades really cost you, which habit costs the most, and your risk before the next trade.**

Perps Coach is a read-only risk coach for Jupiter Perps traders. It rebuilds every trade from public data, prices your habits in dollars, and tells you the one rule that would have saved you the most money.

- **Live app:** https://perps-coach.vercel.app
- **Pitch video:** https://youtu.be/qjNGbKzcnMU
- **Technical video:** https://youtu.be/MQaeAOvq_h0
- **Hackathon:** [Solana — Perps & Prediction Markets](https://hackathons.solana.com/hackathons/perps-and-prediction-markets), main track

_The pitch and technical videos were produced with AI (synthetic voice-over, motion-design visuals and editing)._

No wallet connection, no signature, no backend. Everything runs in your browser.

---

## The problem

Jupiter Perps shows positions one at a time. Opening and closing fees, hourly borrow fees and liquidations are spread across separate actions. So a trader cannot easily answer three basic questions:

1. **Am I actually making money after fees?** Gross PnL can be positive while the account bleeds.
2. **Which of my habits is costing me?** Leverage, asset, time of day, and above all the trade opened right after a loss.
3. **How risky is the trade I am about to open, given how I trade?**

Generic dashboards show totals. They do not tell a trader *what to change*.

### A real example

On a real wallet with 524 Jupiter Perps trades (bundled as the offline snapshot):

**Test wallet:** `Dwuj6toBNw6ti1BWqVxiD8Usj2XprucPp4YcKLiRxvso`

| | |
|---|---|
| Net PnL after fees | **−$2,517** |
| Gross PnL before fees | +$4,332 |
| Fees paid | $6,849 |
| Liquidations | 46 |
| Trades opened within 15 min of a loss | 150, at **−$24.07** per trade |
| All other trades | **+$2.92** per trade |
| Extra cost of those revenge trades | **$4,049** |
| Rule "Wait 15 min after a loss before trading again" | would have saved **$3,610** |

The trader was profitable before fees and lost money overall. The biggest leak was not the market, it was the trade right after a loss. That is the verdict Perps Coach gives in the first screen.

## Who it is for

Active Jupiter Perps traders who trade often, use leverage, and want to stop repeating the same costly mistakes. Also useful for anyone who needs a clean trade history for taxes.

## What it does

1. **Verdict first.** One sentence: how much you are up or down after fees, the biggest leak, and the rule to start with.
2. **Annotated PnL curve.** Cumulative net PnL with revenge trades, liquidations and the most expensive tilt episode marked on it.
3. **Revenge-trading (tilt) detector.** Compares trades opened within 15 minutes of a losing trade with all other trades, computes the extra cost in dollars, and reports how solid the signal is (Welch t-test: strong, likely or weak).
4. **Golden rules priced in dollars.** Tests simple rules (max leverage, avoid an asset, avoid a time slot, wait after a loss) by removing the trades that break them. A rule is only suggested if it also holds on the most recent 30% of trades.
5. **Personal pre-trade risk simulator.** Pick asset, side and leverage: get your liquidation and win probability from your own similar past trades, with a confidence interval. It warns you if the planned trade breaks one of your rules.
6. **Open positions.** Distance to liquidation and personal risk level for every open position.
7. **Breakdowns and full history.** PnL by leverage, asset, side, hour, weekday and duration. Every trade is filterable (losses, wins, liquidated, after a loss) and links to its transaction on Solscan.
8. **Tax export.** CSV for Koinly, CoinTracker, or raw data.
9. **Shareable reports.** Each report has its own URL (`?wallet=…`).

## Why Solana

- **The data is public and verifiable.** Every Jupiter Perps position is a program account and every increase, decrease or liquidation is an on-chain event. Perps Coach can rebuild a trader's full history without asking for any permission, and every number links back to a transaction.
- **No trust required.** The app never touches funds or keys. Optional on-chain mode decodes the program's Anchor events (`emit_cpi`) directly from an RPC, so the Jupiter API result can be checked against the chain.
- **Cheap, fast trading creates the problem.** Low fees and instant execution make it easy to reopen a position seconds after a loss. That is exactly the behaviour the coach measures.

## How it works

- **Data source (default):** the public Jupiter Perps API (`perps-api.jup.ag/v1/trades`, `/v1/positions`). Each action carries its fees (base, borrow, liquidation), gross PnL and transaction hash.
- **On-chain verification (optional):** positions are deterministic PDAs per wallet. The app fetches their signatures over RPC and decodes the Anchor events. This mode needs your own RPC URL (Helius, Triton…) because the public Solana RPC blocks browser requests. The URL stays in your browser's local storage.
- **Trade reconstruction:** actions are grouped per position account. A trade runs from size 0 back to size 0, or to a liquidation. Net PnL = sum of gross PnL − sum of fees, and is tested to match the real collateral flow.
- **Statistics:** Wilson intervals and beta-binomial shrinkage for small samples in the risk simulator; Welch t-tests to decide whether an insight is shown and how strong the tilt signal is; counterfactual rules validated on recent trades.

## Honest limits

- On the example wallet the tilt signal is "likely" (t ≈ −1.7), not "strong". The app says so.
- Rule savings are estimates: they assume the removed trades would not have been replaced by others.
- Time-of-day rules use the browser's time zone.
- Risk is statistical (your similar past trades), not a market model.
- Depends on the Jupiter API being available; the on-chain mode is the fallback.
- Not financial advice.

## Built during the hackathon

The repository started on December 3, 2026. Everything in it was built during the hackathon: trade reconstruction, on-chain decoding, statistics, tilt detection, golden rules, verdict, simulator, report UI and exports. An early prediction-market prototype (an Anchor program) was dropped on December 4 in favour of Perps Coach.

## Run locally

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # 29 tests: decoding, trade reconstruction, stats, risk, tilt, rules, verdict, CSV
npm run build
```

`/?demo` opens the bundled offline snapshot (`public/demo/demo-api.json`), a backup for presentations without network.

Refresh the snapshot from a real wallet:

```bash
npm run snapshot -- <wallet> [name]
```

## Project structure

```
src/
  core/
    jupApi.ts, jupiter.ts, fetchHistory.ts   data sources (Jupiter API, on-chain decoding)
    trades.ts                                trade reconstruction
    stats.ts, risk.ts                        breakdowns, insights, risk estimate
    tilt.ts, rules.ts, verdict.ts            revenge trading, golden rules, verdict
    csv.ts                                   Koinly / CoinTracker / raw exports
    *.test.ts                                tests
  App.tsx                                    report UI
  AnalyticsOverview.tsx, PixelMarket.tsx     overview cards, landing animation
```

Stack: Vite, React 19, TypeScript, Tailwind CSS 4, `@solana/kit`, `@noble/hashes`, Vitest.

## Open-source components and assets

- [Wura mi](src/assets/fonts/wura/OFL.txt) by GemmaS, SIL Open Font License (titles)
- [Work Sans](https://fontsource.org/fonts/work-sans) via Fontsource, SIL Open Font License (body text)
- Geist and Geist Mono (Google Fonts) in the analytics overview
- The analytics bento cards (`src/components/ui/analytics-bento.tsx`) are adapted from a component by [vasnev.art](https://vasnev.art)
- Libraries listed in `package.json`

## Team

- [primeKn7](https://github.com/primeKn7)
- [Yazid-006](https://github.com/Yazid-006)

*Perps Coach does not provide financial advice.*
