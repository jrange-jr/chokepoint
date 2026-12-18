# JR // CHOKEPOINT — Hard Fearless Draft & Macro Desk

**Live App:** [https://chokepoint-jr.vercel.app](https://chokepoint-jr.vercel.app) · **Source:** [https://github.com/jrange-jr/chokepoint](https://github.com/jrange-jr/chokepoint) · **License:** `AGPL-3.0-only`

**JR // CHOKEPOINT** is a 100% client-side, deterministic Hard Fearless League of Legends draft & GRID macro desk built for **Cloud9 Kia** coaching staffs. It boots directly into real Game 4–5 Hard Fearless match-point scenarios compiled from **745 pro LoL series** (`1,737` games, `2025-01-15..2026-10-12`, patches `15.1`–`16.17`: `74%` 15.x / `26%` 16.x, `173` Data Dragon `16.24.1` champions, including `53` Cloud9 Kia series) and computes **Safe Floor vs. Punish Ceiling** draft calls, **2-Branch Phase-2 Pinch Scripts**, **Empirical Draft Edge** candidate estimates, and **counterfactual Summoner's Rift early-map projections** in **`<20ms`** at **`$0.00` API cost**.

## Try It In 3 Clicks (45-Second Walkthrough)
1. **Inspect the Game 4 Fearless Chokepoint:** The app boots straight into **Cloud9 Kia vs LYON (`3000378`) Game 4** with `30` prior-series picks locked out, real Data Dragon `16.24.1` champion portraits, and the `Empirical Draft Edge` estimate. Its historical 15.x→16.x hold-out showed no score lift over the side-only baseline.
2. **Stream a Real Pro Draft Live:** Click **Live Sync ▾ → Play** in the top bar to watch all `20` bans and picks stream step-by-step onto the board while win probabilities, Rift vectors, and Phase-2 pinch alerts recalculate well under `20 ms` (exact `p50`/`p95` in [BENCHMARK_RESULTS.md](./BENCHMARK_RESULTS.md)).
3. **Scout & Print for Stage:** Click **Enemy Scouting ▸** to inspect opponent repeated pick/ban tendencies, Game 1 → Game 5 Fearless pool shrinkage, player `GD@14` early-lane tendencies, and real historical Core Items — then click **Print Stage Card** to customize which tactical sections appear on your 1-page `@media print` paper Stage Card (built for backstage green-room iPad/laptop prep → printed paper binder for stage, since Riot rules ban electronics in the Match Area during Pick/Ban).

## Key Capabilities
- **<20ms 192-Bit Fearless Solver (`src/engine/solver.ts`):** `Uint32Array(6)` availability bitmasks enforce Hard Fearless asymmetry (picks locked across Games 1–5; bans reset per game), combined with `H=4` tactical lookahead, Zobrist transposition caching, Empirical Bayes shrinkage (`kappa=16`), strict role-eligibility filtering, `TOP_JGL` / `MID_JGL` / `BOT_SUP` duo synergy (`n >= 5`), and same-role counter-removal detection (`n >= 4`).
- **Empirical Draft Edge (`GRID hold-out tested prior`):** Logistic draft estimate from compiled 745-series GRID priors. A chronological 15.x→16.x hold-out showed no measurable Brier or log-loss lift over the side-only baseline at recorded precision; no predictive win-rate claim is made.
- **Opponent Early Macro & Comp Profile:** Displays each opponent's real GRID First Voidgrubs % vs. First Dragon % on the Summoner's Rift vector map alongside an AD/AP/Frontline Comp Profile strip grounded in Riot Data Dragon `16.24.1` champion tags.
- **Local Bridge (`npm run live-bridge`):** Optional, off by default, read-only, practice/scrim use only · never reads game memory · never unmasks ranked lobbies · Riot Developer Portal registration required before public player distribution. Zero-dependency local SSE bridge (`scripts/live-bridge.mjs` on `http://127.0.0.1:4141/events` with a strict CORS origin allowlist — the live app and `localhost:3000` only, any other web origin gets `403` — plus `Access-Control-Allow-Private-Network: true`) protocol-compatible with Riot's local **LCU Champ Select** (`lockfile` -> `/lol-champ-select/v1/session`) and **Live Client Data API** (`https://127.0.0.1:2999/liveclientdata/allgamedata`). Verified via official Riot schema fixture tests and live GRID stream replay (never auto-polled on page load; no live stage/tournament testing claimed).
- **100% Browser-Local Privacy:** Zero scrim data ever leaves the browser; supports `localStorage` Live Bo5 persistence with fail-closed recovery, Scrim-Hot / Patch-Nerf overrides, and streaming browser-local multi-game GRID JSON/JSONL upload up to `250 MB` (`src/engine/grid-upload.ts`).

## Limitations & Stage 1–3 Evidence Boundaries
- **Corpus Window & Patch Lag:** Compiled aggregates span `2025-01-15..2026-10-12` (`74%` patch 15.x weighted `0.5`, `26%` patch 16.x weighted `1.0`). Wednesday patch-day changes are not reflected until new GRID series are compiled; use local Scrim-Hot / Patch-Nerf overrides for immediate adjustments.
- **Unshared Scrims & `n=0` Pocket Picks:** Private team scrims are never shared or uploaded unless imported locally; the `18` Data Dragon `16.24.1` champions with `0` picked games in the corpus (`17` of them were never banned either) carry a neutral 50% prior.
- **Stage 1 vs. Stage 2/3:** Stage 1 in-silico verification (`0.00%` math drift, Hard Fearless invariants, `<20ms` solver latency, 15.x→16.x hold-out prior check) is proven here; Stage 2 live-scrim prep trials and Stage 3 prospective match win-rate trials remain future work.
- **Stage Electronics Policy:** Riot rules prohibit laptops, tablets, and phones in the Match Area during Pick/Ban. Use CHOKEPOINT on a backstage green-room iPad/laptop and print the 1-page Stage Card for stage.

## Clean-Room Setup & Verification
```bash
npm install
npm test
npm run typecheck
npm run lint
npm run build
npm run bench
```
Last local single run: `56/56` Vitest tests in `10` files, clean typecheck, lint, and build; aggregate `547,388` bytes (`534.6 KB`); `14:00` gold snapshots recovered for `1,719/1,737` games; `288` ban / `173` pick / `12,476` item `!` reversals handled. Solver latency from that same run is in [BENCHMARK_RESULTS.md](./BENCHMARK_RESULTS.md).

Optional Local Bridge (off by default, read-only, practice/scrim use only; run locally alongside the League of Legends client, never polled until you click Connect):
```bash
npm run live-bridge
```

## Project Documentation
- [ARCHITECTURE.md](./ARCHITECTURE.md) — Data pipeline, solver design, live bridge, and UI structure
- [SCIENTIFIC_GROUNDING.md](./SCIENTIFIC_GROUNDING.md) — Verified Q1/Q2 citations, DOIs, and Stage 1/2/3 evidence boundary
- [BENCHMARK_RESULTS.md](./BENCHMARK_RESULTS.md) — Measured 745-series role inference coverage and `<20ms` solver latency
- [AI_SHOWCASE.md](./AI_SHOWCASE.md) — JetBrains Junie CLI + Antigravity engineering field report
- [THIRD_PARTY_DISCLOSURES.md](./THIRD_PARTY_DISCLOSURES.md) — AGPL-3.0 project license, GRID license compliance, Riot IP notice, and AI/TTS disclosures

## License
**JR // CHOKEPOINT** is open-source software licensed under the **GNU Affero General Public License v3.0 (`AGPL-3.0-only`)** — see [LICENSE](./LICENSE) for the full canonical license text.

CHOKEPOINT runs 100% client-side with zero backend server—internal team use requires no source release under AGPL-3.0, and alternative licensing is available on request.
