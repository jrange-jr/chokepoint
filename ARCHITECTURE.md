# ARCHITECTURE.md — CHOKEPOINT System Architecture

## 1. Overview
**CHOKEPOINT** (`JR // CHOKEPOINT`) is a 100% client-side, deterministic Hard Fearless Draft & GRID Macro Desk built for Cloud9 League of Legends coaching staffs. It runs at `$0.00` API cost with zero server dependencies, zero external LLM calls, and `<20ms` full candidate search latency in the browser.

## 2. Data Pipeline (Offline Build-Time Compilation)
- **Source (Read-Only):** `../stl-hackathon-2026-grid-starter/lol/` (745 pro LoL series, patches `15.1`–`16.17`, including 53 `Cloud9 Kia` series).
- **Compiler:** `scripts/compile-grid-aggregates.mjs` decompresses `.jsonl.zst` streams strictly in memory via Node.js built-in `zlib.zstdDecompressSync` — zero raw `.jsonl` or `.zst` files are ever written to or committed in this repository.
- **Reversal, Role, Item & Objective Normalization:**
  - Explicit LIFO handling of GRID `!` reversals (`team-!banned-character`, `team-!picked-character`, `player-!purchased-item`).
  - Deterministic 3-Signal Role Inference (`TOP`, `JGL`, `MID`, `BOT`, `SUP`) combining: (a) starting/role items (`World Atlas` by name and UUID `8ab7ac32-702d-3c63-8dea-be07300d075e`, jungle starter items + early `<=600s` camp kills), (b) pre-5:00 `(x, y)` lane coordinates + 10m `netWorth` rank, and (c) Pass-2 per-player majority-role consensus solved via 1-to-1 bijective assignment per team per game.
  - Real Historical **Core Items** extracted per champion from final inventories / `!`-reconciled purchases matched against Riot Data Dragon `16.24.1` `item.json` (filtering out consumables, trinkets, and boots).
  - Champion `damageType` (`AD`/`AP`/`MIXED`) and `isFrontline` tags sourced from official Riot Data Dragon `16.24.1` `champion.json`.
  - Team early macro metrics (`earlyObjectives.firstVoidgrubsPct`, `firstDragonPct`, and exact `n`) plus per-player `avgGD14`.
  - Dynamic patch-aware objective profiling (`15.x` vs `16.x`, e.g., `Atakhan` present in `15.x`, absent in `16.x`; team-deduplicated Outer T1 vs All-Tier T1–T3 `TurretPlate` schemas).
- **Output Artifact:** `src/data/grid-aggregates.json` (`< 1.0 MB`; current output `547,388` bytes), containing all `173` Data Dragon champions, `coreItems`, damage/archetype tags, `TOP_JGL` / `MID_JGL` / `BOT_SUP` duo rows, role matchups, team comfort pools, current-team starters, patch/date metadata, a chronological hold-out receipt, and 3 `Cloud9 Kia` showcase series (`3000378`, `3000374`, `2796222`).

## 3. Core Deterministic Engine (`src/engine/`)
- `src/engine/grid-invariants.ts` *(JetBrains Junie CLI artifact)*: Canonical 20-step draft schedule, LIFO reversal playback (`applyDraftReversals`), Hard Fearless pick-vs-ban asymmetry validator (`validateHardFearlessLockout`), and `[ROLE / FLEX]` legality validator (`validateRoleLegality`).
- `src/engine/bitmask.ts`: `Uint32Array(6)` 192-bit availability bitmask enforcing Hard Fearless pick lockouts across Games 1–5 while resetting bans each game.
- `src/engine/solver.ts`: `<20ms` Client-Side Bitmask Dual-Solver & Empirical Draft Edge:
  - **Admissibility Sieve (`b <= 7`)** enforcing strict role/flex legality (`isStrictRoleEligible`), 15.x/16.x recency-weighted champion priors with Empirical Bayes shrinkage (`kappa = 16`), and role-conditioned player comfort deltas.
  - **GRID Hold-Out Tested Prior (`computeLiveDraftWinProb`):** Logistic `BLUE % vs RED %` draft estimate from 745-series GRID inputs. The chronological 15.x→16.x receipt showed no measurable Brier or log-loss lift over the side-only baseline at recorded precision; no calibration or win-rate lift claim is made.
  - **Tactical Horizon (`H = 4`)** with Zobrist set-symmetry transposition table, *Safe Floor* (Alpha-Beta Minimax) vs *Punish Ceiling* (GRID-Dirichlet Expectimax), and 5-axis structural archetype rollout.
  - **Counter-Removal, Comp Profile & Bo5 Fearless Ripple:** Surfaces burned/banned historical counters (`n >= 4`), AD/AP/Frontline Comp Profile warnings, and forward Bo5 pool squeeze.
- `src/engine/presets.ts`: Instant Game 4/5 crisis boot (`buildBoardFromSeries`) and step-by-step replay (`buildBoardAtDraftStep`) for the Live Draft Feed.
- `src/engine/live-bridge.ts` & `scripts/live-bridge.mjs`: Zero-dependency Node SSE bridge (`http://127.0.0.1:4141/events` with a strict CORS origin allowlist in `scripts/live-bridge-cors.mjs` — any other web origin gets `403` — plus `Access-Control-Allow-Private-Network: true`) protocol-compatible with Riot LCU Champ Select (`lockfile`) and Riot Live Client Data (`https://127.0.0.1:2999/liveclientdata/allgamedata`). Verified via official schema fixture unit tests (`src/engine/__tests__/live-bridge.test.ts`). Optional, off by default, read-only (`GET` requests only), practice/scrim use only; never reads game memory, never unmasks ranked lobbies, zero background polling on boot.
- `src/engine/grid-upload.ts` & `src/engine/scrim-overrides.ts`: Fail-closed local GRID JSON/JSONL validator (streaming, multi-game, `250 MB` ceiling) and browser `localStorage` Scrim-Hot overrides (role-scoped, non-finite values rejected).
- `src/engine/live-session.ts`: Live Bo5 session state persisted in `localStorage`; corrupted saved state is discarded on load instead of crashing the board.

## 4. Broadcast-Native UI (`src/components/` & `src/lib/`)
- `src/lib/ddragon.ts` & `src/components/ChampionAvatar.tsx`: Official Riot Data Dragon `16.24.1` champion portrait & Core Item icon URLs with full special-key mapping (`MonkeyKing`, `Kaisa`, `KSante`, `Renata`, etc.) and clean SVG/monogram `onError` fallbacks.
- **4-Block Matte Broadcast Layout:** Calm Top Header (consolidated `Live Sync ▾` popover + `Empirical Draft Edge` bar), Blue Side `B1–B5` + Slashed Bans, Red Side `R1–R5` + Slashed Bans, and Center Dark Summoner's Rift Vector Map (with dynamic Blue/Red side-aware tactical vectors and Opponent First Voidgrubs/Dragon % split) + CHOKEPOINT Call Card.
- **3 Slide-Over Drawers:** `G1–G5 Burned Ledger`, `Scouting, Core Items & Pools` (Opponent Repeated Tendencies, Game 1 → Game 5 Fearless Shift, player `GD@14`, historical Core Items, Scrim-Hot overrides, fail-closed GRID upload), and `Math & Sources`.
- **Customizable 1-Page `@media print` LAN Stage Binder (`src/engine/stage-binder.ts`, `src/components/StageBinderPrint.tsx`):** Interactive Stage Binder Customizer & Live Preview modal (`localStorage`-persisted section toggles with `Reset Default`, hidden during `@media print`) producing a crisp single-page LAN stage sheet.
