# Engineering CHOKEPOINT with Junie CLI and Antigravity

**Tools used, in one line:** JetBrains Junie CLI (Junie Lite, then JetBrains AI Ultimate with Claude Fable 5.2 on High Eco) alongside Google Antigravity (first-pass full-stack UI build and 5-viewport Playwright/PDF QA).

## A full SSD decided the workflow

The MacBook used for this build had almost no free disk space. Installing a JetBrains IDE was not practical, so every piece of JetBrains work ran in the terminal through Junie CLI. The first two sessions ran on Junie Lite. The rest ran on JetBrains AI Ultimate with Claude Fable 5.2 on High Eco, where Fable plans and reviews and routine worker calls go to GPT-6 Luna. No JetBrains IDE was opened locally at any point.

Three things in the repository follow from that constraint:

- [`.junie/guidelines.md`](./.junie/guidelines.md) holds the durable project rules and the verified invariants from each phase, so a new session starts from written rules instead of chat history.
- `.idea/runConfigurations/*.xml` are IDE-ready launch configs scaffolded via Junie CLI for judges who open the repo in WebStorm or IntelliJ. They were never opened in an IDE on the build machine. The four configs (`Start_CHOKEPOINT`, `Compile_GRID_Aggregates`, `Run_Vitest_Invariants`, `Run_Solver_Benchmark`) call the repository's npm scripts and nothing else.
- The GRID archive is read in place from a sibling directory and decompressed in memory. It is never copied into the project. Only the compiled aggregate (`547,388` bytes) is bundled.

## Who did what

- **Google Antigravity** produced the first-pass full-stack UI build and ran the 5-viewport Playwright and print-to-PDF QA.
- **JetBrains Junie CLI** handled work that can be checked against a concrete invariant: GRID compiler and TypeScript engine changes with their Vitest tests, the read-only audit described below, the Sprint 1 engine, compiler, and math fixes, the IDE run configs, and this documentation sync.

The split was deliberate. A UI can present a number, but it cannot define that number's sample, denominator, or eligibility rule. Those were fixed in the compiler and the tests first, then wired to the coach-facing components.

## Junie CLI usage receipts

These figures are summed from the per-session `stats-aggregate.json` files that Junie CLI writes to its local sessions folder. They cover the six sessions with recorded statistics, through the end of Sprint 1. The last session's file was written before that session's final steps, and this documentation session is not counted, so every total is a lower bound.

| # | Junie session title | Tier | Tool calls | Tokens |
|---|---|---|---|---|
| 1 | Initialize CHOKEPOINT Grid Draft Invariants and Guidelines | Lite | `6` | `133,878` |
| 2 | Verify Phase 4 Invariants and Project Checks | Lite | `40` | `640,944` |
| 3 | Build Phase Five Coaching Features and JetBrains Artifacts | AI Ultimate | `209` | `8,916,097` |
| 4 | Finalize Phase 5B Compliance and Verification Freeze | AI Ultimate | `67` | `5,583,465` |
| 5 | Audit Chokepoint's UX Across Professional User Personas | AI Ultimate | `79` | `11,991,194` |
| 6 | Fix Draft Solver, Data Compiler, and Math Integrity | AI Ultimate | `471` | `49,760,527` |
| | **Total** | | **`872`** | **`77,026,105`** |

- **Prompt cache:** `70,999,453` of those tokens were cache reads. That is `93.0%` of input-side tokens and `92.2%` of all tokens.
- **Eco Mode split:** Claude Fable 5.2 made `106` calls. GPT-6 Luna made `1,408` worker calls on AI Ultimate for a recorded `$1.15`, which is about `86%` of all `1,635` model calls. The remainder is `79` GPT-6 Luna calls on the Lite tier, `35` Claude Haiku 5.5 calls, and `7` GPT-6.1 Terra calls.
- **Largest session:** Sprint 1 (session 6) recorded `4,087` lines added and `1,278` removed.

## The test-first bug rescue

The v1 build passed its own tests and still had problems a pro coach would catch in the first minute. Session 5 was a read-only audit to find them before a coach did. Junie ran the real engine code against the shipped aggregates and all `745` raw GRID files in place, and replayed drafts step by step: `254` replay states that produce recommendations. It edited nothing in the repository.

The audit reported `109` new findings (`12` P0, `46` P1, `48` P2, `3` P3) and ranked `18` of them as must-fixes. It also reported its own error rate: a second pass machine-checked `196` cited line ranges, `186` matched automatically, the other `10` were read by hand, and that pass corrected five slips in the first draft, including the severity totals. It did not run a browser, so touch and Safari findings were marked as inferred.

