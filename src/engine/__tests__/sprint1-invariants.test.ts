import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import rawData from "../../data/grid-aggregates.json";
import { buildFearlessAvailability, hasBit } from "../bitmask";
import { getNextDraftTurn, getDraftSchedule } from "../grid-invariants";
import { applyBridgeDraftToBoard } from "../live-bridge";
import { buildBoardAtDraftStep, buildBoardFromSeries, createLiveMatchSeries } from "../presets";
import { loadScrimOverrides, normalizeScrimOverrides } from "../scrim-overrides";
import { applyBranchBBanPreview, computeLiveDraftWinProb, isSafeBlindPick, runChokepointSolver } from "../solver";
import type { DraftBoardState, GridAggregates } from "../types";
import { getLiveBridgeCorsHeaders } from "../../../scripts/live-bridge-cors.mjs";

const data = rawData as unknown as GridAggregates;

function emptyDraft(overrides: Partial<DraftBoardState> = {}): DraftBoardState {
  const { board } = createLiveMatchSeries(
    { opponentName: "LYON", c9Side: "B", firstPickSide: "blue" },
    data
  );
  return { ...board, ...overrides };
}

afterEach(() => vi.unstubAllGlobals());

describe("Sprint 1 engine and data invariants", () => {
  it("keeps all 173 champions within the 192-bit Fearless mask", () => {
    expect(data.champions).toHaveLength(173);
    const { mask } = buildFearlessAvailability(data.champions, [], [], []);
    for (const [index, champion] of data.champions.entries()) {
      expect(champion.idx).toBe(index);
      expect(champion.idx).toBeLessThan(192);
      expect(hasBit(mask, champion.idx)).toBe(true);
      expect(champion.ddragonVersion).toBe("16.24.1");
      expect(champion.ddragonId).toBeTruthy();
    }
    for (const name of ["Teemo", "Shaco", "Kayle"]) {
      expect(data.champions.find((champion) => champion.name === name)).toMatchObject({ games: 0, wins: 0 });
    }
    expect(isSafeBlindPick(data.champions.find((champion) => champion.name === "Vayne")!, "TOP")).toBe(false);
    expect(isSafeBlindPick(data.champions.find((champion) => champion.name === "Zyra")!, "JGL")).toBe(false);
  });

  it("keeps requested damage, support style, flex, and recency labels accurate", () => {
    const champions = new Map(data.champions.map((champion) => [champion.name.toLowerCase(), champion]));
    for (const name of [
      "Akali", "Diana", "Elise", "Evelynn", "Gragas", "Gwen", "Kassadin", "Kennen", "Lillia",
      "Mordekaiser", "Nidalee", "Rumble", "Singed", "Sylas", "Vladimir",
    ]) expect(champions.get(name.toLowerCase())?.damageType).toBe("AP");
    expect(champions.get("jhin")?.damageType).toBe("AD");
    expect(champions.get("miss fortune")?.damageType).toBe("AD");
    for (const name of ["Lulu", "Nami", "Karma", "Milio", "Seraphine", "Janna", "Soraka", "Yuumi", "Renata Glasc"]) {
      expect(champions.get(name.toLowerCase())?.subtitle).toBe("Enchanter / Peel");
    }
    for (const name of ["Alistar", "Nautilus", "Leona", "Rell", "Rakan", "Thresh", "Blitzcrank"]) {
      expect(champions.get(name.toLowerCase())?.subtitle).toBe("Engage");
    }
    expect(champions.get("ambessa")?.flexRoles).toContain("JGL");
    expect(champions.get("poppy")?.flexRoles).toContain("TOP");
    expect(champions.get("maokai")?.flexRoles).toContain("SUP");
    expect(champions.get("anivia")?.flexRoles).not.toContain("TOP");

    const lyonVsC9 = data.showcaseSeries.find((series) => series.seriesId === "3000378");
    expect(lyonVsC9?.games.slice(0, 4).map((game) => game.firstPickSide)).toEqual([
      "red", "red", "red", "red",
    ]);
    expect(data.meta.goldAt14SnapshotGames).toBeGreaterThan(1500);
    expect(data.meta.dateRange.endsWith("2026-10-12")).toBe(true);
    expect(data.meta.backtest?.holdoutGames).toBeGreaterThan(400);
    expect(data.meta.backtest?.model.brier).toBe(0.248);
    expect(data.meta.backtest?.model.logLoss).toBe(0.69);
    expect(data.meta.backtest?.sideBaseline.brier).toBe(0.248);
    expect(data.meta.backtest?.sideBaseline.logLoss).toBe(0.69);
    expect(data.meta.backtest?.brierImprovement).toBe(0);
    expect(data.meta.backtest?.logLossImprovement).toBe(0);

    const cloud9 = data.teams.find((team) => team.name === "Cloud9 Kia")!;
    expect(cloud9.players.find((player) => player.name === "Tactical")?.isStarter).toBe(true);
    expect(cloud9.players.find((player) => player.name === "Zven")?.isStarter).not.toBe(true);
    const flyQuestInspired = data.teams.find((team) => team.name === "FlyQuest")?.players
      .find((player) => player.name.toLowerCase() === "inspired");
    const lyonInspired = data.teams.find((team) => team.name === "LYON")?.players
      .find((player) => player.name.toLowerCase() === "inspired");
    expect(flyQuestInspired).toMatchObject({ isStarter: false, latestTeamName: "LYON" });
    expect(lyonInspired).toMatchObject({ isStarter: true, latestTeamName: "LYON" });
    const c9Live = createLiveMatchSeries({ opponentName: "LYON", c9Side: "B" }, data);
    expect(c9Live.board.bluePicks.find((slot) => slot.role === "BOT")?.playerName).toBe("Tactical");
  });

  it("computes the 2026 red-first turn order and gives bans only on ban turns", () => {
    const schedule = getDraftSchedule("red");
    expect(schedule.slice(0, 6).map(({ side, label }) => `${side}${label.slice(1)}`)).toEqual([
      "R1", "B1", "R2", "B2", "R3", "B3",
    ]);
    const redFirst = emptyDraft({ firstPickSide: "red" });
    expect(getNextDraftTurn(redFirst.blueBans, redFirst.redBans, redFirst.bluePicks, redFirst.redPicks, "red"))
      .toMatchObject({ side: "R", kind: "ban", slotIndex: 0 });
    const banAdvice = runChokepointSolver(redFirst, data);
    expect(banAdvice.nextTurn).toMatchObject({ side: "R", kind: "ban" });
    expect(banAdvice.banRecommendations.length).toBeGreaterThan(0);
    expect(banAdvice.banRecommendations.every((ban) => ban.actingSide === "R" && ban.banSlotIndex === 0)).toBe(true);
  });

  it("previews pinch bans only into our phase-two slots and suppresses spent-ban advice", () => {
    const board = emptyDraft();
    const preview = applyBranchBBanPreview(board, ["Azir", "Taliyah"]);
    expect(preview.blueBans.slice(3, 5)).toEqual(["Azir", "Taliyah"]);
    expect(preview.redBans).toEqual(board.redBans);
    const previewResult = runChokepointSolver(preview, data);
    expect(previewResult.candidates.length).toBeGreaterThan(0);
    expect(
      previewResult.candidates.every((candidate) =>
        candidate.branchHold.startsWith("Our Phase-2 bans previewed;")
      )
    ).toBe(true);
    expect(
      previewResult.candidates.every((candidate) => !/\((TOP|JGL|MID|BOT|SUP)\)\s*\(\1\)/.test(candidate.branchBlind))
    ).toBe(true);

    const series = data.showcaseSeries.find((item) => item.seriesId === "3000378");
    expect(series).toBeDefined();
    const game4 = buildBoardFromSeries(series!, 4, data);
    const result = runChokepointSolver(game4, data);
    expect(result.banRecommendations).toEqual([]);
    expect(result.candidates.every((candidate) => candidate.branchBanTargets.length === 0)).toBe(true);
    expect(result.candidates.every((candidate) => !candidate.branchHold.includes("Ban "))).toBe(true);
    expect(
      result.candidates.every((candidate) =>
        candidate.branchHold.startsWith("Phase-2 bans are complete;")
      )
    ).toBe(true);
    expect(
      result.candidates.every((candidate) => candidate.branchBlind.includes("If LYON blinds TOP →"))
    ).toBe(true);
    expect(
      result.candidates.every((candidate) => !candidate.branchBlind.includes("TOP (TOP)"))
    ).toBe(true);
  });

  it("keeps neutral empty slots at an exact zero baseline and ranks candidates independently of focus", () => {
    const board = emptyDraft();
    const neutral = data.champions.find((champion) => champion.name === "Teemo")!;
    const neutralData: GridAggregates = {
      ...data,
      champions: data.champions.map((champion) => champion.name === neutral.name
        ? { ...champion, archetype5: [0.5, 0.5, 0.5, 0.5, 0.5] }
        : champion),
    };
    const base = computeLiveDraftWinProb(board, neutralData);
    const withBlueNeutral = computeLiveDraftWinProb({
      ...board,
      bluePicks: board.bluePicks.map((slot, index) => index === 0 ? { ...slot, champ: "Teemo" } : slot),
    }, neutralData);
    expect(withBlueNeutral.blueWinPct).toBe(base.blueWinPct);
    const symmetricBoard = {
      ...board,
      blueTeamName: board.blueTeamName,
      redTeamName: board.blueTeamName,
      redPicks: board.bluePicks.map((slot) => ({ ...slot })),
    };
    const blueOnePick = computeLiveDraftWinProb({
      ...symmetricBoard,
      bluePicks: symmetricBoard.bluePicks.map((slot, index) => index === 2 ? { ...slot, champ: "Teemo" } : slot),
    }, neutralData);
    const redOnePick = computeLiveDraftWinProb({
      ...symmetricBoard,
      redPicks: symmetricBoard.redPicks.map((slot, index) => index === 2 ? { ...slot, champ: "Teemo" } : slot),
    }, neutralData);
    expect(blueOnePick.blueWinPct).toBe(redOnePick.blueWinPct);

    let largestTopCallDelta = 0;
    let tiedTopThreeCount = 0;
    let replayStateCount = 0;
    for (const series of data.showcaseSeries) {
      for (const game of series.games) {
        for (let step = 0; step <= game.draftActions.length; step += 1) {
          const replayBoard = buildBoardAtDraftStep(series, game.seq, step, data);
          const replay = runChokepointSolver(replayBoard, data);
          replayStateCount += 1;
          largestTopCallDelta = Math.max(largestTopCallDelta, Math.abs(replay.candidates[0]?.winDeltaPct ?? 0));
          if (replay.candidates.length === 3 && new Set(replay.candidates.map((candidate) => candidate.winProbPct)).size === 1) {
            tiedTopThreeCount += 1;
          }
        }
      }
    }
    expect(replayStateCount).toBeGreaterThan(200);
    expect(largestTopCallDelta).toBeGreaterThan(5.5);
    expect(tiedTopThreeCount).toBe(0);
    const solverSource = fs.readFileSync(path.resolve(process.cwd(), "src/engine/solver.ts"), "utf8");
    expect(solverSource).not.toMatch(/clamp\(\s*rawDelta\s*,\s*-?5\.5\s*,\s*5\.5\s*\)/);

    const first = runChokepointSolver(board, data).candidates.map((candidate) => candidate.champ);
    for (const slotIndex of [1, 2, 3, 4]) {
      const focused = runChokepointSolver({
        ...board,
        activeTarget: { side: "B", kind: "pick", slotIndex },
      }, data).candidates.map((candidate) => candidate.champ);
      expect(focused).toEqual(first);
    }
  });

  it("canonicalizes role-scoped HOT/NERF overrides and rejects corrupted browser storage", () => {
    const normalized = normalizeScrimOverrides([
      { champ: "gWeN", role: "MID", mode: "HOT", deltaPct: 2.5 },
      { champ: "GWEN", role: "TOP", mode: "NERF", deltaPct: 1.5 },
      { champ: "Gwen", role: "MID", mode: "HOT", deltaPct: Number.NaN },
    ], data.champions);
    expect(normalized).toEqual([
      { champ: "Gwen", role: "MID", mode: "HOT", deltaPct: 2.5 },
      { champ: "Gwen", role: "TOP", mode: "NERF", deltaPct: -1.5 },
    ]);

    const board = emptyDraft();
    const withGwen = {
      ...board,
      bluePicks: board.bluePicks.map((slot) => slot.role === "MID" ? { ...slot, champ: "Gwen" } : slot),
    };
    const baseline = computeLiveDraftWinProb(withGwen, data);
    const scopedHot = computeLiveDraftWinProb(withGwen, data, [normalized[0]]);
    const wrongRoleHot = computeLiveDraftWinProb(withGwen, data, [
      { champ: "Gwen", role: "TOP", mode: "HOT", deltaPct: 2.5 },
    ]);
    const scopedNerf = computeLiveDraftWinProb(withGwen, data, [
      { champ: "Gwen", role: "MID", mode: "NERF", deltaPct: -1.5 },
    ]);
    expect(baseline.breakdown.scrimOverridePct).toBe(0);
    expect(scopedHot.breakdown.scrimOverridePct).toBeCloseTo(2.5, 1);
    expect(wrongRoleHot.breakdown.scrimOverridePct).toBe(0);
    expect(scopedNerf.breakdown.scrimOverridePct).toBeCloseTo(-1.5, 1);

    vi.stubGlobal("window", {
      localStorage: {
        getItem: () => JSON.stringify([
          { champ: "Gwen", role: "MID", mode: "HOT", deltaPct: null },
          { champ: "NotAChampion", mode: "NERF", deltaPct: 3 },
        ]),
      },
    });
    expect(loadScrimOverrides(data.champions)).toEqual([]);
    const result = computeLiveDraftWinProb(emptyDraft(), data, loadScrimOverrides(data.champions));
    expect(Number.isFinite(result.blueWinPct)).toBe(true);
    expect(Number.isFinite(result.redWinPct)).toBe(true);
    expect(result.breakdown.scrimOverridePct).toBe(0);
  });

  it("enforces CORS origins and swaps bridge team labels with the local side", () => {
    for (const origin of [
      "https://chokepoint-jr.vercel.app",
      "https://chokepoint-tau.vercel.app",
      "http://localhost:3000",
      "http://127.0.0.1:3000",
    ]) expect(getLiveBridgeCorsHeaders(origin)?.["Access-Control-Allow-Origin"]).toBe(origin);
    expect(getLiveBridgeCorsHeaders("https://attacker.example")).toBeNull();

    const board = emptyDraft();
    const bridged = applyBridgeDraftToBoard(board, {
      source: "lcu-champ-select",
      phase: "BAN_PICK",
      updatedAt: "2026-12-12T00:00:00Z",
      localSide: "R",
      blueBans: board.blueBans,
      redBans: board.redBans,
      bluePicks: board.bluePicks.map((slot) => ({ champ: slot.champ, role: slot.role, playerName: slot.playerName })),
      redPicks: board.redPicks.map((slot) => ({ champ: slot.champ, role: slot.role, playerName: slot.playerName })),
    }, data);
    expect(bridged.blueTeamName).toBe(board.redTeamName);
    expect(bridged.redTeamName).toBe(board.blueTeamName);
  });
});