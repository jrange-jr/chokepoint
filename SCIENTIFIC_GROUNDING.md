# SCIENTIFIC_GROUNDING.md — Verified Q1/Q2 Academic Grounding & Evidence Boundary

## 1. Verified Peer-Reviewed Literature Mapping
Every core mechanism in **CHOKEPOINT** maps directly to verified Q1/Q2 peer-reviewed research:

| # | Verified Citation & DOI | Quartile | CHOKEPOINT Code Module & Mechanism |
|---|---|---|---|
| 1 | De Moor, W., Terrien, M., Durand, C., & Besombes, N. (2022/2023). *European Sport Management Quarterly*, 23(6), 1906–1927. `DOI: 10.1080/16184742.2022.2080853` | Q1 | Ecosystem governance & stakeholder separation in `src/engine/grid-upload.ts` and `src/components/StageBinderPrint.tsx` (Riot/GRID compliance; optional read-only Local Bridge, off by default). |
| 2 | Lefebvre, F., Scelles, N., Couto, P. A., Bérard, A., & Li, S. H. (2026). *Venture Capital*, 1–31. `DOI: 10.1080/13691066.2026.2630741` | Q1/Q2 | `$0.00/series` deterministic client-side unit economics (`src/engine/solver.ts`) avoiding unsustainable cloud LLM burn. |
| 3 | Wang, B., & Li, Z. (2025). *Sport in Society*. `DOI: 10.1080/17430437.2025.2594020` | Q1/Q2 | Professional esports coaching workflow alignment (`src/components/ChokepointCallCard.tsx` 2-branch stage script). |
| 4 | Hutchinson, R., et al. (2024/2025). *International Journal of Sport Policy and Politics*, 17(2), 309–325. `DOI: 10.1080/19406940.2024.2442928` | Q1 | Regulatory & data-licensing boundaries (`scripts/compile-grid-aggregates.mjs` strict aggregate-only output, zero raw GRID redistribution). |
| 5 | De Bois, M., & Parmentier, F. (2025). PandaSkill — *IEEE Transactions on Games*, 17(4), 989–1002. `DOI: 10.1109/TG.2025.3581070` | Q1/Q2 | Role-conditioned player-champion skill & comfort pool weighting (`src/engine/solver.ts` + `src/engine/scrim-overrides.ts`). |
| 6 | Discriminative Neural Network for Hero Selection in Professional MOBA Games (2020) & Chen et al. (2021). *IEEE Transactions on Games*. `DOIs: 10.1109/TG.2020.2972463` & `10.1109/TG.2021.3095264` | Q1/Q2 | Sequential draft synergy/counter modeling & 5-axis structural archetype rollout (`src/engine/solver.ts`, `src/engine/bitmask.ts`). |
| 7 | Yalçıner, S., & Özdayı, N. (2026). *PLOS ONE*, 21(10): e0360942. `DOI: 10.1371/journal.pone.0360942` | Q1 | Early-game gold/level differential & objective tempo as primary predictors of match outcome (`GD@10`, `GD@14`, `LvlD@14` in `scripts/compile-grid-aggregates.mjs`). |
| 8 | Lu, M., Lee, H., & Yoon, I. (2026). *PLOS ONE*, 21(7): e0352875. `DOI: 10.1371/journal.pone.0352875` | Q1 | Spatial map-sector control & early vision/kill density (`RiftStagePanel.tsx` early kill & Control Ward sectors). |
| 9 | Poulus, D., Jackman, P. C., Fransen, J., Polman, R. C. J., & Bennett, K. J. M. (2025). *Journal of Sports Sciences*, 43(20), 2380–2403. `DOI: 10.1080/02640414.2025.2533538` | Q1 | High-pressure stage decision support & cognitive load reduction (`TopHeaderBar.tsx` + `StageBinderPrint.tsx` for LAN stages). |
| 10 | Davis, F. D. (1989). *MIS Quarterly*, 13(3), 319–340. `DOI: 10.2307/249008` | Q1 | Technology Acceptance Model (TAM): zero-friction boot directly into live Game 4 workflow with pro-native terminology. |
| 11 | Buçinca, Z., Malaya, M. B., & Gajos, K. Z. (2021). *Proc. ACM HCI (CSCW)*, 5(CSCW1), 1–21. `DOI: 10.1145/3449287` | Q1 | Mitigating automation bias via explicit counterfactual explanations (`RiftStagePanel.tsx` + Safe Floor vs. Punish Ceiling + exact `hits/N` receipts). |
| 12 | Al-Anezi, F. (2026). *Journal of Healthcare Leadership*. `DOI: 10.2147/JHL.S590498` | Q1/Q2 | Human-in-the-loop override & fail-closed clinical/tactical decision safety (`src/engine/grid-upload.ts` + local Scrim-Hot overrides). |

---

## 2. Explicit Evidence Boundary & Limitations (Honest Scope)
- **Stage 1 — In-Silico Mechanistic & Mathematical Validation (PROVEN HERE):**
  - Verified across 745 historical pro LoL series (`src/data/grid-aggregates.json`), automated Math Reconciliation tests (`0.00%` drift), Hard Fearless invariant tests, fail-closed malformed-input tests, and `<20ms` client-side solver latency benchmarks.
  - Chronological prior check: train on `1,285` 15.x games and hold out `452` later 16.x games. Brier is `0.248` and log-loss `0.690` for both the draft prior and side-only baseline at recorded precision; no predictive lift is demonstrated (`BENCHMARK_RESULTS.md`).
- **Stage 2 — Live Scrim Validation (NOT YET PROVEN):**
  - Closed-door Cloud9 Kia scrim blocks comparing CHOKEPOINT's Phase-2 pinch calls against manual analyst prep time and player comfort adherence have not yet been conducted.
- **Stage 3 — Prospective Competitive Win-Rate Trials (NOT YET PROVEN):**
  - No causal claim is made that using CHOKEPOINT increases official LCS/international stage win rate; historical GRID aggregates are observational and subject to patch meta shifts.
