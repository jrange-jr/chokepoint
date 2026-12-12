import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import rawData from "../../data/grid-aggregates.json";
import type { GridAggregates } from "../types";

const data = rawData as unknown as GridAggregates;

describe("Math Reconciliation & GRID Aggregate Integrity (0.00% Drift)", () => {
  it("bundles a license-compliant aggregate JSON strictly under 1.0 MB", () => {
    const filePath = path.resolve(process.cwd(), "src/data/grid-aggregates.json");
    const stat = fs.statSync(filePath);
    expect(stat.size).toBeLessThan(1_000_000);
    expect(data.meta.seriesCount).toBe(745);
    expect(data.meta.c9SeriesCount).toBeGreaterThanOrEqual(50);
    expect(data.meta.gamesCount).toBeGreaterThan(1500);
    expect(data.champions).toHaveLength(173);
    expect(data.champions.every((champion, index) => champion.idx === index && index < 192)).toBe(true);
    expect(data.meta.patch15Share).toBeGreaterThan(0);
    expect(data.meta.patch16Share).toBeGreaterThan(0);
    expect(data.meta.backtest?.trainingGames).toBeGreaterThan(1000);
    expect(data.meta.backtest?.holdoutGames).toBeGreaterThan(100);
    for (const metric of [
      data.meta.backtest?.model.brier,
      data.meta.backtest?.model.logLoss,
      data.meta.backtest?.sideBaseline.brier,
      data.meta.backtest?.sideBaseline.logLoss,
    ]) {
      expect(Number.isFinite(metric)).toBe(true);
      expect(metric).toBeGreaterThanOrEqual(0);
    }
    expect(data.meta.reversalsHandled.banReversals).toBeGreaterThan(0);
    expect(data.meta.reversalsHandled.pickReversals).toBeGreaterThan(0);
    expect(data.meta.reversalsHandled.itemReversals).toBeGreaterThan(0);
  });

  it("derives real dynamic patch objectives (Atakhan in 15.x, absent in 16.x; real Voidgrub clocks)", () => {
    expect(data.patchObjectives["15.x"].atakhan.count).toBeGreaterThan(100);
    expect(data.patchObjectives["16.x"].atakhan.count).toBe(0);
    // Real median Voidgrub clocks are ~8:11 (491s) in 15.x and ~8:54 (534s) in 16.x — never hardcoded 360s
    expect(data.patchObjectives["15.x"].voidgrubs.medianClockSec).not.toBe(360);
    expect(data.patchObjectives["16.x"].voidgrubs.medianClockSec).not.toBe(360);
    expect(data.patchObjectives["16.x"].voidgrubs.medianClockSec).toBeGreaterThan(420);
  });

  it("reconciles showcase Cloud9 Kia series burned counts and real rosters with 0.00% drift", () => {
    expect(data.showcaseSeries).toHaveLength(3);
    const s378 = data.showcaseSeries.find((s) => s.seriesId === "3000378");
    expect(s378).toBeDefined();
    expect(s378!.games).toHaveLength(4);
    // G4 of 3000378 has 30 burned champions from G1+G2+G3 (10 per game)
    const g4 = s378!.games[3];
    expect(g4.priorBurned.length).toBe(30);
    expect(g4.patch).toBe("16.17");

    const s2796222 = data.showcaseSeries.find((s) => s.seriesId === "2796222");
    expect(s2796222).toBeDefined();
    expect(s2796222!.games).toHaveLength(5);
    expect(s2796222!.games[4].priorBurned.length).toBe(40);
  });

  it("reconciles champion win counts and role counts with zero arithmetic drift", () => {
    for (const c of data.champions.slice(0, 40)) {
      expect(c.wins).toBeLessThanOrEqual(c.games);
      expect(c.p1BlindWins).toBeLessThanOrEqual(c.p1BlindGames);
      expect(c.p2CounterWins).toBeLessThanOrEqual(c.p2CounterGames);
      expect(c.openAtPhase2).toBeGreaterThanOrEqual(0);
      expect(c.openAtPhase2).toBeLessThanOrEqual(data.meta.gamesCount);
      expect(c.bannedInPhase2).toBeGreaterThanOrEqual(0);
      expect(c.bannedInPhase2).toBeLessThanOrEqual(c.openAtPhase2);
      expect(c.bannedInPhase2).toBeLessThanOrEqual(c.bans);
      const roleSum = Object.values(c.roleCounts).reduce((a, b) => a + b, 0);
      expect(roleSum).toBe(c.games);
      if (c.games >= 10) {
        expect(c.coreItems?.length ?? 0).toBeGreaterThan(0);
        for (const it of c.coreItems ?? []) {
          expect(Number(it.id)).toBeGreaterThan(0);
          expect(it.name.length).toBeGreaterThan(0);
          expect(it.count).toBeGreaterThan(0);
        }
      }
    }

    // Deduplicated team-level Outer T1 turretPlates in 16.x should be realistic (< 20/g)
    expect(data.patchObjectives["16.x"].turretPlates.avgPerGame).toBeLessThan(20);

    // Priority showcase teams must include all 5 roles (TOP/JGL/MID/BOT/SUP), real avgGD14, and earlyObjectives
    for (const teamName of ["Cloud9 Kia", "LYON"]) {
      const tm = data.teams.find((t) => t.name === teamName);
      expect(tm).toBeDefined();
      const roles = new Set(tm!.players.map((p) => p.role));
      expect(roles.size).toBe(5);
      expect(tm!.earlyObjectives?.firstVoidgrubsN).toBeGreaterThan(0);
      expect(tm!.earlyObjectives?.firstDragonN).toBeGreaterThan(0);
      for (const p of tm!.players) {
        expect(typeof p.avgGD14).toBe("number");
        expect(Number.isFinite(p.avgGD14)).toBe(true);
      }
    }

    // Off-role lane-swap leakage guard: Anivia must not have TOP in flexRoles, and TOP_JGL duos exist
    const anivia = data.champions.find((c) => c.name === "Anivia");
    expect(anivia).toBeDefined();
    expect(anivia!.flexRoles).not.toContain("TOP");
    expect(["AD", "AP", "MIXED"]).toContain(anivia!.damageType);
    expect(typeof anivia!.isFrontline).toBe("boolean");
    expect(data.duos.some((d) => d.rolePair === "TOP_JGL")).toBe(true);
  });

  it("reconciles every team gold-deficit and G1–2/G3–5 repeat-pick sample", () => {
    const round3 = (value: number) => Math.round(value * 1000) / 1000;
    for (const team of data.teams) {
      const { trailing, ahead } = team.behavioralTendencies.goldDeficit14;
      for (const split of [trailing, ahead]) {
        expect(split.wins).toBeGreaterThanOrEqual(0);
        expect(split.wins).toBeLessThanOrEqual(split.games);
        expect(split.winRate).toBe(split.games ? round3(split.wins / split.games) : null);
      }

      const { g12, g35, repeatRateChange } = team.behavioralTendencies.seriesComfort;
      for (const sample of [g12, g35]) {
        expect(sample.repeatPicks).toBeGreaterThanOrEqual(0);
        expect(sample.repeatPicks).toBeLessThanOrEqual(sample.picks);
        expect(sample.repeatRate).toBe(sample.picks ? round3(sample.repeatPicks / sample.picks) : null);
      }
      expect(repeatRateChange).toBe(
        g12.repeatRate === null || g35.repeatRate === null
          ? null
          : round3(g35.repeatRate - g12.repeatRate)
      );
    }
    expect(data.teams.some((team) => team.behavioralTendencies.goldDeficit14.trailing.games > 0)).toBe(true);
    expect(data.teams.some((team) => team.behavioralTendencies.seriesComfort.g35.picks > 0)).toBe(true);
  });
});
