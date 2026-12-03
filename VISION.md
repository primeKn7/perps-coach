# BetMe — Vision du projet

> Transformer n'importe quel « bet? » sur Twitter en un vrai pari, réglé on-chain.

Hackathon : [Solana — Perps & Prediction Markets](https://hackathons.solana.com/hackathons/perps-and-prediction-markets)
Deadline : **mardi 8 décembre 2026, 16h ET**. Équipe de deux.

---

## 1. Le problème

Sur Crypto Twitter, les gens débattent en permanence : « ETH ne passera jamais 5k », « ce projet ne sortira pas avant mars », « tu ne ship rien cette semaine ». Quelqu'un répond « bet? »… et rien ne se passe :

- **personne ne tient l'argent** (il faut faire confiance à l'autre ou à un tiers) ;
- **personne n'arbitre** (qui décide qui a gagné ?) ;
- **la question est floue** (« réussir », « bientôt », « gros pump »), donc impossible à trancher.

Les plateformes existantes (Polymarket, Kalshi) ne listent que les marchés qu'elles choisissent. Les paris entre particuliers, ceux qui naissent dans les conversations, n'ont aucun outil.

## 2. La solution

**BetMe** permet de créer un pari YES/NO en quelques secondes, de le partager directement dans un fil X, et de le faire régler automatiquement.

1. **Créer** : on colle le lien d'un tweet ou on tape sa position.
2. **Clarifier (IA)** : l'IA reformule en une question précise, avec une date limite et une source officielle de résolution. Elle **refuse** les questions invérifiables ou manipulables.
3. **Partager** : on obtient un **Blink** (Solana Action) qu'on poste en réponse au tweet. Les gens parient YES ou NO **sans quitter X**.
4. **Résoudre** : à l'échéance, le résultat est déterminé automatiquement (voir §4), avec une fenêtre de contestation.
5. **Réclamer** : les gagnants récupèrent leur mise + leur part du pool perdant.

## 3. Utilisateur cible

Les membres de Crypto Twitter et des communautés Discord crypto qui débattent, font des prédictions et veulent « mettre leur argent où est leur bouche ». Petites mises, entre amis ou entre inconnus d'un même fil.

## 4. Deux types de paris, un seul produit

| | **Pari sur un fait** | **Défi personnel** |
|---|---|---|
| Exemple | « ETH > 5k le 31 décembre » | « Bet me je ne ship pas 10 commits cette semaine » |
| Résolu par | **IA** (Claude + recherche web, sources officielles uniquement) | **Données** (API GitHub), sans IA |
| Confiance | IA + fenêtre de contestation | Déterministe, vérifiable par tous |

Le pitch : *« Les faits sont résolus par l'IA avec ses sources. Les défis sont résolus par les données. »*

Le défi personnel transforme la manipulation du créateur en fonctionnalité : il a tout intérêt à réussir. C'est un outil d'engagement (même principe que stickK, prouvé par l'économie comportementale).

## 5. Pourquoi Solana

- **Blinks / Solana Actions** : parier directement dans un tweet, impossible ailleurs avec cette fluidité.
- **Frais quasi nuls** : des mises de 0,05 SOL ont du sens.
- **Finalité < 1 s** : l'expérience ressemble à une app, pas à une blockchain.

## 6. Design du marché

- **Parimutuel (pools YES / NO)**, pas de carnet d'ordres ni d'AMM : aucun besoin de liquidité initiale, idéal pour des marchés créés par n'importe qui avec peu de participants.
- Gain = mise + part proportionnelle du pool perdant.
- **Remboursement intégral** si le marché est Invalid ou si le camp gagnant n'a aucune mise.
- **Commission créateur de 1 %** (modèle économique + incitation à créer des marchés).

## 7. Résolution et confiance

- **Création** : l'IA vérifie que la question est résolvable et écrit des critères précis. Question et critères sont **immuables** une fois créés.
- **Résolution IA** : retourne `{ outcome, confidence, reasoning, sources }`. Si `CANNOT_DETERMINE` ou confiance < 0,8 → **Invalid** (remboursement).
- **Fenêtre de contestation** : après la proposition de l'IA, un parieur peut contester en déposant une caution (24 h en prod, ~2 min en démo).
- **Transparence** : le raisonnement et les sources sont affichés sur la page du marché.

## 8. Architecture

- **Programme Anchor (Rust)** sur devnet : `create_market`, `place_bet`, `resolve_market`, `claim` (+ contestation). PDAs : Market, Vault, Position. Maths en `u128` checked, codes d'erreur custom, events.
- **Frontend Next.js** (App Router, TypeScript, Tailwind, mobile-first) + wallet-adapter (Phantom).
- **Endpoint Blinks** (Solana Actions) servi par Next.js.
- **Résolveur IA** : script Node/TS (Claude API + web search), signe avec une keypair chargée depuis `.env`.
- **Résolveur GitHub** : script Node/TS qui lit l'API publique GitHub.

## 9. Périmètre et planning

| Jour | Objectif |
|---|---|
| 1 | Setup outils (WSL si besoin), programme Anchor : create_market + place_bet + tests |
| 2 | resolve_market + claim + contestation + tests, déploiement devnet |
| 3 | Frontend + Blinks + résolveur IA (création et résolution) |
| 4 | **Seulement si le cœur est solide** : type « Défi GitHub » |
| 5 | Seed de marchés démo, README, DEMO.md, vidéo. **Aucune nouvelle feature.** |

**Hors périmètre** : réputation des créateurs, bounty pm-AMM, carnet d'ordres, mainnet.

Si on prend du retard, le défi GitHub saute en premier, sans regret : le produit tient debout sans lui.

## 10. Démo (vidéo de 2 min)

1. Un tweet de débat → on colle le lien dans BetMe.
2. L'IA propose une question claire + source → création du marché.
3. On poste le Blink en réponse → deux wallets parient YES et NO depuis X.
4. Le marché expire → l'IA résout, affiche son raisonnement et ses sources.
5. Le gagnant réclame ses gains (lien Solana Explorer).
6. Bonus : un défi GitHub résolu automatiquement par les données.

## 11. Critères des juges → nos réponses

| Critère | Réponse |
|---|---|
| Utilisateur et problème réels | Les débats sur CT n'ont aucun moyen de se régler |
| Démo de bout en bout | Tweet → Blink → paris → résolution → claim, en live sur devnet |
| Pourquoi Solana | Blinks, frais quasi nuls, finalité instantanée |
| Qualité d'exécution | Tests des cas limites, UX soignée, liens Explorer, sources IA visibles |
