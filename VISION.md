# Perps Coach — Vision du projet

> Colle ton wallet. Découvre ce que tes trades Jupiter Perps te coûtent vraiment, et ton risque réel avant le prochain.

Hackathon : [Solana — Perps & Prediction Markets](https://hackathons.solana.com/hackathons/perps-and-prediction-markets)
Deadline : **mardi 8 décembre 2026, 16h ET**. Équipe : primeKn7 + Yazid-006 (idée de Yazid).

## 1. Le problème

Les traders de perps sur Jupiter ne connaissent pas leur vrai PnL. L'interface montre des positions une par une : les frais d'ouverture/fermeture, le borrow horaire et les liquidations sont éparpillés. Personne ne sait :

- combien les frais ont mangé de son gain brut ;
- à quel levier, à quelle heure, sur quel actif il perd le plus ;
- quel est **son** risque de liquidation, d'après **son** historique, avant d'ouvrir un trade.

## 2. La solution

Une app web, en lecture seule (aucune signature, aucune connexion de wallet) :

1. **Colle ton adresse** Solana.
2. **Historique reconstruit** depuis la chaîne : chaque trade (ouvert, fermé, liquidé) avec PnL net après tous les frais.
3. **Mauvaises habitudes** : ventilation par levier, actif, sens, heure, jour, durée ; insights rédigés (« les frais mangent 68 % de ton brut », « au-dessus de ×20 tu perds… »).
4. **Simulateur de risque perso** : choisis actif / sens / levier → probabilité de liquidation et de gain d'après tes trades similaires (intervalle de confiance, lissage pour petits échantillons).
5. **Export fiscal** CSV Koinly / CoinTracker.

## 3. Comment ça marche

- Les positions Jupiter Perps sont des PDA déterministes (9 par wallet). On récupère leurs signatures via RPC.
- Chaque transaction contient des events Anchor (`emit_cpi`) qu'on décode : increase / decrease / liquidation, avec frais et PnL.
- Tout tourne dans le navigateur. RPC public par défaut, RPC perso (Helius, etc.) configurable. Cache localStorage : seules les nouvelles transactions sont téléchargées.

## 4. Pourquoi c'est intéressant pour le hackathon

- Cœur du thème « Perps » : outil de gestion du risque pour traders de perps.
- Données 100 % on-chain, vérifiables (lien Solscan pour chaque trade).
- Aucun smart contract à auditer, aucun fonds en jeu : démo fiable.

## 5. Limites connues

- RPC public lent et limité : un RPC perso est recommandé pour les gros wallets.
- Sémantique des frais de liquidation encore à valider sur une vraie liquidation.
- Pas un conseil financier.
