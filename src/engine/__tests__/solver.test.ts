import { describe, expect, it } from "vitest";
import rawData from "../../data/grid-aggregates.json";
import { buildFearlessAvailability, popcount } from "../bitmask";
import { validateRoleLegality } from "../grid-invariants";
import {
  advanceLiveMatchToNextGame,
  buildBoardAtDraftStep,
  buildBoardFromSeries,
  createLiveMatchSeries,
  CUSTOM_SCRIM_OPPONENT,
} from "../presets";
import {
  applyBranchBBanPreview,
  computeLiveDraftWinProb,
  detectOffRolePick,
  moveOffRolePickToPrimary,
  runChokepointSolver,
  simulateNextGamePoolSqueeze,
} from "../solver";
import type { DraftBoardState, GridAggregates, TeamAggregate } from "../types";

const data = rawData as unknown as GridAggregates;

function makeGame4Board(): DraftBoardState {
  const s378 = data.showcaseSeries.find((s) => s.seriesId === "3000378")!;
  const g4 = s378.games[3];
  return {
    seriesId: "3000378",
    gameNumber: 4,
    patch: g4.patch,
    c9Side: "R",
    blueTeamName: "LYON",
    redTeamName: "Cloud9 Kia",
    burnedChamps: g4.priorBurned,
    blueBans: ["Olaf", "Ambessa", "Rumble", "Nocturne", "Sejuani"],
    redBans: ["Azir", "Kalista", "Yone", "Wukong", "Maokai"],
    bluePicks: [
      { champ: "Jinx", role: "BOT", playerName: "Berserker" },
      { champ: "Ryze", role: "MID", playerName: "Saint" },
      { champ: "Alistar", role: "SUP", playerName: "Isles" },
      { champ: null, role: "JGL", playerName: "Inspired" },
      { champ: null, role: "TOP", playerName: "Dhokla" },
    ],
    redPicks: [
      { champ: "Aphelios", role: "BOT", playerName: "Tactical" },
      { champ: "Thresh", role: "SUP", playerName: "Vulcan" },
      { champ: "Taliyah", role: "MID", playerName: "Loki" },
      { champ: null, role: "JGL", playerName: "Blaber" },
      { champ: null, role: "TOP", playerName: "Thanatos" },
    ],
    activeTarget: { side: "R", kind: "pick", slotIndex: 3 },
  };
}