Each catch below now has a named test guarding it. The fixes landed in Sprint 1 and Sprint 2A/2B. All test files are in `src/engine/__tests__/`, and names are quoted exactly so each can be run alone with `npx vitest run -t "<name>"`.

1. **The tool assumed Blue always acts first, and its own flagship series is Red-first.** All four games of boot series `3000378` (LYON vs Cloud9 Kia) run Red-ban-first and Red-pick-first. The boot screen told the coach to lock a pick when the real next action belonged to LYON. Each game now stores `firstPickSide`, and the 20-step schedule is derived from it. The Red-first order is verified in the data; the audit flagged that its statement of the 2026 rule itself came from memory.
   - `sprint1-invariants.test.ts` › "computes the 2026 red-first turn order and gives bans only on ban turns"
   - `sprint1-invariants.test.ts` › "keeps requested damage, support style, flex, and recency labels accurate" (asserts all four `3000378` games are `red` first pick)
   - `sprint2b-ergonomics.test.ts` › "advances along the official 20-step snake schedule for BOTH Blue-first and Red-first series"
2. **`clock === 840` dropped roughly 85% of the 14:00 gold snapshots.** That figure is the Sprint 1 estimate: a strict equality match kept only ticks at exactly 840 seconds, which left some team gold splits on samples of `n = 1` to `3`. The compiler now takes the nearest reconciled tick in `[810, 870]s` and recovers `1,719/1,737` games.
   - `grid-behavioral-stats.test.ts` › "accepts reconciled snapshots only within the 14-minute recovery window"
   - `math-reconciliation.test.ts` › "reconciles every team gold-deficit and G1–2/G3–5 repeat-pick sample"
3. **The headline `+5.5%` was a clamp, not a measurement.** The top call sat exactly on the `+5.5%` cap in `233` of `254` replay states, and all three options showed the same win % in `188`. The live win bar mostly tracked pick count: Blue averaged `54.2%` when it had more champions locked and `49.0%` when Red did. The clamp is gone, and an empty or neutral slot now contributes exactly zero.
   - `sprint1-invariants.test.ts` › "keeps neutral empty slots at an exact zero baseline and ranks candidates independently of focus" (replays every showcase draft step, requires zero three-way ties, and fails if the `±5.5` clamp returns to `solver.ts`)
   - `solver.test.ts` › "keeps the GRID prior finite and bounds single-pick deltas across Blue/Red/G1/G4/G5"
4. **`Preview Bans` wrote our previewed bans into the enemy's ban slots.** On screen the wrong team appeared to be making those bans. Previews now go only into our own empty Phase-2 slots, and the solver gives no ban advice once bans are spent.
   - `sprint1-invariants.test.ts` › "previews pinch bans only into our phase-two slots and suppresses spent-ban advice"
   - `solver.test.ts` › "previews Branch B bans without mutating the board and exits with intervening edits intact"
5. **Gwen was AD and Lulu was an engage support.** Gwen counted as AD in the Comp Profile. Lulu, Nami, Karma, Milio, and Seraphine were tagged "Engage Pick" while Alistar was "Peel Utility". A coach stops trusting the screen at that point.
   - `sprint1-invariants.test.ts` › "keeps requested damage, support style, flex, and recency labels accurate" (15 AP champions, 9 enchanters, 7 engage supports)
6. **Real GRID files could not be uploaded.** `580` of the `745` series files exceed the old 8 MB cap, and imports that did pass lost their real team names. Upload now streams multi-game `.jsonl` chunk by chunk up to `250 MB` and keeps real teams, sides, and outcomes.
   - `sprint2a-reliability.test.ts` › "streams > 8 MB multi-game GRID JSONL chunk-by-chunk, separates 2+ games with 40 draft actions, and preserves real teams/sides/outcomes"
   - `sprint2a-reliability.test.ts` › "fails closed on malformed stream lines, unknown champions, Fearless reuse, and > 250 MB ceiling"
7. **A damaged Scrim-Hot entry made the win bar show `NaN%`.** The same audit pass found that a "+2.5%" override moved the model by 0.6 points, that lowercase entries did nothing, and that the role on the button was ignored. Overrides are now role-scoped and case-insensitive, and non-finite values are rejected on load.
   - `sprint1-invariants.test.ts` › "canonicalizes role-scoped HOT/NERF overrides and rejects corrupted browser storage"
8. **Print Module 6 suggested burned champions for open slots.** A stage card that tells a player to pick a champion locked out by Fearless is worse than a blank one.
   - `sprint2a-reliability.test.ts` › "strictly excludes burned, banned, and already-picked champions from Print Module 6 open-slot reminders"
9. **The Local Bridge answered any origin (`Access-Control-Allow-Origin: *`).** Any website open in the same browser could read a live scrim draft. The bridge now uses a strict origin allowlist and returns `403` to everything else.
   - `sprint1-invariants.test.ts` › "enforces CORS origins and swaps bridge team labels with the local side"

