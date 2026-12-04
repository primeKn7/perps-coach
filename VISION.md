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
2. **Historique reconstruit** (API Jupiter Perps, vérifiable on-chain) : chaque trade (ouvert, fermé, liquidé) avec PnL net après tous les frais.
3. **Mauvaises habitudes** : ventilation par levier, actif, sens, heure, jour, durée ; insights rédigés (« les frais mangent 68 % de ton brut », « au-dessus de ×20 tu perds… »).
4. **Simulateur de risque perso** : choisis actif / sens / levier → probabilité de liquidation et de gain d'après tes trades similaires (intervalle de confiance, lissage pour petits échantillons).
5. **Positions ouvertes** : distance à la liquidation et risque perso pour chaque position en cours.
6. **Export fiscal** CSV Koinly / CoinTracker.

## 3. Comment ça marche

- Source par défaut : l'API publique Jupiter Perps (`/v1/trades`, `/v1/positions`). Chaque action (increase / decrease / liquidation) porte ses frais (base, borrow, liquidation), son PnL brut et son hash de transaction.
- On regroupe les actions par compte de position : un trade va de taille 0 à taille 0 (ou liquidation). PnL net = Σ PnL brut − Σ frais, et il est égal au flux réel de collatéral (testé).
- Mode vérification : les positions sont des PDA déterministes (9 par wallet) ; on récupère leurs signatures via RPC et on décode les events Anchor (`emit_cpi`). Cache localStorage.
- Tout tourne dans le navigateur, aucun backend.

## 4. Pourquoi c'est intéressant pour le hackathon

- Cœur du thème « Perps » : outil de gestion du risque pour traders de perps.
- Données 100 % on-chain, vérifiables (lien Solscan pour chaque trade).
- Aucun smart contract à auditer, aucun fonds en jeu : démo fiable.

## 5. Limites connues

- Dépend de la disponibilité de l'API Jupiter ; le mode on-chain reste possible (RPC public lent, RPC perso recommandé).
- Le risque estimé est statistique (tes trades passés similaires), pas un modèle de marché.
- Pas un conseil financier.