describe("Bitmask & <20ms Client-Side Dual-Solver", () => {
  it("enforces Hard Fearless bitmask asymmetry (prior picks locked, prior bans available)", () => {
    const { mask } = buildFearlessAvailability(
      data.champions,
      ["Azir", "Orianna", "Vi"],
      ["Jinx"],
      ["Olaf"]
    );
    const total = popcount(mask);
    expect(total).toBe(data.champions.length - 5);
  });

  it("solves Game 4 Crisis in <20ms with legal [ROLE / FLEX] candidates and zero burned champions", () => {
    const board = makeGame4Board();
    const res = runChokepointSolver(board, data);
    expect(res.elapsedMs).toBeLessThan(20);
    expect(res.candidates.length).toBe(3);

    const burnedSet = new Set(board.burnedChamps);
    const currentC9 = board.redPicks
      .filter((p) => p.champ && p.role)
      .map((p) => ({ characterId: p.champ!, role: p.role!, flex: Boolean(p.flex) }));

    for (const cand of res.candidates) {
      expect(burnedSet.has(cand.champ)).toBe(false);
      expect(Number.isFinite(cand.winProbPct)).toBe(true);
      expect(Number.isFinite(cand.safeFloorPct)).toBe(true);
      expect(Number.isFinite(cand.punishCeilingPct)).toBe(true);
      expect(cand.sampleN).toBeGreaterThan(0);
      expect(cand.hits).toBeLessThanOrEqual(cand.sampleN);

      const legality = validateRoleLegality([
        ...currentC9,
        { characterId: cand.champ, role: cand.role, flex: cand.isFlex },
      ]);
      expect(legality).toHaveLength(0);
    }
  });

  it("handles unseen Game 5 (40 burned) without NaN or 100% WR (n=1) artifacts", () => {
    const s5 = data.showcaseSeries.find((s) => s.seriesId === "2796222")!;
    const g5 = s5.games[4];
    const board: DraftBoardState = {
      seriesId: "2796222",
      gameNumber: 5,
      patch: g5.patch,
      c9Side: "B",
      blueTeamName: "Cloud9 Kia",
      redTeamName: "FlyQuest",
      burnedChamps: g5.priorBurned,
      blueBans: ["Azir", "Vi", "Gwen", null, null],
      redBans: ["Orianna", "Rell", "Varus", null, null],
      bluePicks: [
        { champ: "Kalista", role: "BOT", playerName: "Zven" },
        { champ: "Renata Glasc", role: "SUP", playerName: "Vulcan" },
        { champ: null, role: "JGL", playerName: "Blaber" },
        { champ: null, role: "MID", playerName: "Loki" },
        { champ: null, role: "TOP", playerName: "Thanatos" },
      ],
      redPicks: [
        { champ: "Viktor", role: "MID", playerName: "Quad" },
        { champ: "Caitlyn", role: "BOT", playerName: "Massu" },
        { champ: null, role: "JGL", playerName: "Inspired" },
        { champ: null, role: "TOP", playerName: "Bwipo" },
        { champ: null, role: "SUP", playerName: "Busio" },
      ],
      activeTarget: { side: "B", kind: "pick", slotIndex: 2 },
    };

    const res = runChokepointSolver(board, data);
    expect(res.elapsedMs).toBeLessThan(20);
    expect(res.candidates.length).toBeGreaterThan(0);
    for (const c of res.candidates) {
      expect(Number.isNaN(c.winProbPct)).toBe(false);
      expect(c.winProbPct).toBeLessThan(90);
      expect(c.winProbPct).toBeGreaterThan(15);
      expect(c.rift.hasAtakhan).toBe(true); // Patch 15.11
    }
  });

  it("shifts candidate scoring deterministically when Scrim-Hot overrides are applied", () => {
    const board = makeGame4Board();
    const base = runChokepointSolver(board, data, []);
    const target = base.candidates[2] ?? base.candidates[0];
    const targetChamp = target?.champ ?? "Nocturne";
    const boosted = runChokepointSolver(board, data, [
      { champ: targetChamp, mode: "HOT", role: target?.role ?? "JGL", deltaPct: 8.5, note: "Scrim test" },
    ]);
    const promoted = boosted.candidates.find((c) => c.champ === targetChamp);
    expect(promoted).toBeDefined();
    expect(promoted!.scrimAdjusted).toBe(true);
    expect(promoted!.scrimDeltaPct).toBeGreaterThan(0);
  });

  it("produces realistic non-saturated win-rate spreads and auto-detects Cloud9 Kia side per game", () => {
    const board = makeGame4Board();
    const res = runChokepointSolver(board, data);
    expect(res.candidates[0].winProbPct).toBeLessThan(76);
    expect(res.candidates[0].winProbPct).toBeGreaterThan(30);

    const fly = data.showcaseSeries.find((s) => s.seriesId === "2796222")!;
    const g4 = buildBoardFromSeries(fly, 4, data);
    const g5 = buildBoardFromSeries(fly, 5, data);
    expect(g4.c9Side).toBe("R");
    expect(g5.c9Side).toBe("B");
    expect(g5.blueTeamName).toBe("Cloud9 Kia");

    // Verify all candidates fill only open roles on C9's board
    const open = new Set(["JGL", "TOP"]);
    for (const c of res.candidates) {
      expect(open.has(c.role)).toBe(true);
    }
  });

  it("never targets filled roles or burned champions in Branch B on Game 4 3000378", () => {
    const s378 = data.showcaseSeries.find((s) => s.seriesId === "3000378")!;
    const board = buildBoardFromSeries(s378, 4, data);
    // LYON (Blue) has Ryze (MID), Alistar (SUP), Trundle (JGL) locked -> open roles are TOP & BOT
    // Ezreal is burned in Game 1
    expect(board.burnedChamps).toContain("Ezreal");

    const res = runChokepointSolver(board, data);
    const unavailable = new Set([
      ...board.burnedChamps,
      ...board.blueBans.filter((x): x is string => Boolean(x)),
      ...board.redBans.filter((x): x is string => Boolean(x)),
      ...board.bluePicks.map((p) => p.champ).filter((x): x is string => Boolean(x)),
      ...board.redPicks.map((p) => p.champ).filter((x): x is string => Boolean(x)),
    ]);

    for (const cand of res.candidates) {
      expect(["TOP", "BOT"]).toContain(cand.branchTargetRole);
      expect(cand.branchBlind).not.toContain("(JGL)");
      expect(cand.branchHold).not.toContain("holds JGL");
      for (const banTarget of cand.branchBanTargets) {
        expect(unavailable.has(banTarget)).toBe(false);
        const champObj = data.champions.find((c) => c.name === banTarget);
        expect(champObj).toBeDefined();
        expect(
          champObj!.primaryRole === cand.branchTargetRole ||
            champObj!.flexRoles.includes(cand.branchTargetRole!)
        ).toBe(true);
      }
    }
  });

  it("guards against tiny-sample inflation (no n=4 Lux or n=5 Soraka beating pro meta picks)", () => {
    const s378 = data.showcaseSeries.find((s) => s.seriesId === "3000378")!;
    const baseBoard = buildBoardFromSeries(s378, 4, data);
    const resDefault = runChokepointSolver(baseBoard, data);
    for (const cand of resDefault.candidates) {
      expect(["Lux", "Soraka"]).not.toContain(cand.champ);
      expect(cand.sampleN).toBeGreaterThanOrEqual(15);
    }

    // Explicitly target C9's open SUP slot (Vulcan)
    const supSlotIdx = baseBoard.redPicks.findIndex((p) => !p.champ && p.role === "SUP");
    const supBoard: DraftBoardState = {
      ...baseBoard,
      activeTarget: { side: "R", kind: "pick", slotIndex: supSlotIdx >= 0 ? supSlotIdx : 4 },
    };
    const resSup = runChokepointSolver(supBoard, data);
    for (const cand of resSup.candidates) {
      expect(["Lux", "Soraka"]).not.toContain(cand.champ);
      expect(cand.sampleN).toBeGreaterThanOrEqual(15);
    }
  });

  it("computes bounded, deterministic, and responsive Live Draft Win-Rate probabilities", () => {
    const s378 = data.showcaseSeries.find((s) => s.seriesId === "3000378")!;
    const board = buildBoardFromSeries(s378, 4, data);

    const p1 = computeLiveDraftWinProb(board, data);
    const p2 = computeLiveDraftWinProb(board, data);
    expect(p1).toEqual(p2);
    expect(p1.blueWinPct).toBeGreaterThanOrEqual(20);
    expect(p1.blueWinPct).toBeLessThanOrEqual(80);
    expect(Math.abs(p1.blueWinPct + p1.redWinPct - 100)).toBeLessThan(0.2);

    // Adding a strong C9 pick shifts C9 win probability
    const pickedBoard: DraftBoardState = {
      ...board,
      redPicks: board.redPicks.map((s, i) =>
        i === 4 ? { ...s, champ: "Nautilus", role: "SUP" } : s
      ),
    };
    const pPicked = computeLiveDraftWinProb(pickedBoard, data);
    expect(pPicked.blueWinPct).not.toBe(p1.blueWinPct);

    // Adding a targeted ban against LYON's open BOT pool shifts Blue win probability downward
    const preBanBoard: DraftBoardState = {
      ...board,
      redBans: board.redBans.map((b, i) => (i === 4 ? null : b)),
    };
    const pPreBan = computeLiveDraftWinProb(preBanBoard, data);
    const bannedBoard: DraftBoardState = {
      ...preBanBoard,
      redBans: preBanBoard.redBans.map((b, i) => (i === 4 ? "Corki" : b)),
    };
    const pBanned = computeLiveDraftWinProb(bannedBoard, data);
    expect(pBanned.blueWinPct).toBeLessThan(pPreBan.blueWinPct);
    expect(pBanned.blueWinPct).not.toBe(pPreBan.blueWinPct);
  });

  it("excludes off-role Mid/Sup champions like Anivia from TOP Branch B ban targets on Game 4 3000378", () => {
    const s378 = data.showcaseSeries.find((s) => s.seriesId === "3000378")!;
    const board = buildBoardFromSeries(s378, 4, data);
    const res = runChokepointSolver(board, data);

    for (const cand of res.candidates) {
      if (cand.branchTargetRole === "TOP") {
        expect(cand.branchBanTargets).not.toContain("Anivia");
        for (const banName of cand.branchBanTargets) {
          const obj = data.champions.find((c) => c.name === banName);
          expect(obj).toBeDefined();
          const topShare = (obj!.roleCounts.TOP ?? 0) / Math.max(1, obj!.games);
          expect((obj!.roleCounts.TOP ?? 0) >= 10 || topShare >= 0.15).toBe(true);
        }
      }
    }
  });

  it("keeps the GRID prior finite and bounds single-pick deltas across Blue/Red/G1/G4/G5", () => {
    const s378 = data.showcaseSeries.find((s) => s.seriesId === "3000378")!;
    const s279 = data.showcaseSeries.find((s) => s.seriesId === "2796222")!;

    const scenarios: DraftBoardState[] = [
      buildBoardFromSeries(s378, 1, data), // Game 1, 0 burned
      buildBoardFromSeries(s378, 4, data), // Game 4, C9 Red, 30 burned
      buildBoardFromSeries(s279, 4, data), // Game 4, C9 Red, 30 burned
      buildBoardFromSeries(s279, 5, data), // Game 5, C9 Blue, 40 burned
    ];

    for (const sc of scenarios) {
      const res = runChokepointSolver(sc, data);
      expect(res.liveWinProb.blueWinPct).toBeGreaterThanOrEqual(28);
      expect(res.liveWinProb.blueWinPct).toBeLessThanOrEqual(72);
      expect(res.compProfile.totalPicked).toBeGreaterThan(0);
      for (const cand of res.candidates) {
        expect(Math.abs(cand.winDeltaPct)).toBeLessThanOrEqual(44);
        expect(cand.fearlessRipple.length).toBeGreaterThan(10);
      }
    }

    // Counter-removal detection: Vi (JGL) has historical counters; verify detection when a JGL counter is burned/banned
    const g4 = buildBoardFromSeries(s378, 4, data);
    expect(g4.gameNumber).toBe(4);
    const resG4 = runChokepointSolver(g4, data);
    expect(resG4.liveWinProb.blueWinPct).toBeGreaterThanOrEqual(35);
    expect(resG4.liveWinProb.blueWinPct).toBeLessThanOrEqual(65);
  });

  it("never surfaces losing duos (WR < 50%) as positive synergy callouts and keeps How to Win coherent", () => {
    // Explicit Renekton + Vi (11W-13L, n=24 in GRID) regression guard
    const s378 = data.showcaseSeries.find((s) => s.seriesId === "3000378")!;
    const g4Base = buildBoardFromSeries(s378, 4, data);
    const renektonViBoard: DraftBoardState = {
      ...g4Base,
      burnedChamps: g4Base.burnedChamps.filter((c) => c !== "Renekton" && c !== "Vi"),
      blueBans: [null, null, null, null, null],
      redBans: [null, null, null, null, null],
      redPicks: [
        { champ: "Vi", role: "JGL", playerName: "Blaber" },
        { champ: "Taliyah", role: "MID", playerName: "Loki" },
        { champ: "Aphelios", role: "BOT", playerName: "Zven" },
        { champ: null, role: "TOP", playerName: "Thanatos" },
        { champ: null, role: "SUP", playerName: "Vulcan" },
      ],
      activeTarget: { side: "R", kind: "pick", slotIndex: 3 },
    };

    const resRV = runChokepointSolver(renektonViBoard, data);
    for (const cand of resRV.candidates) {
      if (cand.duoNote) {
        expect(cand.duoNote).not.toContain("11W-13L");
      }
      if (cand.branchBanTargets.length > 0) {
        expect(cand.howToWin).toContain(cand.branchBanTargets[0]);
      }
    }

    // Sweep all showcase series across Games 1..N and draft steps 0..20
    for (const series of data.showcaseSeries) {
      for (const g of series.games) {
        for (const step of [2, 8, 12, 16, 18]) {
          const stepBoard = buildBoardAtDraftStep(series, g.seq, step, data);
          const res = runChokepointSolver(stepBoard, data);
          for (const cand of res.candidates) {
            if (cand.duoNote) {
              const m = cand.duoNote.match(/(\d+)W-(\d+)L/);
              expect(m).not.toBeNull();
              const wins = Number(m![1]);
              const losses = Number(m![2]);
              expect(wins + losses).toBeGreaterThanOrEqual(5);
              expect(wins).toBeGreaterThanOrEqual(losses);
            }
            if (cand.branchBanTargets.length > 0) {
              expect(cand.howToWin).toContain(cand.branchBanTargets[0]);
            }
          }
          for (const frac of res.duoFractures) {
            if (frac.note.startsWith("C9 engine")) {
              expect(frac.wins).toBeGreaterThanOrEqual(frac.games - frac.wins);
              expect(frac.games).toBeGreaterThanOrEqual(5);
            }
          }
        }
      }
    }
  });

  it("detects off-role picks (< 5% GRID share) non-blockingly and moves them to open primary role in 1 click", () => {
    const orianna = data.champions.find((c) => c.name === "Orianna")!;
    const anivia = data.champions.find((c) => c.name === "Anivia")!;
    const renekton = data.champions.find((c) => c.name === "Renekton")!;

    const picksWithOffRole: DraftBoardState["bluePicks"] = [
      { champ: "Orianna", role: "TOP", playerName: "Thanatos" },
      { champ: "Anivia", role: "JGL", playerName: "Blaber" },
      { champ: null, role: "MID", playerName: "Loki" },
      { champ: null, role: "BOT", playerName: "Zven" },
      { champ: null, role: "SUP", playerName: "Vulcan" },
    ];

    // Orianna in TOP has < 5% share, primary MID is open at index 2
    const oriNotice = detectOffRolePick(picksWithOffRole[0], picksWithOffRole, orianna);
    expect(oriNotice).not.toBeNull();
    expect(oriNotice!.assignedSharePct).toBeLessThan(5);
    expect(oriNotice!.primaryRole).toBe("MID");
    expect(oriNotice!.moveTargetSlotIndex).toBe(2);
    expect(oriNotice!.label).toContain("Off-role ·");
    expect(oriNotice!.label).toContain("TOP in GRID (MID");

    // 1-click Move -> MID relocates Orianna to MID (index 2) and reopens TOP (index 0)
    const afterMove = moveOffRolePickToPrimary(picksWithOffRole, 0, orianna);
    expect(afterMove[0].champ).toBeNull();
    expect(afterMove[0].role).toBe("TOP");
    expect(afterMove[0].playerName).toBe("Thanatos");
    expect(afterMove[2].champ).toBe("Orianna");
    expect(afterMove[2].role).toBe("MID");
    expect(afterMove[2].playerName).toBe("Loki");

    // Now MID is occupied by Orianna, so Anivia in JGL still warns non-blockingly with moveTargetSlotIndex = null
    const aniNotice = detectOffRolePick(afterMove[1], afterMove, anivia);
    expect(aniNotice).not.toBeNull();
    expect(aniNotice!.primaryRole).toBe("MID");
    expect(aniNotice!.moveTargetSlotIndex).toBeNull();
    const unchanged = moveOffRolePickToPrimary(afterMove, 1, anivia);
    expect(unchanged).toEqual(afterMove);

    // Normal in-role pick (Renekton TOP) produces null off-role notice
    const inRolePicks: DraftBoardState["bluePicks"] = [
      { champ: "Renekton", role: "TOP", playerName: "Thanatos" },
      ...afterMove.slice(1),
    ];
    expect(detectOffRolePick(inRolePicks[0], inRolePicks, renekton)).toBeNull();
  });

  it("enforces Pro LoL Phase 1 P2 ban risk vs Phase 2 strict ban-risk suppression & conditional Enemy steal risk", () => {
    // 1. Phase 1 board (0 Phase-2 bans, Picks 1-3) against Custom Scrim Opponent
    const { board: liveG1 } = createLiveMatchSeries(
      { opponentName: CUSTOM_SCRIM_OPPONENT, c9Side: "B" },
      data
    );
    const phase1Res = runChokepointSolver(liveG1, data);
    expect(phase1Res.candidates.length).toBe(3);
    for (const cand of phase1Res.candidates) {
      expect(cand.draftPhase).toBe("PHASE_1");
      expect(cand.holdRisk).not.toBeNull();
      expect(cand.holdRisk!.kind).toBe("P2_BAN_RISK");
      expect(cand.holdRisk!.label).toContain("P2 ban risk");
      expect(cand.holdRisk!.sampleN).toBeGreaterThan(0);
    }

    // 2. Phase 2 board (Game 4 3000378: all 10 bans complete, Picks 4-5)
    // LYON (Blue) locked Ryze (MID), Alistar (SUP), Trundle (JGL) -> open roles on LYON are TOP & BOT
    // C9 (Red) has open roles TOP & SUP
    const s378 = data.showcaseSeries.find((s) => s.seriesId === "3000378")!;
    const p2Board = buildBoardFromSeries(s378, 4, data);
    const p2TopFocus: DraftBoardState = {
      ...p2Board,
      activeTarget: {
        side: "R",
        kind: "pick",
        slotIndex: p2Board.redPicks.findIndex((s) => !s.champ && s.role === "TOP"),
      },
    };
    const resP2Top = runChokepointSolver(p2TopFocus, data);
    for (const cand of resP2Top.candidates) {
      expect(cand.draftPhase).toBe("PHASE_2");
      if (cand.holdRisk) {
        expect(cand.holdRisk.kind).not.toBe("P2_BAN_RISK");
        expect(cand.holdRisk.label.toLowerCase()).not.toContain("ban risk");
      }
      if (cand.role === "TOP" || cand.role === "BOT") {
        // Opponent shares open TOP/BOT role -> Enemy steal risk MUST render
        expect(cand.holdRisk).not.toBeNull();
        expect(cand.holdRisk!.kind).toBe("ENEMY_STEAL_RISK");
        expect(cand.holdRisk!.label).toContain("Enemy steal risk");
      } else {
        // Opponent already locked SUP/MID/JGL -> steal risk MUST be omitted cleanly
        expect(cand.holdRisk).toBeNull();
      }
    }

    // Target C9's open SUP slot in Phase 2 when LYON already has Alistar (SUP)
    const p2SupFocus: DraftBoardState = {
      ...p2Board,
      activeTarget: {
        side: "R",
        kind: "pick",
        slotIndex: p2Board.redPicks.findIndex((s) => !s.champ && s.role === "SUP"),
      },
    };
    const resP2Sup = runChokepointSolver(p2SupFocus, data);
    const supCand = resP2Sup.candidates.find((c) => c.role === "SUP");
    expect(supCand).toBeDefined();
    expect(supCand!.draftPhase).toBe("PHASE_2");
    expect(supCand!.holdRisk).toBeNull();
  });

  it("carries 40 Hard Fearless burned picks cleanly from Game 1 to Game 5 in New Live Match and handles completed 10-pick boards safely", () => {
    let { series, board } = createLiveMatchSeries(
      { opponentName: "FlyQuest", c9Side: "B", patch: "16.17" },
      data
    );
    expect(board.gameNumber).toBe(1);
    expect(board.burnedChamps).toHaveLength(0);

    const roles: Array<"TOP" | "JGL" | "MID" | "BOT" | "SUP"> = ["TOP", "JGL", "MID", "BOT", "SUP"];
    const usedGlobal = new Set<string>();

    const pickAvailForRole = (role: "TOP" | "JGL" | "MID" | "BOT" | "SUP", extraExclude: Set<string>) => {
      const found = data.champions.find(
        (c) => c.primaryRole === role && !usedGlobal.has(c.name) && !extraExclude.has(c.name)
      );
      expect(found).toBeDefined();
      return found!.name;
    };

    let firstGameBanSample = "";

    for (let g = 1; g <= 5; g += 1) {
      expect(board.gameNumber).toBe(g);
      expect(board.burnedChamps).toHaveLength((g - 1) * 10);

      // Put 2 bans on the board that are NOT picked, verifying bans do NOT burn across games
      const tempExclude = new Set<string>();
      const bBan = data.champions.find((c) => !usedGlobal.has(c.name))!.name;
      tempExclude.add(bBan);
      const rBan = data.champions.find((c) => !usedGlobal.has(c.name) && !tempExclude.has(c.name))!.name;
      tempExclude.add(rBan);
      if (g === 1) firstGameBanSample = bBan;

      const bluePicks = roles.map((role, idx) => {
        const ch = pickAvailForRole(role, tempExclude);
        usedGlobal.add(ch);
        return { ...board.bluePicks[idx], champ: ch, role };
      });
      const redPicks = roles.map((role, idx) => {
        const ch = pickAvailForRole(role, tempExclude);
        usedGlobal.add(ch);
        return { ...board.redPicks[idx], champ: ch, role };
      });

      const completedBoard: DraftBoardState = {
        ...board,
        blueBans: [bBan, null, null, null, null],
        redBans: [rBan, null, null, null, null],
        bluePicks,
        redPicks,
      };

      // Completed 10-pick board safety check
      const completedRes = runChokepointSolver(completedBoard, data);
      expect(completedRes.candidates).toHaveLength(0);
      expect(completedRes.lockedCompProfile.totalPicked).toBe(5);
      expect(completedRes.lockedRift.supportEvidenceN).toBe(0);
      expect(completedRes.lockedRift.supportScope).toBe("NONE");
      expect(Number.isFinite(completedRes.liveWinProb.c9WinPct)).toBe(true);

      if (g < 5) {
        const nextSide = g % 2 === 1 ? "R" : "B";
        const nextState = advanceLiveMatchToNextGame(series, completedBoard, data, nextSide);
        series = nextState.series;
        board = nextState.board;
        // Game 1 ban must NOT be in burnedChamps unless later picked
        if (!usedGlobal.has(firstGameBanSample)) {
          expect(board.burnedChamps).not.toContain(firstGameBanSample);
        }
        // Solver on fresh Game g+1 (up to 40 burned in Game 5) must return 3 valid Phase-1 calls
        const freshRes = runChokepointSolver(board, data);
        expect(freshRes.candidates).toHaveLength(3);
        for (const cand of freshRes.candidates) {
          expect(board.burnedChamps).not.toContain(cand.champ);
          expect(cand.draftPhase).toBe("PHASE_1");
          expect(cand.holdRisk?.kind).toBe("P2_BAN_RISK");
        }
      }
    }

    expect(board.gameNumber).toBe(5);
    expect(board.burnedChamps).toHaveLength(40);
  });

  it("stress-tests all 3 showcase series + Custom/GRID Live Matches across empty, mid-draft, and completed 10-pick boards", () => {
    // 1. All 3 showcase series across all games and steps 0 (empty), 6, 10, 14, 16, 20 (completed)
    for (const series of data.showcaseSeries) {
      for (const game of series.games) {
        const maxSteps = game.draftActions.length;
        const checkpoints = [0, 6, 10, 14, 16, maxSteps];
        for (const step of checkpoints) {
          const board = buildBoardAtDraftStep(series, game.seq, step, data);
          const res = runChokepointSolver(board, data);
          expect(Number.isFinite(res.liveWinProb.blueWinPct)).toBe(true);
          expect(Number.isFinite(res.liveWinProb.redWinPct)).toBe(true);
          expect(Number.isFinite(res.liveWinProb.c9WinPct)).toBe(true);
          expect(Number.isFinite(res.safeFloorPct)).toBe(true);
          expect(Number.isFinite(res.punishCeilingPct)).toBe(true);

          const c9Slots = board.c9Side === "B" ? board.bluePicks : board.redPicks;
          const oppSlots = board.c9Side === "B" ? board.redPicks : board.bluePicks;
          const c9OpenCount = c9Slots.filter((s) => !s.champ).length;
          const oppOpenRoles = new Set(
            oppSlots.filter((s) => !s.champ && s.role).map((s) => s.role!)
          );

          if (c9OpenCount === 0) {
            expect(res.candidates).toHaveLength(0);
            expect(res.lockedCompProfile.totalPicked).toBe(5);
          } else {
            expect(res.candidates.length).toBeGreaterThan(0);
            for (const cand of res.candidates) {
              expect(board.burnedChamps).not.toContain(cand.champ);
              expect(Number.isNaN(cand.winProbPct)).toBe(false);
              if (cand.draftPhase === "PHASE_1") {
                expect(cand.holdRisk?.kind).toBe("P2_BAN_RISK");
              } else if (cand.holdRisk) {
                expect(cand.holdRisk.kind).toBe("ENEMY_STEAL_RISK");
                expect(oppOpenRoles.has(cand.role)).toBe(true);
              }
              if (cand.duoNote) {
                const m = cand.duoNote.match(/(\d+)W-(\d+)L/);
                expect(m).not.toBeNull();
                expect(Number(m![1])).toBeGreaterThanOrEqual(Number(m![2]));
                expect(Number(m![1]) + Number(m![2])).toBeGreaterThanOrEqual(5);
              }
            }
          }

          for (const frac of res.duoFractures) {
            expect(frac.games).toBeGreaterThanOrEqual(5);
            expect(frac.wins / frac.games).toBeGreaterThanOrEqual(0.5);
          }
        }
      }
    }

    // 2. Empty & partial Custom Scrim + GRID opponent boards across Blue/Red & 15.11/16.17
    for (const opp of [CUSTOM_SCRIM_OPPONENT, "LYON", "Team Liquid Alienware"]) {
      for (const side of ["B", "R"] as const) {
        for (const patch of ["16.17", "15.11"]) {
          const { board } = createLiveMatchSeries({ opponentName: opp, c9Side: side, patch }, data);
          const res = runChokepointSolver(board, data);
          expect(res.candidates).toHaveLength(3);
          expect(res.lockedCompProfile.totalPicked).toBe(0);
          expect(res.compProfile.totalPicked).toBe(1);
          for (const cand of res.candidates) {
            expect(cand.rift.hasAtakhan).toBe(patch.startsWith("15"));
            expect(cand.draftPhase).toBe("PHASE_1");
            expect(cand.holdRisk?.kind).toBe("P2_BAN_RISK");
          }
        }
      }
    }
  });

  it("exposes all 173 Data Dragon champions on a blank Game 1 board with valid DDragon coreItems", () => {
    const { board } = createLiveMatchSeries(
      { opponentName: CUSTOM_SCRIM_OPPONENT, c9Side: "B", patch: "16.17" },
      data
    );
    const { mask } = buildFearlessAvailability(data.champions, board.burnedChamps, [], []);
    expect(data.champions.length).toBe(173);
    expect(popcount(mask)).toBe(173);

    const champsWithCoreItems = data.champions.filter((c) => (c.coreItems?.length ?? 0) > 0);
    expect(champsWithCoreItems.length).toBe(155);
    for (const c of champsWithCoreItems) {
      for (const it of c.coreItems ?? []) {
        expect(Number(it.id)).toBeGreaterThan(0);
        expect(it.name.length).toBeGreaterThan(0);
        expect(it.count).toBeGreaterThan(0);
      }
    }

    const blankRes = runChokepointSolver(board, data);
    expect(blankRes.elapsedMs).toBeLessThan(20);
    expect(blankRes.candidates).toHaveLength(3);

    const oneBanBoard: DraftBoardState = {
      ...board,
      blueBans: ["Azir", null, null, null, null],
    };
    const oneBanRes = runChokepointSolver(oneBanBoard, data);
    expect(oneBanRes.elapsedMs).toBeLessThan(20);
    expect(oneBanRes.candidates).toHaveLength(3);
    expect(oneBanRes.candidates.some((c) => c.champ === "Azir")).toBe(false);
  });

  it("projects current picks and prior burns into the next game while bans reset", () => {
    const board = makeGame4Board();
    board.burnedChamps = ["Aatrox"];
    board.blueBans = ["Olaf", "Ambessa", "Rumble", "Ornn", null];
    board.bluePicks = [...board.bluePicks];
    board.bluePicks[4] = { champ: "Gnar", role: "TOP", playerName: "Dhokla" };
    board.redPicks = [...board.redPicks];
    board.redPicks[3] = { champ: "Trundle", role: "JGL", playerName: "Blaber" };

    const opponent: TeamAggregate = {
      name: board.blueTeamName,
      games: 8,
      wins: 4,
      g12WinRate: 0.5,
      g35WinRate: 0.5,
      phase1Bans: [],
      phase2Bans: [],
      behavioralTendencies: {
        goldDeficit14: {
          trailing: { games: 0, wins: 0, winRate: null },
          ahead: { games: 0, wins: 0, winRate: null },
        },
        seriesComfort: {
          g12: { picks: 0, repeatPicks: 0, repeatRate: null },
          g35: { picks: 0, repeatPicks: 0, repeatRate: null },
          repeatRateChange: null,
        },
      },
      earlySectors: { TOP_LANE: 0, TOP_RIVER: 0, MID_LANE: 0, BOT_RIVER: 0, BOT_LANE: 0 },
      players: [
        {
          name: "Dhokla",
          role: "TOP",
          games: 8,
          pool: [
            { champ: "Aatrox", games: 4, wins: 2, p1BlindGames: 3 },
            { champ: "Gnar", games: 3, wins: 1, p1BlindGames: 2 },
            { champ: "Ornn", games: 2, wins: 1, p1BlindGames: 0 },
            { champ: "K'Sante", games: 1, wins: 0, p1BlindGames: 1 },
          ],
        },
      ],
    };

    const projection = simulateNextGamePoolSqueeze(board, opponent, data.champions);
    expect(projection?.nextGameNumber).toBe(5);
    expect(projection?.burnedChamps).toEqual(expect.arrayContaining(["Aatrox", "Gnar", "Trundle"]));
    expect(projection?.burnedChamps).not.toContain("Ornn");
    expect(projection?.roles.find((role) => role.role === "TOP")).toMatchObject({
      playerName: "Dhokla",
      comfortPicksLeft: 2,
      safeBlindsLeft: 1,
      comfortChamps: ["Ornn", "K'Sante"],
      safeBlindChamps: ["K'Sante"],
    });
    expect(projection?.roles.find((role) => role.role === "MID")).toMatchObject({
      comfortPicksLeft: null,
      safeBlindsLeft: null,
    });
    expect(simulateNextGamePoolSqueeze({ ...board, gameNumber: 5 }, opponent, data.champions)).toBeNull();
  });

  it("previews Branch B bans without mutating the board and exits with intervening edits intact", () => {
    const initialBoard = makeGame4Board();
    const ownBanKey = initialBoard.c9Side === "B" ? "blueBans" : "redBans";
    const enemyBanKey = initialBoard.c9Side === "B" ? "redBans" : "blueBans";
    const board: DraftBoardState = {
      ...initialBoard,
      [ownBanKey]: ["Olaf", "Ambessa", "Rumble", null, null],
    };
    const unavailable = new Set([
      ...board.burnedChamps,
      ...board.blueBans,
      ...board.redBans,
      ...board.bluePicks.map((pick) => pick.champ).filter((champ): champ is string => Boolean(champ)),
      ...board.redPicks.map((pick) => pick.champ).filter((champ): champ is string => Boolean(champ)),
    ]);
    const targets = data.champions
      .filter((champ) => !unavailable.has(champ.name))
      .slice(0, 2)
      .map((champ) => champ.name);
    expect(targets).toHaveLength(2);
    const before = structuredClone(board);

    const preview = applyBranchBBanPreview(board, targets);
    expect(preview[ownBanKey]).toEqual(["Olaf", "Ambessa", "Rumble", ...targets]);
    expect(preview[enemyBanKey]).toEqual(board[enemyBanKey]);
    expect(board).toEqual(before);

    const editedBans = [...board[ownBanKey]];
    editedBans[3] = "Manual Edit Test";
    const editedBoard = { ...board, [ownBanKey]: editedBans };
    const updatedPreview = applyBranchBBanPreview(editedBoard, targets);
    expect(updatedPreview[ownBanKey]).toEqual([
      "Olaf",
      "Ambessa",
      "Rumble",
      "Manual Edit Test",
      targets[0],
    ]);
    expect(applyBranchBBanPreview(editedBoard, null)).toBe(editedBoard);
    expect(editedBoard[ownBanKey]).toEqual(["Olaf", "Ambessa", "Rumble", "Manual Edit Test", null]);
  });
});