Two more findings changed what the app claims:

- **17 champions could not be entered at all** (Shaco, Teemo, Kayle, and others), so a scrim pocket pick never got burned. The catalog now carries all `173` Data Dragon `16.24.1` champions.
  - `sprint1-invariants.test.ts` › "keeps all 173 champions within the 192-bit Fearless mask"
- **"Calibrated" appeared in five places with nothing behind it.** We ran the missing check: train on `1,285` patch 15.x games, hold out `452` patch 16.x games. The draft prior scored Brier `0.248` and log-loss `0.690`, identical to the side-only baseline. The estimate is now labelled `Empirical Draft Edge`, and the docs state that no predictive lift is shown.
  - `sprint1-invariants.test.ts` › "keeps requested damage, support style, flex, and recency labels accurate" (pins both scores and a zero improvement)

Two of the nine catches, `Preview Bans` and Print Module 6, were first raised by an earlier audit pass. The Junie audit re-checked them and added detail, and they are not part of the `109`.

### Earlier invariants that are still guarded

- GRID `!` reversals undo the most recent matching event: `grid-invariants.test.ts` › "applies LIFO ! reversals for bans and picks cleanly"
- Empty `players[].roles` are replaced by inferred roles that reconcile: `math-reconciliation.test.ts` › "reconciles champion win counts and role counts with zero arithmetic drift"
- Gold uses `team.money`, never `netWorth`: `grid-behavioral-stats.test.ts` › "uses strict >1,500g splits and keeps win counts bounded by exact samples"
- Anivia stays out of top-lane ban targets: `solver.test.ts` › "excludes off-role Mid/Sup champions like Anivia from TOP Branch B ban targets on Game 4 3000378"
- Losing duos are not shown as synergy: `solver.test.ts` › "never surfaces losing duos (WR < 50%) as positive synergy callouts and keeps How to Win coherent"
- Phase-2 ban-risk labels stay inside their eligible sample: `solver.test.ts` › "enforces Pro LoL Phase 1 P2 ban risk vs Phase 2 strict ban-risk suppression & conditional Enemy steal risk"
- Completed drafts return no candidates: `solver.test.ts` › "carries 40 Hard Fearless burned picks cleanly from Game 1 to Game 5 in New Live Match and handles completed 10-pick boards safely"
- Next-game pools burn picks and reset bans: `solver.test.ts` › "projects current picks and prior burns into the next game while bans reset"

At freeze the suite is `56/56` Vitest tests in `10` files (`npm test`). These are Stage 1 in-silico checks against GRID aggregates and deterministic solver behavior. They are not evidence from live scrims or prospective competitive win-rate trials.

## Two observations for the Junie CLI team

1. **Say why a long run stopped and what resuming does to the step budget.** Sprint 1 ran for about two hours as one prompt. Junie's task record for that session shows the run stopping three times with status `FAILED`, at about 69, 85, and 106 minutes, and being resumed each time before it completed. The record stores only the status. It does not say whether a stop was a step limit, a credit limit, or a transient error, and it does not say whether the step budget started over on resume. With a few credits left, that is the number we most needed. One line at the stop, giving the reason, steps used, and steps granted on resume, would let a user decide between resuming and splitting the task.
2. **Show the Eco Mode split while it happens.** The delegation numbers in this document are the best argument for Eco Mode we have: `1,408` worker calls for `$1.15`. We only found them afterwards by summing JSON files in the sessions folder. During a run we did not see which model handled the current step or what each tier had cost so far. A per-step model tag and a running per-tier total in the status line would make the Eco level something a user can tune during a session.

## Disclosures

- **Engineering tools:** JetBrains Junie CLI (Junie Lite, then JetBrains AI Ultimate with Claude Fable 5.2 on High Eco, which hands routine worker calls to GPT-6 Luna) alongside Google Antigravity (first-pass full-stack UI build and 5-viewport Playwright/PDF QA).
- **JetBrains IDE:** none opened locally. `.idea/runConfigurations/` contains IDE-ready launch configs scaffolded via Junie CLI for judges opening the repo in WebStorm or IntelliJ.
- **Demo narration:** synthetic speech generated with Google Gemini TTS (`gemini-3.1-flash-tts-preview`, prebuilt voice: `Rasalgethi`); it is not a human voice.
- **Numbers:** test count and aggregate size come from the final local verification run. Solver latency is well under `20 ms`; the exact `p50`/`p95` from that same run are in [BENCHMARK_RESULTS.md](./BENCHMARK_RESULTS.md). Usage figures come from Junie CLI's local session statistics, and audit figures from the audit session's own report.
