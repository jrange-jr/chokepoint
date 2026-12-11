# Engineering CHOKEPOINT with Junie and Antigravity

**Tools used, in one line:** JetBrains Junie CLI (upgraded from Lite to AI Ultimate; Claude Fable 5.2, High Eco) alongside Google Antigravity (first full-stack build pass and multi-viewport browser QA).

## A storage constraint shaped the workflow

The MacBook used for this build had very little free disk space. Installing a full JetBrains IDE was not practical, so all JetBrains work ran in the terminal through Junie CLI: first on the Lite tier, later upgraded to AI Ultimate. No JetBrains IDE was opened locally at any point.

Two things live in the repository because of that constraint:

- [`.junie/guidelines.md`](./.junie/guidelines.md) holds the durable project rules, so a later task does not have to reconstruct the same boundaries from chat history.
- `.idea/runConfigurations/` holds IDE-ready launch configs scaffolded via Junie CLI for judges opening the repo in WebStorm/IntelliJ (not opened in an IDE locally due to MacBook storage constraints). The four configs (`Start_CHOKEPOINT`, `Compile_GRID_Aggregates`, `Run_Vitest_Invariants`, `Run_Solver_Benchmark`) call the repository's npm scripts and nothing else.

The same constraint applied to data. The GRID archive is read in place from a sibling directory and decompressed in memory; it is never copied into the project. Only the compiled aggregate (`460,158` bytes) is bundled.

## Test-first GRID invariants

Prompts began with observable constraints: read the GRID archive without copying it, state the expected invariant, add a test that can fail on the counterexample, and only then change compiler or solver behavior.

Junie was used for compiler, TypeScript engine, and test changes where a result could be checked against a concrete invariant. Antigravity produced the first full-stack build pass and was then used for browser checks across viewports. The division was intentional: the UI can present a result, but it cannot define its sample, denominator, or eligibility rule. We compiled aggregate JSON locally, reconciled counts in Vitest, then connected the verified fields to coach-facing components.

At freeze the suite is `41` Vitest tests in `7` files (`npm test`).

## Bugs the invariants exposed, and the exact test for each

Each entry names the Vitest test that fails if the bug returns. Test names are quoted exactly, so each can be run alone with `npx vitest run -t "<name>"`. All files are in `src/engine/__tests__/`.

1. **GRID reversal events were not ordinary additions.** Ban, pick, and item `!` events must undo the most recent matching event.
   - `grid-invariants.test.ts` › "applies LIFO ! reversals for bans and picks cleanly"
   - `math-reconciliation.test.ts` › "bundles a license-compliant aggregate JSON strictly under 1.5 MB" (asserts nonzero ban, pick, and item reversal receipts)
2. **Some `players[].roles` arrays are empty.** Treating them as complete would discard role history, so the compiler infers the five draft roles from starting items, early positions, and roster consensus.
   - `math-reconciliation.test.ts` › "reconciles champion win counts and role counts with zero arithmetic drift" (each champion's role counts sum to its games; showcase teams carry all five roles)
3. **Patch 16.x turret plates could be counted once per participant.** The compiler separates participant events from team events and reports Outer T1 and all-tier plates separately.
   - `math-reconciliation.test.ts` › "reconciles champion win counts and role counts with zero arithmetic drift" (asserts the 16.x Outer T1 average stays below `20` plates per game)
4. **Anivia could leak into top-lane recommendations.** Occasional off-role or lane-swap appearances are not enough to call a champion a top-lane pick.
   - `solver.test.ts` › "excludes off-role Mid/Sup champions like Anivia from TOP Branch B ban targets on Game 4 3000378"
5. **A losing duo could still look like positive synergy.** Duos below `50%` win rate are not surfaced as positive callouts; their source counts stay available.
   - `solver.test.ts` › "never surfaces losing duos (WR < 50%) as positive synergy callouts and keeps How to Win coherent"
6. **Phase-2 ban-risk labels could exceed their eligible sample.** The compiler enforces `0 <= bannedInPhase2 <= openAtPhase2`, and Phase 2 shows only eligible enemy-steal risk.
   - `solver.test.ts` › "enforces Pro LoL Phase 1 P2 ban risk vs Phase 2 strict ban-risk suppression & conditional Enemy steal risk"
   - `math-reconciliation.test.ts` › "reconciles champion win counts and role counts with zero arithmetic drift" (asserts the counter bounds)
7. **Completed drafts could keep producing candidates.** A completed 10-pick board now returns no further solver candidates.
   - `solver.test.ts` › "carries 40 Hard Fearless burned picks cleanly from Game 1 to Game 5 in New Live Match and handles completed 10-pick boards safely"
   - `solver.test.ts` › "stress-tests all 3 showcase series + Custom/GRID Live Matches across empty, mid-draft, and completed 10-pick boards"
8. **The first gold pass used the wrong GRID field.** An exact 840-second record showed that `team.money` reconciles with the five `players[].money` values, while `netWorth` also includes loadout value.
   - `grid-behavioral-stats.test.ts` › "only accepts exact 14:00 snapshots with reconciled team and five-player gold"
   - `grid-behavioral-stats.test.ts` › "uses strict >1,500g splits and keeps win counts bounded by exact samples"
   - `math-reconciliation.test.ts` › "reconciles every team gold-deficit and G1–2/G3–5 repeat-pick sample"
9. **Game k+1 availability could burn the wrong things.** The projection burns prior series picks and current picks, resets current bans, and returns nothing after Game 5.
   - `solver.test.ts` › "projects current picks and prior burns into the next game while bans reset"
10. **A hypothetical Branch B ban could overwrite a coach's edit.** The preview overlays recommendations on empty opposing Phase-2 slots without changing the saved board.
    - `solver.test.ts` › "previews Branch B bans without mutating the board and exits with intervening edits intact"

These are engineering validations against GRID aggregates and deterministic solver behavior. They are Stage 1 in-silico checks, not evidence from live scrims or prospective competitive win-rate trials.

## Two constructive suggestions for JetBrains

1. A read-only, bounded preview for compressed JSONL archives in Junie CLI would make it easier to inspect event shape changes without writing a one-off decompression command or materializing raw data in a project.
2. A small first-class workflow for running named repository invariants and attaching their actual command output to a session report would make the handoff from an edit to reproducible verification clearer.

## Disclosures

- **Engineering tools:** JetBrains Junie CLI (upgraded from Lite to AI Ultimate; Claude Fable 5.2, High Eco) alongside Google Antigravity (first full-stack build pass and multi-viewport browser QA).
- **JetBrains IDE:** none opened locally. `.idea/runConfigurations/` contains IDE-ready launch configs scaffolded via Junie CLI for judges opening the repo in WebStorm/IntelliJ (not opened in an IDE locally due to MacBook storage constraints).
- **Demo narration:** synthetic speech generated with the open-weight `Kokoro-82M` text-to-speech model; it is not a human voice.
- **Numbers:** test count and aggregate size above come from the final local verification run. Solver latency is well under `20 ms`; the exact `p50`/`p95` from that same run are in [BENCHMARK_RESULTS.md](./BENCHMARK_RESULTS.md).
