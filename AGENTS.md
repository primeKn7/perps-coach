# AGENTS.md — context for coding agents

Solana hackathon project (Perps & Prediction Markets, deadline Dec 8, 2026, 4pm ET).
**Perps Coach**: a risk coach for Jupiter Perps traders. See `README.md`.
(The earlier BetMe project, an Anchor program, is archived under the git tag `betme-v0`.)

## Stack

- Vite 6 + React 19 + TypeScript, no backend. UI in **English** (audience: judges and international traders).
- Tailwind CSS 4, scoped to the imported components (`src/tailwind.css`).
- `@solana/kit` (PDAs, addresses, base58), `@noble/hashes` (sha256 of discriminators).
- Tests: vitest (`npm test`). Build: `npm run build` (typecheck + vite).

## Layout

- `src/core/jupiter.ts` — Jupiter Perps constants (program, pool, custodies), position PDAs, decoding of Anchor `emit_cpi` events.
- `src/core/jupApi.ts` — **default source**: `perps-api.jup.ag/v1` API (`/trades?walletAddress=&start=0&end=N` = full history, `/positions`), grouping into trades, open positions.
- `src/core/fetchHistory.ts` — RPC: signatures of the 9 PDAs, then transactions (batched JSON-RPC, retries on 429/5xx).
- `src/core/trades.ts` — events → trades (gross PnL, trading/borrow/liquidation fees, net).
- `src/core/stats.ts` — breakdowns, insights, formatters, Welch t-test.
- `src/core/risk.ts` — risk estimate (Wilson + Bayesian shrinkage toward the overall rate).
- `src/core/tilt.ts` — revenge trading: trades opened < 15 min after a loss vs the others (gap, excess cost, Welch t).
- `src/core/rules.ts` — golden rules: counterfactual "without the trades that break the rule", validated on the most recent 30% of trades; violations for a planned trade.
- `src/core/verdict.ts` — the report's headline: biggest leak and the rule to start with.
- `src/core/showcase.ts` — figures from the real demo wallet, checked by a test.
- `src/core/csv.ts` — Koinly / CoinTracker / raw exports.
- `src/data.ts` — settings (source `api` | `rpc`), localStorage cache for RPC mode, demo loading.
- `src/App.tsx`, `src/styles.css` — UI.
- `src/AnalyticsOverview.tsx`, `src/components/ui/analytics-bento.tsx` — report overview cards (bento component adapted from vasnev.art).
- `src/PixelMarket.tsx` — landing animation.
- `public/demo/demo-api.json` — demo snapshot, raw API responses (`npm run snapshot -- <wallet> [name]`). Wallet `Dwuj6t…xvso`: 524 trades, 46 liquidations. Opened with `/?demo`.
- `scripts/find-demo.ts` — finds wallets with liquidations (slow on public RPC).

## Verified facts

- USD amounts have 6 decimals. `positionSizeUsd` = size **after** the event (0 = closed).
- `feeUsd` = position fees + funding (borrow). Net = Σ signed pnlDelta − fees; checked against the real cash flow on >20 trades (test).
- API: amounts are USD strings with 2 decimals; `size` = positive delta; `collateralUsdDelta` < 0 = collateral deposited; `fee` = total (base + impact + borrow + liquidation); `pnl` is gross on decreases.
- Liquidation fees validated: net = Σ pnl − Σ fee = real collateral flow, liquidations included (test on API fixture).

## Rules

- Never commit secrets (RPC key → entered in the UI or in `.env`, which is ignored).
- Keep code simple, no over-engineering.
- No AI `Co-Authored-By` lines in commits.
- Development on Windows: the toolchain runs in WSL (`wsl -d Ubuntu-24.04 -u root -- bash scripts/wsl.sh npm test`); `node_modules` can be a symlink into WSL (`scripts/install-wsl.sh`). On Mac/Linux, `npm install` is enough.
