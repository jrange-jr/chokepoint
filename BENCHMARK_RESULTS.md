# BENCHMARK_RESULTS.md — CHOKEPOINT Measured GRID & Solver Benchmarks

## 1. 745-Series GRID Data Compilation & Role Inference Coverage
- **Series Compiled:** `745` (53 `Cloud9 Kia` series, 2025-01-15..2026-10-12, patches `15.1–16.17`)
- **Completed Games:** `1737`
- **Compiled Aggregate Size:** `547,388` bytes (`534.6 KB`, strictly `< 1.0 MB`, zero raw event streams)
- **Champion Catalog:** `173` Data Dragon `16.24.1` champions; all IDs fit in the `192`-bit Fearless mask
- **Corpus / Recency:** `2025-01-15..2026-10-12`, patches `15.1–16.17`; patch `15.x` weight `0.5`, patch `16.x` weight `1.0`
- **Patch Split:** `1,285` patch `15.x` games (`74%`), `452` patch `16.x` games (`26%`)
- **14:00 Gold Snapshots:** `1,719/1,737` games recovered from reconciled ticks in `[810, 870]s`
- **Duo / Matchup Rows:** `576` / `1,004`; rows truncated `0` / `0`
- **3-Signal Role Inference (`TOP/JGL/MID/BOT/SUP`):**
  - Total Player-Games Inferred: `17387`
  - Signal A (Starter Items + Early Jungle Camps): `38%`
  - Signal B (Pre-5:00 Map Coordinates): `99.9%`
  - Pass-2 Bijective Consensus Agreement: `99.9%`
- **LIFO `!` Reversals Handled:** `288` ban reversals, `173` pick reversals, `12476` item reversals

## 2. Dynamic Patch Objectives (15.x vs. 16.x — Zero Hardcoded Timers)
| Objective | Patch 15.x (1285 games) | Patch 16.x (452 games) |
|---|---|---|
| Voidgrubs Median Clock | `491s` (4.2/g) | `534s` (2.9/g) |
| First Dragon Median Clock | `427s` | `420s` |
| Atakhan Count / Median | `1268` (`1325s`) | `0` (Removed in 16.x) |
| Turret Plates (Team-Dedup Outer T1 / All-Tier) | `3.5/g` (`658s`) | `10.3/g` Outer T1 · `22.8/g` All-Tier (`935s`) |
| First Tower Median | `938s` | `956s` |

## 3. Chronological GRID Hold-Out (15.x Train → 16.x Hold-Out)
- **Train / Hold-Out Games:** `1,285` / `452`
- **Fitted Champion Scale:** `0.048` (15.x chronological champion prior)
- **Draft Prior:** Brier `0.248`, log-loss `0.690`
- **Side-Only Baseline:** Brier `0.248`, log-loss `0.690`
- **Measured Improvement:** Brier `0.000`, log-loss `0.000` at stored `0.001` precision; no predictive lift is claimed
- This is a Stage 1 historical hold-out receipt, not live-scrim or prospective competitive validation.

## 4. Client-Side Bitmask Dual-Solver Latency (`npm run bench`, n=150 runs)
- **p50 Latency:** `0.229 ms`
- **p95 Latency:** `1.637 ms` (target `< 20 ms`)
- **Max Latency:** `3.229 ms`
- **Mean Nodes Visited / TT Hits:** `46` nodes / `4` TT hits
- **Cloud Compute Cost:** `$0.00 / series` (100% deterministic TypeScript)
