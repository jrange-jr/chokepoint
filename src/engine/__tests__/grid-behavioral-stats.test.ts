import { describe, expect, it } from "vitest";
import {
  createTeamBehavioralAccumulator,
  getTeamGoldSnapshotAt14,
  recordComfortPick,
  recordGoldDeficitResult,
  summarizeTeamBehavior,
} from "../../../scripts/grid-behavioral-stats.mjs";

describe("GRID team behavioral tendencies", () => {
  it("accepts reconciled snapshots only within the 14-minute recovery window", () => {
    const snapshot = {
      clock: { currentSeconds: 840 },
      teams: [
        {
          id: "blue",
          money: 6000,
          netWorth: 60000,
          players: [1000, 1100, 1200, 1300, 1400].map((money) => ({ money, netWorth: money * 5 })),
        },
        {
          id: "red",
          money: 5500,
          netWorth: 55000,
          players: [900, 1000, 1100, 1200, 1300].map((money) => ({ money, netWorth: money * 10 })),
        },
      ],
    };

    expect(getTeamGoldSnapshotAt14(snapshot)).toEqual([
      { teamId: "blue", totalGold: 6000 },
      { teamId: "red", totalGold: 5500 },
    ]);
    expect(getTeamGoldSnapshotAt14({ ...snapshot, clock: { currentSeconds: 841 } })).toEqual([
      { teamId: "blue", totalGold: 6000 },
      { teamId: "red", totalGold: 5500 },
    ]);
    expect(getTeamGoldSnapshotAt14({ ...snapshot, clock: { currentSeconds: 809 } })).toBeNull();
    expect(getTeamGoldSnapshotAt14({ ...snapshot, clock: { currentSeconds: 871 } })).toBeNull();
    expect(
      getTeamGoldSnapshotAt14({
        ...snapshot,
        teams: [{ ...snapshot.teams[0], players: snapshot.teams[0].players.slice(1) }, snapshot.teams[1]],
      })
    ).toBeNull();
    expect(
      getTeamGoldSnapshotAt14({
        ...snapshot,
        teams: [{ ...snapshot.teams[0], money: 6001 }, snapshot.teams[1]],
      })
    ).toBeNull();
    expect(
      getTeamGoldSnapshotAt14({
        ...snapshot,
        teams: [snapshot.teams[0], { ...snapshot.teams[1], players: [{ netWorth: Number.NaN }] }],
      })
    ).toBeNull();
  });

  it("uses strict >1,500g splits and keeps win counts bounded by exact samples", () => {
    const stats = createTeamBehavioralAccumulator();
    recordGoldDeficitResult(stats, -1500, true);
    recordGoldDeficitResult(stats, 1500, true);
    recordGoldDeficitResult(stats, -1501, true);
    recordGoldDeficitResult(stats, -1800, false);
    recordGoldDeficitResult(stats, 1501, false);
    recordGoldDeficitResult(stats, 1800, true);

    const result = summarizeTeamBehavior(stats).goldDeficit14;
    expect(result.trailing).toEqual({ games: 2, wins: 1, winRate: 0.5 });
    expect(result.ahead).toEqual({ games: 2, wins: 1, winRate: 0.5 });
    for (const split of [result.trailing, result.ahead]) {
      expect(split.wins).toBeGreaterThanOrEqual(0);
      expect(split.wins).toBeLessThanOrEqual(split.games);
    }
  });

  it("reports repeat-pick concentration in G1–2 and G3–5 with pick denominators", () => {
    const stats = createTeamBehavioralAccumulator();
    recordComfortPick(stats, 1, false);
    recordComfortPick(stats, 2, true);
    recordComfortPick(stats, 3, true);
    recordComfortPick(stats, 5, false);
    recordComfortPick(stats, 6, true);

    const result = summarizeTeamBehavior(stats).seriesComfort;
    expect(result.g12).toEqual({ picks: 2, repeatPicks: 1, repeatRate: 0.5 });
    expect(result.g35).toEqual({ picks: 2, repeatPicks: 1, repeatRate: 0.5 });
    expect(result.repeatRateChange).toBe(0);
    expect(result.g12.repeatPicks).toBeLessThanOrEqual(result.g12.picks);
    expect(result.g35.repeatPicks).toBeLessThanOrEqual(result.g35.picks);
  });
});