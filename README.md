# Perps Coach

Ton coach de risque Jupiter Perps. Colle une adresse Solana : l'app reconstruit tout l'historique de trades (ouverts, fermés, liquidés), calcule le PnL net après tous les frais, montre tes mauvaises habitudes et estime ton risque de liquidation avant le prochain trade. Export CSV Koinly / CoinTracker.

Lecture seule : aucune connexion de wallet, aucune signature. Tout tourne dans le navigateur.

## Lancer

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # tests du cœur (décodage, trades, stats, risque, CSV)
npm run build
```

`/?demo` (non lié dans l'interface, secours hors réseau) : charge `public/demo/demo-api.json` (un vrai wallet : 524 trades, 46 liquidations) sans réseau.

Pour un vrai wallet, la source par défaut est l'API publique Jupiter Perps (`perps-api.jup.ag`) : tout l'historique et les positions ouvertes en une seconde. Le mode « On-chain (vérification) » des réglages décode directement les events du programme via RPC (plus lent ; une clé RPC Helius/Triton se colle dans les réglages et reste dans le localStorage).

## Régénérer la démo

```bash
npm run snapshot -- <wallet>          # écrit public/demo/demo-api.json
```

Plus de détails : [VISION.md](VISION.md), [AGENTS.md](AGENTS.md).

*Pas un conseil financier.*
