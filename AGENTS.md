# AGENTS.md — contexte pour les agents de codage

Projet hackathon Solana (Perps & Prediction Markets, deadline 8 déc. 2026 16h ET).
**Perps Coach** : coach de risque pour traders Jupiter Perps. Voir `VISION.md`.
(L'ancien projet BetMe, programme Anchor, est archivé sous le tag git `betme-v0`.)

## Stack

- Vite 6 + React 19 + TypeScript, aucun backend. UI en **anglais** (cible : juges et traders internationaux).
- `@solana/kit` (PDA, adresses, base58), `@noble/hashes` (sha256 des discriminators).
- Tests : vitest (`npm test`). Build : `npm run build` (typecheck + vite).

## Arborescence

- `src/core/jupiter.ts` — constantes Jupiter Perps (programme, pool, custodies), PDA de positions, décodage des events Anchor `emit_cpi`.
- `src/core/jupApi.ts` — **source par défaut** : API `perps-api.jup.ag/v1` (`/trades?walletAddress=&start=0&end=N` = tout l'historique, `/positions`), regroupement en trades, positions ouvertes.
- `src/core/fetchHistory.ts` — RPC : signatures des 9 PDA puis transactions (batch JSON-RPC, retries 429/5xx).
- `src/core/trades.ts` — events → trades (PnL brut, frais trading/borrow/liquidation, net).
- `src/core/stats.ts` — ventilations, insights (texte FR), formatters.
- `src/core/risk.ts` — estimation du risque (Wilson + lissage bayésien vers le taux global).
- `src/core/tilt.ts` — trading de revanche : trades ouverts < 15 min après une perte vs les autres (écart, coût en excès, t de Welch).
- `src/core/rules.ts` — règles d'or : contrefactuel « sans les trades qui enfreignent la règle », validé sur les 30 % de trades récents ; violations d'un trade prévu.
- `src/core/csv.ts` — exports Koinly / CoinTracker / brut.
- `src/data.ts` — réglages (source `api` | `rpc`), cache localStorage du mode RPC, chargement démo.
- `src/App.tsx`, `src/styles.css` — UI.
- `public/demo/demo-api.json` — snapshot démo, réponses API brutes (`npm run snapshot -- <wallet> [nom]`). Wallet `Dwuj6t…xvso` : 524 trades, 46 liquidations.
- `scripts/find-demo.ts` — cherche des wallets avec liquidations (lent sur RPC public).

## Faits vérifiés

- Montants USD à 6 décimales. `positionSizeUsd` = taille **après** l'event (0 = fermé).
- `feeUsd` = frais de position + funding (borrow). Net = Σ pnlDelta signé − frais ; vérifié contre le cash-flow réel sur >20 trades (test).
- API : montants en chaînes USD à 2 décimales ; `size` = delta positif ; `collateralUsdDelta` < 0 = collatéral déposé ; `fee` = total (base + impact + borrow + liquidation) ; `pnl` brut sur les decreases.
- Frais de liquidation validés : net = Σ pnl − Σ fee = flux de collatéral réel, liquidations comprises (test sur fixture API).

## Règles

- Jamais de secrets dans le repo (clé RPC → saisie dans l'UI ou `.env`, ignoré).
- Code simple, pas de sur-ingénierie.
- Pas de ligne `Co-Authored-By` d'IA dans les commits.
- Dev sous Windows : la toolchain tourne dans WSL (`wsl -d Ubuntu-24.04 -u root -- bash scripts/wsl.sh npm test`) ; `node_modules` peut être un symlink vers WSL (`scripts/install-wsl.sh`). Sur Mac/Linux : `npm install` suffit.
