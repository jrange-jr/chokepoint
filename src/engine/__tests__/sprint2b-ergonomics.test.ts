import { describe, expect, it } from "vitest";
import rawData from "../../data/grid-aggregates.json";
import {
  createLiveBo5Session,
  filterPickerChampions,
  filterRosterPlayersByMode,
  resolveAutoAdvanceTarget,
} from "../live-session";
import {
  assignOrSwapPickRole,
  feasibleOpenRoles,
  getChampionRoleDistribution,
  holdPickAsUnassignedFlex,
  measureEffectiveOverrideShiftPct,
  resolveFlexTeamSlots,
  runChokepointSolver,
} from "../solver";
import type { DraftBoardState, GridAggregates } from "../types";

const data = rawData as unknown as GridAggregates;

describe("Sprint 2B — B1-B3 Unassigned Flex, Swap <-> Role, Auto-Advance, Active-5 Starters & 173-Search", () => {
  it("resolves B1-B3 unassigned flex (role: null) via bipartite matcher in <20ms and supports 1-click Swap <-> Role", () => {
    const poppy = data.champions.find((c) => c.name === "Poppy")!;
    const ambessa = data.champions.find((c) => c.name === "Ambessa")!;
    expect(poppy.flexRoles.length).toBeGreaterThanOrEqual(2);
    expect(ambessa.flexRoles.length).toBeGreaterThanOrEqual(2);

    const poppyDist = getChampionRoleDistribution(poppy);
    expect(poppyDist.length).toBeGreaterThanOrEqual(2);
    expect(poppyDist.reduce((sum, x) => sum + x.sharePct, 0)).toBe(100);

    const session = createLiveBo5Session(
      { opponentName: "LYON", c9Side: "B", firstPickSide: "blue" },
      data
    );
    const baseBoard = session.boardsByGame[1];
    const c9Players = data.teams.find((t) => t.name === "Cloud9 Kia")!.players;

    // Hold B1 Poppy as unassigned FLEX (`role: null`)
    const withPoppy = baseBoard.bluePicks.map((s, i) =>
      i === 0 ? { ...s, champ: "Poppy", flex: true } : s
    );
    const heldFlex = holdPickAsUnassignedFlex(withPoppy, 0, poppy);
    expect(heldFlex[0].champ).toBe("Poppy");
    expect(heldFlex[0].role).toBeNull();
    expect(heldFlex[0].flex).toBe(true);

    // Feasible open roles still include all 5 roles because Poppy can flex SUP/JGL/TOP
    const feasible = feasibleOpenRoles(heldFlex, data);
    expect(feasible).toHaveLength(5);

    // Bipartite resolution assigns Poppy a concrete legal role without collisions
    const resolved = resolveFlexTeamSlots(
      heldFlex,
      baseBoard.redPicks,
      "B",
      "Cloud9 Kia",
      "LYON",
      1,
      data
    );
    expect(resolved[0].champ).toBe("Poppy");
    expect(resolved[0].role).not.toBeNull();
    const resolvedRoles = resolved.map((s) => s.role);
    expect(new Set(resolvedRoles).size).toBe(5);

    // Full solver runs cleanly in <20ms with unassigned flex pick on board
    const flexBoard: DraftBoardState = { ...baseBoard, bluePicks: heldFlex };
    const solverRes = runChokepointSolver(flexBoard, data);
    expect(solverRes.elapsedMs).toBeLessThan(20);
    expect(solverRes.candidates).toHaveLength(3);

    // 1-click Swap <-> Role on occupied lanes (Orianna in TOP <-> Aurora in MID)
    const occupiedLanes = baseBoard.bluePicks.map((s, i) =>
      i === 0
        ? { ...s, champ: "Orianna", role: "TOP" as const }
        : i === 2
        ? { ...s, champ: "Aurora", role: "MID" as const }
        : s
    );
    const swapped = assignOrSwapPickRole(occupiedLanes, 0, "MID", c9Players);
    expect(swapped[0]).toMatchObject({ champ: "Aurora", role: "TOP" });
    expect(swapped[2]).toMatchObject({ champ: "Orianna", role: "MID" });

    // Committing an unassigned flex pick into an occupied lane swaps roles cleanly (5-role bijection)
    const occupiedWithFlex = heldFlex.map((s, i) =>
      i === 4 ? { ...s, champ: "Alistar", role: "SUP" as const } : s
    );
    const committedSwap = assignOrSwapPickRole(occupiedWithFlex, 0, "SUP", c9Players);
    expect(committedSwap[0]).toMatchObject({ champ: "Poppy", role: "SUP", playerName: "Vulcan" });
    expect(committedSwap[4].champ).toBe("Alistar");
    expect(committedSwap[4].role).not.toBe("SUP");
    expect(new Set(committedSwap.map((s) => s.role)).size).toBe(5);
  });

  it("advances along the official 20-step snake schedule for BOTH Blue-first and Red-first series", () => {
    for (const firstPickSide of ["blue", "red"] as const) {
      const session = createLiveBo5Session(
        { opponentName: "LYON", c9Side: "B", firstPickSide },
        data
      );
      let board = session.boardsByGame[1];
      const stepsSeen: Array<{ step: number; side: "B" | "R"; kind: "ban" | "pick" }> = [];
      const openPool = [...data.champions];

      for (let i = 0; i < 20; i += 1) {
        const turn = resolveAutoAdvanceTarget(board);
        expect(turn).not.toBeNull();
        expect(turn!.step).toBe(i + 1);
        stepsSeen.push({ step: turn!.step, side: turn!.side, kind: turn!.kind });

        const ch = openPool[i].name;
        if (turn!.kind === "ban") {
          const nextBans = [...(turn!.side === "B" ? board.blueBans : board.redBans)];
          nextBans[turn!.slotIndex] = ch;
          board = turn!.side === "B" ? { ...board, blueBans: nextBans } : { ...board, redBans: nextBans };
        } else {
          const nextPicks = [...(turn!.side === "B" ? board.bluePicks : board.redPicks)];
          nextPicks[turn!.slotIndex] = { ...nextPicks[turn!.slotIndex], champ: ch };
          board = turn!.side === "B" ? { ...board, bluePicks: nextPicks } : { ...board, redPicks: nextPicks };
        }
      }

      expect(resolveAutoAdvanceTarget(board)).toBeNull();
      expect(stepsSeen[0]).toEqual({
        step: 1,
        side: firstPickSide === "red" ? "R" : "B",
        kind: "ban",
      });
      expect(stepsSeen[6]).toEqual({
        step: 7,
        side: firstPickSide === "red" ? "R" : "B",
        kind: "pick",
      });
      expect(stepsSeen[19]).toEqual({
        step: 20,
        side: firstPickSide === "red" ? "B" : "R",
        kind: "pick",
      });
    }
  });

  it("filters Active 5 Starters vs All Splits, searches all 173 champions across role tabs, and measures effective override shift", () => {
    const c9 = data.teams.find((t) => t.name === "Cloud9 Kia")!;
    const starters = filterRosterPlayersByMode(c9.players, "starters");
    expect(starters).toHaveLength(5);
    expect(starters.map((p) => p.name)).toContain("Tactical");
    expect(starters.map((p) => p.name)).not.toContain("Zven");

    const allPlayers = filterRosterPlayersByMode(c9.players, "all");
    expect(allPlayers.length).toBeGreaterThan(5);

    const session = createLiveBo5Session(
      { opponentName: "LYON", c9Side: "B", firstPickSide: "blue" },
      data
    );
    const board: DraftBoardState = {
      ...session.boardsByGame[1],
      burnedChamps: ["Azir"],
      blueBans: ["Vi", null, null, null, null],
    };

    // Blank search on ALL shows all 171 remaining open out of 173
    const allOpen = filterPickerChampions(data.champions, board, "ALL", "");
    expect(allOpen.openMatches).toHaveLength(171);

    // Cross-role instant search: typing "Orianna" while TOP tab is active still finds Orianna
    const oriWhileTop = filterPickerChampions(data.champions, board, "TOP", "Orianna");
    expect(oriWhileTop.openMatches.map((c) => c.name)).toContain("Orianna");

    // Searching burned/banned champions surfaces exact lockout reasons
    const azirSearch = filterPickerChampions(data.champions, board, "TOP", "Azir");
    expect(azirSearch.openMatches).toHaveLength(0);
    expect(azirSearch.unavailableMatches[0]).toMatchObject({
      champion: expect.objectContaining({ name: "Azir" }),
      reason: "BURNED",
    });

    const viSearch = filterPickerChampions(data.champions, board, "TOP", "Vi");
    expect(viSearch.unavailableMatches[0]).toMatchObject({
      champion: expect.objectContaining({ name: "Vi" }),
      reason: "BANNED",
    });

    // Unseen n=0 champion is searchable
    const teemoSearch = filterPickerChampions(data.champions, board, "TOP", "Teemo");
    expect(teemoSearch.openMatches[0]).toMatchObject({ name: "Teemo", games: 0 });

    // Measured effective override shift reflects real model delta
    const ov = { champ: "Orianna", mode: "HOT" as const, role: "MID" as const, deltaPct: 2.5 };
    const effective = measureEffectiveOverrideShiftPct(board, data, [ov], ov);
    expect(effective).toBeCloseTo(2.5, 1);
  });
});
