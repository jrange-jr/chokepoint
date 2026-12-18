# THIRD_PARTY_DISCLOSURES.md

## 1. Project Open-Source License (`AGPL-3.0-only`)
- **JR // CHOKEPOINT** original source code, deterministic Hard Fearless solver, compiler scripts, and custom geometric vector assets are licensed under the **GNU Affero General Public License v3.0 (`AGPL-3.0-only`)** — see root [LICENSE](./LICENSE).

## 2. GRID Esports Match Data
- **Source:** Official Cloud9 x JetBrains Hackathon GRID LoL dataset (`745` professional series, `2025-01-15` to `2026-10-12`, patches `15.1`–`16.17`).
- **License & Redistribution Compliance:** Raw GRID `.jsonl.zst` and `.jsonl` event streams are **NOT** included, redistributed, or committed to this repository. Only compiled, non-reversible aggregate statistics (`src/data/grid-aggregates.json`, `547,388` bytes, strictly `< 1.0 MB`) are bundled for deterministic client-side draft evaluation.
- **Attribution:** Every win rate, sample count (`n`), objective clock, and scouting tendency shown in the app is an aggregate derived from GRID esports data supplied for this hackathon.

## 3. Riot Games IP Notice & Data Dragon Assets
- League of Legends champion names, roles, and map terminology are used purely for analytical/scouting reference.
- **Official Riot Data Dragon CDN (`16.24.1`):** When online, champion portraits and Core Item icons load directly from Riot Games' public Data Dragon CDN (`https://ddragon.leagueoflegends.com/cdn/16.24.1/img/...`) under Riot's General Developer Policy. When offline, or if an image fails to load, champion portraits fall back to geometric monograms and item icons fall back to text labels. Zero Riot image binaries are bundled in this repository.
- **Original Vector Map & Sigils:** All role sigils, Summoner's Rift vector diagrams, and broadcast cards are original geometric SVGs built for this project.
- **Team Names & Monogram Mark:** Esports team names (including `Cloud9 Kia`, `LYON`, `Team Liquid Alienware`, and `FlyQuest`) appear strictly as factual tournament dataset records from the official Cloud9 x JetBrains Hackathon GRID dataset. CHOKEPOINT uses an original `CP` monogram mark and bundles zero third-party team logos.
- **Local Bridge (`npm run live-bridge`):** Optional, off by default, read-only, practice/scrim use only · never reads game memory · never unmasks ranked lobbies · Riot Developer Portal registration required before public player distribution. The web app never contacts the League of Legends client on its own; only after the user starts the bridge script and clicks Connect does the bridge issue local `GET` requests to Riot's Champ Select endpoint (`/lol-champ-select/v1/session`) and Live Client Data API (`127.0.0.1:2999`). It changes nothing in the client, injects nothing, and does not interact with Riot Vanguard.
- **Riot Games Legal Jibber Jabber:** JR // CHOKEPOINT isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.

## 4. Upstream Runtime & Build Dependencies
- `next`, `react`, `react-dom` (upstream permissive open-source packages via npm)
- `tailwindcss`, `@tailwindcss/postcss`, `postcss` (upstream permissive open-source packages via npm)
- `typescript` (Apache-2.0 License)
- `vitest` (upstream dev/test runner via npm)
- `eslint`, `eslint-config-next`, `@types/node`, `@types/react`, `@types/react-dom` (upstream dev tooling via npm)
- `esbuild` (installed transitively with `vitest`; used only by `scripts/bench.mjs`)

## 5. AI Tooling Disclosure
- AI coding assistance was used throughout (architecture, compiler, solver, UI, and automated tests): **JetBrains Junie CLI** (upgraded from Lite to AI Ultimate; Claude Fable 5.2, High Eco, which hands routine worker calls to GPT-6 Luna) alongside **Google Antigravity** (first full-stack build pass and multi-viewport browser QA). See `AI_SHOWCASE.md`.
- Demo walkthrough video narration is synthetic speech generated with Google Gemini TTS (`gemini-3.1-flash-tts-preview`, prebuilt voice: `Rasalgethi`); it is not a human voice. Also disclosed in `AI_SHOWCASE.md`.
