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