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

Bouton « Voir un exemple » : charge `public/demo/demo.json` sans RPC.

Pour un vrai wallet, le RPC public Solana marche mais est lent. Une clé RPC gratuite (Helius, Triton…) se colle dans les réglages de la page d'accueil ; elle reste dans le localStorage du navigateur.

## Régénérer la démo

```bash
RPC_URL=https://... npm run snapshot -- <wallet> demo 1500
```

Plus de détails : [VISION.md](VISION.md), [AGENTS.md](AGENTS.md).

*Pas un conseil financier.*
