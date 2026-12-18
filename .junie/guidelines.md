# Engineering Guidelines

- Treat `../stl-hackathon-2026-grid-starter/lol/` as read-only source data. Never commit raw GRID `.jsonl.zst` or `.jsonl` files. Compile only strict aggregate JSON files smaller than 1.0 MB into `src/data/`.
- Handle GRID reversal events explicitly: `team-!banned-character`, `team-!picked-character`, and `player-!purchased-item` undo their corresponding prior events; do not treat them as ordinary additions.
- Never trust empty `players[].roles`. Infer `TOP`, `JGL`, `MID`, `BOT`, and `SUP` deterministically using starting items, pre-5-minute `(x, y)` coordinates, and roster consensus.
- Enforce Hard Fearless asymmetry: a champion picked in any game is locked for the rest of Games 1–5; bans reset each game and may be reused.
- License: the project is canonical GNU `AGPL-3.0-only` (root `LICENSE`, `package.json`). Never alter the license text or describe the project under any other license.
- Riot assets: champion portraits and item icons are official Riot Data Dragon `16.24.1` images loaded via CDN under Riot's General Developer Policy, with offline fallbacks (geometric monograms for champions, text labels for items). Bundle zero Riot image binaries; role sigils, the Rift map, and the `CP` mark stay original vector art. Keep the verbatim Riot Games Legal Jibber Jabber disclaimer in the app footer and `THIRD_PARTY_DISCLOSURES.md`.
- Local Bridge (`npm run live-bridge`): optional, off by default, read-only, practice/scrim use only. It issues only local `GET` requests to Riot's Champ Select and Live Client Data endpoints, never reads game memory, never unmasks ranked lobbies, and never starts or polls until the user clicks Connect. Riot Developer Portal registration is required before public player distribution.
- Display brand is `JR // CHOKEPOINT`. `Cloud9 Kia` is factual GRID team data and internal identifiers such as `c9Side` are code names; leave both unchanged.
- Keep dependencies minimal (`next`, `react`, `react-dom` at runtime); add none unless explicitly needed and approved.

## Verified Phase 4 Invariants

- GRID Phase-2 counters obey `0 <= bannedInPhase2 <= openAtPhase2`; the compiler counts a Phase-2 ban only when the champion was open at that phase, and math reconciliation tests enforce the bounds.
- Phase 2 never shows a "ban risk" label; it may show enemy-steal risk only when that role remains open to the opponent.
- Losing duos (`wins / games < 50%`) are excluded from positive-synergy callouts; their source aggregates remain available.
- Off-role notices require less than 5% historical GRID share in the assigned role.
- Completed 10-pick boards return zero solver candidates.

## Verified Phase 5 Invariants

- 14:00 team-gold splits use the nearest valid GRID snapshot in the inclusive `810–870s` window; each candidate must have two complete five-player teams, finite nonnegative `team.money`, and exact reconciliation with the five `players[].money` values. Never substitute `netWorth`.
- Gold-deficit buckets use strict `> 1,500g` thresholds; the finalized team result supplies wins, each split keeps exact `n`, and every rate is null when `n === 0` or reconciles to `wins / n` otherwise.
- Repeat-pick concentration is descriptive: a repeat means the same team player used that champion in an earlier chronologically ordered GRID game. Report G1–2 and G3–5 pick denominators and repeat counts; never label this causal behavior or use “tilt.”
- Game `k+1` pool previews burn prior series picks plus both teams’ current picks; current bans reset. Counts cover only up to the 10 most-played champions retained per player; `p1BlindGames > 0` marks historical first-pick use, not a safety guarantee. Label missing player history unknown and show no projection after Game 5.
- Branch B previews are derived overlays on the active team's own empty Phase-2 ban slots only. Never write preview targets to the enemy side or saved board state; exit must reveal the latest real board, including edits made while previewing.

## Verified v2 Invariants (Sprint 1 & 2)

- Champion catalog: `src/data/grid-aggregates.json` carries all `173` Data Dragon `16.24.1` champions with `idx` equal to array position and below `192`, so every champion fits the Fearless mask. Champions with `0` picked games stay selectable and carry a neutral prior.
- First pick is decoupled from map side. Every board and showcase game stores `firstPickSide` (`blue` or `red`); `getDraftSchedule` and `getNextDraftTurn` derive the 20-step order from it. Never assume Blue acts first: all four games of flagship series `3000378` are Red-first.
- `Preview Bans` writes preview targets only into the acting team's own empty Phase-2 ban slots, never the enemy's ban row, and the solver gives no ban advice once that team's bans are spent.
- B1–B3 flex picks may stay unassigned (`role: null`). `resolveFlexTeamSlots` resolves them with a bipartite role match inside the `<20ms` budget.
- GRID upload streams multi-game `.jsonl` chunk by chunk up to a `250 MB` ceiling (`MAX_STREAM_UPLOAD_BYTES`), keeps real team names, sides, and outcomes, and fails closed on malformed lines, unknown champions, Fearless reuse, and oversize files.
- A Live Bo5 persists in `localStorage` across refresh and game switching. Corrupted saved state is discarded on load (fail closed); it must never crash the board or surface `NaN`. Scrim-Hot overrides are role-scoped, case-insensitive, and reject non-finite deltas.
- Print Module 6 open-slot reminders exclude burned, banned, and already-picked champions.
- Local Bridge CORS is a strict origin allowlist in `scripts/live-bridge-cors.mjs` (the two Vercel app origins plus `localhost:3000` / `127.0.0.1:3000`). Any other web origin gets `403`; never return `Access-Control-Allow-Origin: *`.
- The draft estimate is labelled `Empirical Draft Edge`. Its chronological receipt trains on `1,285` patch 15.x games and holds out `452` patch 16.x games: Brier `0.248` and log-loss `0.690` for both the draft prior and the side-only baseline, so improvement is `0.000`. Never describe it as calibrated or as predictive lift.
- 14:00 gold snapshots come from reconciled ticks in `[810, 870]s` (`1,719/1,737` games). Candidate win deltas are not clamped at `±5.5`; an empty or neutral slot contributes exactly zero, and candidate ranking does not depend on which slot has focus.
