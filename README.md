# Perps Coach

A read-only risk coach for Jupiter Perps traders on Solana. Enter a wallet address to review open, closed, and liquidated trades, see net P&L after fees, spot trading patterns, estimate personal liquidation risk before a trade, and export records for Koinly or CoinTracker.

Perps Coach never connects to a wallet or requests a signature. Analysis runs in your browser.

## Run locally

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # core tests: decoding, trades, stats, risk, and CSV exports
npm run build
```

Open `/?demo` to load the bundled offline example from `public/demo/demo-api.json` (524 trades and 46 liquidations).

For a wallet address, the default data source is the public Jupiter Perps API (`perps-api.jup.ag`), which provides trade history and open positions. The optional **On-chain verification** mode decodes program events through an RPC provider. It can take longer; you can enter a Helius or Triton RPC URL in the app settings. The URL is stored in your browser's local storage.

## Refresh the demo snapshot

```bash
npm run snapshot -- <wallet> [name]
```

See [VISION.md](VISION.md) for the project overview and [AGENTS.md](AGENTS.md) for contributor context.

*This project does not provide financial advice.*
