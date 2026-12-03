# BetMe — Guide pour les agents de codage

Ce fichier est le point d'entrée pour tout agent (Claude Code, Codex, Cursor…) qui travaille sur ce dépôt.
Lis-le en entier, puis lis [VISION.md](VISION.md) pour la vision produit complète.

## Le projet en une phrase

Transformer n'importe quel « bet? » sur Twitter en un vrai pari YES/NO réglé on-chain sur Solana :
l'IA reformule la question en critères précis, un Blink est partagé sur X, les gens parient dans le fil,
puis le résultat est tranché automatiquement (IA + recherche web, avec une fenêtre de contestation).

- Hackathon : Solana « Perps & Prediction Markets » — https://hackathons.solana.com/hackathons/perps-and-prediction-markets
- **Deadline : mardi 8 décembre 2026, 16h ET.**
- Équipe de deux : `primeKn7` et `Yazid-006`.
- Langue de l'équipe : français.

## Où on en est

| Phase | Contenu | État |
|---|---|---|
| 1 | Programme Anchor : `create_market` + `place_bet` + tests | ✅ Fait |
| 2 | `resolve_market` + `claim` (fenêtre de contestation, 1 % de frais créateur, remboursements) + tests, déploiement devnet | ⏳ Prochaine |
| 3 | Frontend Next.js + wallet-adapter + Blinks (Solana Actions) | À faire |
| 4 | Résolveur IA (Node + Claude API + recherche web) : clarification à la création, résolution, sources affichées dans l'UI | À faire |
| 5 | Script de seed, README, DEMO.md (script de la démo de 2 min) | À faire |
| Bonus | Paris « défi GitHub » résolus par l'API GitHub (seulement si le cœur est solide) | Optionnel |
| 6 | Badge de réputation | Abandonné sauf s'il reste du temps |

## Règles de travail

- **Une phase à la fois.** À la fin de chaque phase : lancer les tests, faire un commit, résumer (ce qui marche, comment l'essayer, la suite), puis **attendre le feu vert** de l'humain avant la phase suivante.
- **Code simple et lisible**, pas de sur-ingénierie. Si quelque chose prend trop de temps, proposer une alternative plus simple plutôt que de bloquer.
- **Secrets** : jamais de clé API ni de keypair dans le dépôt. Tout vient de `.env` (ignoré par git, voir `.gitignore`). La keypair du résolveur est chargée depuis l'environnement.
- **Devnet** : les airdrops sont limités, utiliser de petits montants et prévenir l'humain quand il faut passer par le faucet web (https://faucet.solana.com).
- **Commits** : pas de ligne `Co-Authored-By` pour un agent IA dans les messages de commit.
- **Avant de commencer** : `git pull`, pour ne pas écraser le travail de l'autre membre de l'équipe. Se répartir les zones (ex. l'un sur le programme, l'autre sur le frontend) pour éviter les conflits.

## Stack et versions

- **Anchor 1.1.2**, Solana CLI 3.1.x (Agave), Rust **1.89.0** (fixé par `rust-toolchain.toml`).
- Package TS : **`@anchor-lang/core`** (et non `@coral-xyz/anchor`, c'est l'ancien nom).
- Tests : mocha + chai via `ts-mocha`, gestionnaire de paquets **yarn**.

### Pièges d'Anchor 1.x déjà rencontrés

- `CpiContext::new` prend un **`Pubkey`** comme premier argument : `ctx.accounts.system_program.key()`, pas `.to_account_info()`.
- `anchor test` utilise **surfpool** par défaut : lancer `anchor test --validator legacy` pour utiliser `solana-test-validator`.
- L'horloge du validateur local est en retard sur l'heure réelle : dans les tests, utiliser l'heure on-chain (`chainNow()` / `waitUntilChainTime()` dans `tests/betme.ts`), pas `Date.now()`, dès qu'un test dépend du temps.

## Lancer les tests

Linux / macOS (avec Solana, Anchor et yarn installés) :

```bash
yarn install
anchor test --validator legacy
```

Windows (le projet est développé via WSL Ubuntu-24.04) :

```powershell
wsl -d Ubuntu-24.04 -u root --cd <chemin WSL du repo> -- bash scripts/wsl.sh anchor test --validator legacy
```

`scripts/wsl.sh` met la toolchain Solana sur le PATH et se place à la racine du dépôt.
Sur la machine de `primeKn7`, `target/` et `node_modules/` sont des liens symboliques vers le disque Linux (plus rapide que OneDrive) ; ils sont ignorés par git.

## Architecture du programme (`programs/betme/src/lib.rs`)

Program ID (localnet) : `DNdReMjyLRn3MXX9enxAiUKBiGcd4VzyqhgWEyjaWAKf`. Tout le programme tient dans un seul fichier.

### Comptes (PDA)

| Compte | Seeds | Rôle |
|---|---|---|
| `Market` | `["market", creator, market_id (u64 LE)]` | Question, critères, `end_time`, `resolver`, `yes_pool`, `no_pool`, `outcome`, bumps |
| Vault | `["vault", market]` | `SystemAccount` qui détient les SOL misés. Financé avec le minimum de rent à la création pour pouvoir être vidé par les paiements |
| `Position` | `["position", market, user]` | `yes_amount`, `no_amount`, `claimed` d'un utilisateur (créé avec `init_if_needed`) |

`Outcome` : `Unresolved | Yes | No | Invalid`. `Side` : `Yes | No`.

### Instructions existantes

- `create_market(market_id, question ≤ 200 octets, resolution_criteria ≤ 500 octets, end_time > now, resolver)` : crée le marché et finance le vault. Émet `MarketCreated`.
- `place_bet(side, amount > 0)` : uniquement si `Unresolved` et `now < end_time`. Transfère les SOL vers le vault, met à jour le pool et la position (maths vérifiées). Émet `BetPlaced`.

Erreurs (`BetmeError`) : `QuestionEmpty`, `QuestionTooLong`, `CriteriaEmpty`, `CriteriaTooLong`, `EndTimeInPast`, `ZeroAmount`, `BettingClosed`, `MarketAlreadyResolved`, `Overflow`.

### Design prévu pour la phase 2

- **Pari mutuel** : les gagnants se partagent le pool total au prorata de leur mise sur le côté gagnant.
- **1 % de frais pour le créateur**, prélevé sur le pool.
- **Remboursement intégral** si le résultat est `Invalid` ou si personne n'a misé sur le côté gagnant.
- `resolve_market` signé uniquement par `market.resolver`, après `end_time`. Ensuite, une **fenêtre de contestation** avant que `claim` soit possible.
- `claim` : une seule fois par position (`claimed = true`), payé depuis le vault (PDA signer).
- Le résolveur IA (phase 4) répond en JSON strict `{outcome, confidence, reasoning, sources}` ; `CANNOT_DETERMINE` ou `confidence < 0.8` donnent `Invalid`.

## Arborescence

```
programs/betme/src/lib.rs   programme Anchor
tests/betme.ts              tests mocha (9 tests, tous verts)
scripts/wsl.sh              lance la toolchain depuis Windows via WSL
migrations/deploy.ts        script de déploiement Anchor (vide pour l'instant)
VISION.md                   vision produit, plan sur 5 jours, script de démo
```
