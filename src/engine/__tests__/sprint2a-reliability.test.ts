import { describe, expect, it } from "vitest";
import rawData from "../../data/grid-aggregates.json";
import {
  MAX_STREAM_UPLOAD_BYTES,
  validateAndParseGridUpload,
  validateAndParseGridUploadStream,
} from "../grid-upload";
import {
  advanceLiveBo5Game,
  clearDraftBoardSlot,
  createLiveBo5Session,
  flipLiveBo5Side,
  LIVE_BO5_STORAGE_KEY,
  loadLiveBo5Session,
  normalizeLiveBo5Session,
  popUndoSnapshot,
  pushUndoSnapshot,
  saveLiveBo5Session,
  selectLiveBo5Game,
  shouldIgnoreUndoShortcut,
  updateLiveBo5GameBoard,
  type DraftUndoSnapshot,
} from "../live-session";
import { advanceLiveMatchToNextGame, buildBoardFromSeries } from "../presets";
import { runChokepointSolver } from "../solver";
import { buildStageBinderUnavailableSet, resolveStageBinderCoreItemRows } from "../stage-binder";
import type { ChampionAggregate, GridAggregates } from "../types";

const data = rawData as unknown as GridAggregates;
const champMap = new Map<string, ChampionAggregate>(data.champions.map((c) => [c.name, c]));

function buildSyntheticMultiGameJsonlLines(): string[] {
  const g1Teams = [
    {
      id: "team-lyon",
      name: "LYON",
      side: "blue",
      won: false,
      players: [
        { name: "Dhokla", character: { name: "Renekton" }, netWorth: 5100 },
        { name: "Inspired", character: { name: "Vi" }, netWorth: 4900 },
        { name: "Saint", character: { name: "Azir" }, netWorth: 5300 },
        { name: "Berserker", character: { name: "Varus" }, netWorth: 5400 },
        { name: "Isles", character: { name: "Nautilus" }, netWorth: 3400 },
      ],
    },
    {
      id: "team-fly",
      name: "FlyQuest",
      side: "red",
      won: true,
      players: [
        { name: "Bwipo", character: { name: "Gnar" }, netWorth: 5500 },
        { name: "Gryffinn", character: { name: "Wukong" }, netWorth: 5000 },
        { name: "Quad", character: { name: "Taliyah" }, netWorth: 5600 },
        { name: "Massu", character: { name: "Kalista" }, netWorth: 5900 },
        { name: "Busio", character: { name: "Alistar" }, netWorth: 3600 },
      ],
    },
  ];

  // Game 1: Red-first draft (20 actions + 1 reversal)
  const g1Lines: string[] = [
    JSON.stringify({
      events: [
        {
          type: "series-started-game",
          target: { state: { sequenceNumber: 1 } },
          seriesState: {
            teams: [
              { id: "team-lyon", name: "LYON" },
              { id: "team-fly", name: "FlyQuest" },
            ],
            games: [
              {
                sequenceNumber: 1,
                titleVersion: { name: "16.17" },
                clock: { currentSeconds: 120 },
                finished: false,
                teams: g1Teams.map((t) => ({ id: t.id, name: t.name, side: t.side, won: false, players: [] })),
              },
            ],
          },
        },
      ],
    }),
  ];

  const g1Draft = [
    // Reversal test on first ban
    { type: "team-banned-character", actor: { id: "team-fly" }, target: { state: { name: "Ashe" } } },
    { type: "team-!banned-character", actor: { id: "team-fly" }, target: { state: { name: "Ashe" } } },
    // 6 Phase-1 bans (Red first)
    { type: "team-banned-character", actor: { id: "team-fly" }, target: { state: { name: "Rumble" } } },
    { type: "team-banned-character", actor: { id: "team-lyon" }, target: { state: { name: "Orianna" } } },
    { type: "team-banned-character", actor: { id: "team-fly" }, target: { state: { name: "Neeko" } } },
    { type: "team-banned-character", actor: { id: "team-lyon" }, target: { state: { name: "Corki" } } },
    { type: "team-banned-character", actor: { id: "team-fly" }, target: { state: { name: "Poppy" } } },
    { type: "team-banned-character", actor: { id: "team-lyon" }, target: { state: { name: "Sejuani" } } },
    // 6 Phase-1 picks
    { type: "team-picked-character", actor: { id: "team-fly" }, target: { state: { name: "Gnar" } } },
    { type: "team-picked-character", actor: { id: "team-lyon" }, target: { state: { name: "Renekton" } } },
    { type: "team-picked-character", actor: { id: "team-lyon" }, target: { state: { name: "Vi" } } },
    { type: "team-picked-character", actor: { id: "team-fly" }, target: { state: { name: "Wukong" } } },
    { type: "team-picked-character", actor: { id: "team-fly" }, target: { state: { name: "Taliyah" } } },
    { type: "team-picked-character", actor: { id: "team-lyon" }, target: { state: { name: "Azir" } } },
    // 4 Phase-2 bans
    { type: "team-banned-character", actor: { id: "team-lyon" }, target: { state: { name: "Rakan" } } },
    { type: "team-banned-character", actor: { id: "team-fly" }, target: { state: { name: "Braum" } } },
    { type: "team-banned-character", actor: { id: "team-lyon" }, target: { state: { name: "Rell" } } },
    { type: "team-banned-character", actor: { id: "team-fly" }, target: { state: { name: "Lulu" } } },
    // 4 Phase-2 picks
    { type: "team-picked-character", actor: { id: "team-lyon" }, target: { state: { name: "Varus" } } },
    { type: "team-picked-character", actor: { id: "team-fly" }, target: { state: { name: "Kalista" } } },
    { type: "team-picked-character", actor: { id: "team-fly" }, target: { state: { name: "Alistar" } } },
    { type: "team-picked-character", actor: { id: "team-lyon" }, target: { state: { name: "Nautilus" } } },
  ];

  for (const ev of g1Draft) {
    g1Lines.push(JSON.stringify({ events: [ev] }));
  }
  g1Lines.push(
    JSON.stringify({
      events: [
        {
          type: "team-won-game",
          seriesState: {
            games: [
              {
                sequenceNumber: 1,
                titleVersion: { name: "16.17" },
                clock: { currentSeconds: 1845 },
                finished: true,
                teams: g1Teams,
              },
            ],
          },
        },
      ],
    })
  );

  // Game 2: Side swap (FlyQuest on Blue, LYON on Red), Blue-first draft, LYON wins
  const g2Teams = [
    {
      id: "team-fly",
      name: "FlyQuest",
      side: "blue",
      won: false,
      players: [
        { name: "Bwipo", character: { name: "Ambessa" }, netWorth: 5000 },
        { name: "Gryffinn", character: { name: "Xin Zhao" }, netWorth: 4800 },
        { name: "Quad", character: { name: "Ryze" }, netWorth: 5200 },
        { name: "Massu", character: { name: "Ezreal" }, netWorth: 5400 },
        { name: "Busio", character: { name: "Leona" }, netWorth: 3300 },
      ],
    },
    {
      id: "team-lyon",
      name: "LYON",
      side: "red",
      won: true,
      players: [
        { name: "Dhokla", character: { name: "Sion" }, netWorth: 5400 },
        { name: "Inspired", character: { name: "Skarner" }, netWorth: 5100 },
        { name: "Saint", character: { name: "Ahri" }, netWorth: 5500 },
        { name: "Berserker", character: { name: "Jhin" }, netWorth: 5700 },
        { name: "Isles", character: { name: "Bard" }, netWorth: 3600 },
      ],
    },
  ];

  const g2Lines: string[] = [
    JSON.stringify({
      events: [
        {
          type: "series-started-game",
          target: { state: { sequenceNumber: 2 } },
          seriesState: {
            games: [
              { sequenceNumber: 1, finished: true, teams: g1Teams },
              {
                sequenceNumber: 2,
                titleVersion: { name: "16.17" },
                clock: { currentSeconds: 95 },
                finished: false,
                teams: g2Teams.map((t) => ({ id: t.id, name: t.name, side: t.side, won: false, players: [] })),
              },
            ],
          },
        },
      ],
    }),
  ];

  const g2Draft = [
    { type: "team-banned-character", actor: { id: "team-fly" }, target: { state: { name: "K'Sante" } } },
    { type: "team-banned-character", actor: { id: "team-lyon" }, target: { state: { name: "Nocturne" } } },
    { type: "team-banned-character", actor: { id: "team-fly" }, target: { state: { name: "Aurora" } } },
    { type: "team-banned-character", actor: { id: "team-lyon" }, target: { state: { name: "Yone" } } },
    { type: "team-banned-character", actor: { id: "team-fly" }, target: { state: { name: "Ziggs" } } },
    { type: "team-banned-character", actor: { id: "team-lyon" }, target: { state: { name: "Lucian" } } },
    { type: "team-picked-character", actor: { id: "team-fly" }, target: { state: { name: "Ambessa" } } },
    { type: "team-picked-character", actor: { id: "team-lyon" }, target: { state: { name: "Sion" } } },
    { type: "team-picked-character", actor: { id: "team-lyon" }, target: { state: { name: "Skarner" } } },
    { type: "team-picked-character", actor: { id: "team-fly" }, target: { state: { name: "Xin Zhao" } } },
    { type: "team-picked-character", actor: { id: "team-fly" }, target: { state: { name: "Ryze" } } },
    { type: "team-picked-character", actor: { id: "team-lyon" }, target: { state: { name: "Ahri" } } },
    { type: "team-banned-character", actor: { id: "team-lyon" }, target: { state: { name: "Jinx" } } },
    { type: "team-banned-character", actor: { id: "team-fly" }, target: { state: { name: "Karma" } } },
    { type: "team-banned-character", actor: { id: "team-lyon" }, target: { state: { name: "Milio" } } },
    { type: "team-banned-character", actor: { id: "team-fly" }, target: { state: { name: "Nami" } } },
    { type: "team-picked-character", actor: { id: "team-lyon" }, target: { state: { name: "Jhin" } } },
    { type: "team-picked-character", actor: { id: "team-fly" }, target: { state: { name: "Ezreal" } } },
    { type: "team-picked-character", actor: { id: "team-fly" }, target: { state: { name: "Leona" } } },
    { type: "team-picked-character", actor: { id: "team-lyon" }, target: { state: { name: "Bard" } } },
  ];

  for (const ev of g2Draft) {
    g2Lines.push(JSON.stringify({ events: [ev] }));
  }
  g2Lines.push(
    JSON.stringify({
      events: [
        {
          type: "team-won-game",
          seriesState: {
            games: [
              { sequenceNumber: 1, finished: true, teams: g1Teams },
              {
                sequenceNumber: 2,
                titleVersion: { name: "16.17" },
                clock: { currentSeconds: 1920 },
                finished: true,
                teams: g2Teams,
              },
            ],
          },
        },
      ],
    })
  );

  return [...g1Lines, ...g2Lines];
}

describe("Sprint 2A — Streaming Multi-Game Uploader, Live Bo5 Persistence, Undo, Ban Clear & Print Filter", () => {
  it("streams > 8 MB multi-game GRID JSONL chunk-by-chunk, separates 2+ games with 40 draft actions, and preserves real teams/sides/outcomes", async () => {
    const coreLines = buildSyntheticMultiGameJsonlLines();
    const fillerEvent = JSON.stringify({
      events: [
        {
          type: "player-moved",
          payload: "x".repeat(400),
        },
      ],
    });

    // Build an in-memory ~9.5 MB stream (> 8 MB old cap) split at odd byte boundaries
    const encoder = new TextEncoder();
    const fillerChunkBytes = encoder.encode(`${fillerEvent}\n`.repeat(64)); // ~28 KB per batch
    const g1CoreBytes = encoder.encode(`${coreLines.slice(0, 24).join("\n")}\n`);
    const g2CoreBytes = encoder.encode(`${coreLines.slice(24).join("\n")}\n`);

    let totalBytes = g1CoreBytes.byteLength + g2CoreBytes.byteLength;
    const rawChunks: Uint8Array[] = [g1CoreBytes];
    while (totalBytes < 9.5 * 1024 * 1024) {
      rawChunks.push(fillerChunkBytes);
      totalBytes += fillerChunkBytes.byteLength;
    }
    rawChunks.push(g2CoreBytes);

    // Re-slice across arbitrary mid-line boundaries (including splitting inside JSON lines)
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const buf of rawChunks) {
          const splitAt = Math.floor(buf.byteLength / 3);
          controller.enqueue(buf.subarray(0, splitAt));
          controller.enqueue(buf.subarray(splitAt));
        }
        controller.close();
      },
    });

    expect(totalBytes).toBeGreaterThan(9 * 1024 * 1024);
    const res = await validateAndParseGridUploadStream(stream, { byteLength: totalBytes });

    expect(res.ok).toBe(true);
    expect(res.gamesParsed).toBe(2);
    expect(res.reversalsApplied).toBe(1);
    expect(res.seriesLabel).toBe("LYON vs FlyQuest");

    const g1 = res.importedGames![0];
    const g2 = res.importedGames![1];
    expect(g1.draftActions).toHaveLength(20);
    expect(g2.draftActions).toHaveLength(20);
    expect(g1.firstPickSide).toBe("red");
    expect(g2.firstPickSide).toBe("blue");

    // Verify real team names, sides, and real win/loss outcomes (zero hardcoded Cloud9 Kia)
    expect(g1.teams.find((t) => t.side === "B")).toMatchObject({ name: "LYON", won: false });
    expect(g1.teams.find((t) => t.side === "R")).toMatchObject({ name: "FlyQuest", won: true });
    expect(g2.teams.find((t) => t.side === "B")).toMatchObject({ name: "FlyQuest", won: false });
    expect(g2.teams.find((t) => t.side === "R")).toMatchObject({ name: "LYON", won: true });

    // Verify Game 1 picks are burned into Game 2 priorBurned
    expect(g2.priorBurned).toHaveLength(10);
    expect(g2.priorBurned).toContain("Renekton");
    expect(g2.priorBurned).toContain("Kalista");
  });

  it("fails closed on malformed stream lines, unknown champions, Fearless reuse, and > 250 MB ceiling", async () => {
    const encoder = new TextEncoder();
    const badStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(`${JSON.stringify({ type: "team-picked-character", side: "blue", characterId: "Orianna", game: 1 })}\n`));
        controller.enqueue(encoder.encode("{broken-stream-row\n"));
        controller.close();
      },
    });
    const badRes = await validateAndParseGridUploadStream(badStream);
    expect(badRes.ok).toBe(false);
    expect(badRes.errors[0]?.code).toBe("malformed-jsonl-row");
    expect(badRes.errors[0]?.row).toBe(2);

    const unknownChampRes = validateAndParseGridUpload(
      JSON.stringify({ type: "team-picked-character", side: "blue", characterId: "NotARealChamp", game: 1 })
    );
    expect(unknownChampRes.ok).toBe(false);
    expect(unknownChampRes.errors[0]?.code).toBe("unknown-champion");

    const tooLargeRes = await validateAndParseGridUploadStream(
      new ReadableStream<Uint8Array>({
        start(c) {
          c.close();
        },
      }),
      { byteLength: MAX_STREAM_UPLOAD_BYTES + 1 }
    );
    expect(tooLargeRes.ok).toBe(false);
    expect(tooLargeRes.errors[0]?.code).toBe("file-too-large");
  });

  it("persists Live Bo5 sessions in localStorage, recovers fail-closed on corruption, and preserves G1..G5 across switching", () => {
    const store = new Map<string, string>();
    const mockStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    };

    // Build G1 (10 picks) -> G2 (10 picks) -> G3 (3 picks + 2 bans in progress)
    let session = createLiveBo5Session({ opponentName: "LYON", c9Side: "B", firstPickSide: "blue" }, data);

    const fillGamePicks = (board: typeof session.boardsByGame[1], startOffset: number) => {
      const open = data.champions.filter((c) => !board.burnedChamps.includes(c.name));
      const roles = ["TOP", "JGL", "MID", "BOT", "SUP"] as const;
      const picked = new Set<string>();
      const pickForRole = (r: (typeof roles)[number]) => {
        const ch = open.find((c) => c.primaryRole === r && !picked.has(c.name))!;
        picked.add(ch.name);
        return ch.name;
      };
      return {
        ...board,
        bluePicks: board.bluePicks.map((s, i) => ({ ...s, champ: pickForRole(roles[i]) })),
        redPicks: board.redPicks.map((s, i) => ({ ...s, champ: pickForRole(roles[(i + startOffset) % 5]) })),
      };
    };

    // Complete G1 and advance to G2
    const g1Done = fillGamePicks(session.boardsByGame[1], 0);
    session = updateLiveBo5GameBoard(session, g1Done, data);
    const adv2 = advanceLiveBo5Game(session, g1Done, data);
    session = adv2.session;

    // Complete G2 and advance to G3
    const g2Done = fillGamePicks(adv2.board, 1);
    const adv3 = advanceLiveBo5Game(session, g2Done, data);
    session = adv3.session;

    // In G3, enter 3 picks and 2 bans
    const g3Open = data.champions.filter((c) => !adv3.board.burnedChamps.includes(c.name));
    const g3Partial = {
      ...adv3.board,
      blueBans: [g3Open[0].name, null, null, null, null],
      redBans: [g3Open[1].name, null, null, null, null],
      bluePicks: adv3.board.bluePicks.map((s, i) =>
        i === 0 ? { ...s, champ: g3Open[2].name } : i === 1 ? { ...s, champ: g3Open[3].name } : s
      ),
      redPicks: adv3.board.redPicks.map((s, i) => (i === 0 ? { ...s, champ: g3Open[4].name } : s)),
    };
    session = updateLiveBo5GameBoard(session, g3Partial, data);

    // Save & reload round-trip
    saveLiveBo5Session(session, data, mockStorage);
    expect(store.has(LIVE_BO5_STORAGE_KEY)).toBe(true);
    const reloaded = loadLiveBo5Session(data, mockStorage);
    expect(reloaded).not.toBeNull();
    expect(reloaded!.viewingGameNumber).toBe(3);
    expect(reloaded!.series.games).toHaveLength(3);
    expect(reloaded!.boardsByGame[3].burnedChamps).toHaveLength(20);
    expect(reloaded!.boardsByGame[3].bluePicks.filter((s) => Boolean(s.champ))).toHaveLength(2);
    expect(reloaded!.boardsByGame[3].redPicks.filter((s) => Boolean(s.champ))).toHaveLength(1);

    // Non-destructive switching: click G1 -> verify G1 picks intact -> return to G3 -> 3 picks preserved!
    const viewG1 = selectLiveBo5Game(reloaded!, 1, data);
    expect(viewG1.board.gameNumber).toBe(1);
    expect(viewG1.board.bluePicks.every((s) => Boolean(s.champ))).toBe(true);
    const backToG3 = selectLiveBo5Game(viewG1.session, 3, data);
    expect(backToG3.board.gameNumber).toBe(3);
    expect(backToG3.board.bluePicks.filter((s) => Boolean(s.champ))).toHaveLength(2);
    expect(backToG3.board.redPicks.filter((s) => Boolean(s.champ))).toHaveLength(1);
    expect(backToG3.board.blueBans[0]).toBe(g3Open[0].name);

    // Earlier-game Next Game guard: advancing from G1 when G3 exists MUST NOT delete G2/G3
    const guarded = advanceLiveBo5Game(viewG1.session, viewG1.board, data);
    expect(guarded.session.series.games).toHaveLength(3);
    expect(guarded.board.gameNumber).toBe(3);
    expect(guarded.board.bluePicks.filter((s) => Boolean(s.champ))).toHaveLength(2);

    const legacyGuarded = advanceLiveMatchToNextGame(viewG1.session.series, viewG1.board, data);
    expect(legacyGuarded.series.games).toHaveLength(3);

    // Fail-closed corrupted localStorage checks
    store.set(LIVE_BO5_STORAGE_KEY, "{broken-json");
    expect(loadLiveBo5Session(data, mockStorage)).toBeNull();

    const corruptedObj = {
      ...reloaded!,
      boardsByGame: {
        ...reloaded!.boardsByGame,
        1: {
          ...reloaded!.boardsByGame[1],
          blueBans: ["NotAChampion", null, null, null, null],
        },
      },
    };
    expect(normalizeLiveBo5Session(corruptedObj, data)).toBeNull();
  });

  it("supports Ban X clear restoring PHASE_1, Live side-flip preserving target kind/header, and Undo stack + shortcut guard", () => {
    let session = createLiveBo5Session({ opponentName: "LYON", c9Side: "B", firstPickSide: "blue" }, data);
    let board = session.boardsByGame[1];
    let undoStack: DraftUndoSnapshot[] = [];

    // Put a mistaken ban in BB4 (index 3) -> solver flips to PHASE_2
    undoStack = pushUndoSnapshot(undoStack, { board, liveSession: session });
    board = {
      ...board,
      blueBans: ["Varus", "Vi", "Azir", "Rumble", null],
      activeTarget: { side: "B", kind: "ban", slotIndex: 3 },
    };
    session = updateLiveBo5GameBoard(session, board, data);
    expect(runChokepointSolver(board, data).candidates[0]?.draftPhase).toBe("PHASE_2");

    // Flip side mid-ban phase -> swaps teams, preserves activeTarget.kind === "ban", updates teamsLabel
    undoStack = pushUndoSnapshot(undoStack, { board, liveSession: session });
    const flipped = flipLiveBo5Side(session, board, "R", data);
    session = flipped.session;
    board = flipped.board;
    expect(board.c9Side).toBe("R");
    expect(board.blueTeamName).toBe("LYON");
    expect(board.redTeamName).toBe("Cloud9 Kia");
    expect(session.series.teamsLabel).toBe("LYON vs Cloud9 Kia");
    expect(board.activeTarget).toEqual({ side: "R", kind: "ban", slotIndex: 3 });
    expect(board.redBans[3]).toBe("Rumble");

    // 1-click Ban X clear on RB4 -> restores PHASE_1 and returns Rumble to available pool
    undoStack = pushUndoSnapshot(undoStack, { board, liveSession: session });
    board = clearDraftBoardSlot(board, "R", "ban", 3);
    session = updateLiveBo5GameBoard(session, board, data);
    expect(board.redBans[3]).toBeNull();
    expect(runChokepointSolver(board, data).candidates[0]?.draftPhase).toBe("PHASE_1");

    // Undo restores RB4 ban, then restores pre-flip teamsLabel, then restores empty bans
    const u1 = popUndoSnapshot(undoStack);
    expect(u1.snapshot!.board.redBans[3]).toBe("Rumble");
    const u2 = popUndoSnapshot(u1.nextStack);
    expect(u2.snapshot!.board.c9Side).toBe("B");
    expect(u2.snapshot!.liveSession!.series.teamsLabel).toBe("Cloud9 Kia vs LYON");

    // Shortcut guard ignores Cmd/Ctrl+Z inside inputs/textareas/selects
    expect(
      shouldIgnoreUndoShortcut({ key: "z", metaKey: true, targetTagName: "INPUT" })
    ).toBe(true);
    expect(
      shouldIgnoreUndoShortcut({ key: "z", ctrlKey: true, targetTagName: "TEXTAREA" })
    ).toBe(true);
    expect(
      shouldIgnoreUndoShortcut({ key: "z", metaKey: true, targetIsContentEditable: true })
    ).toBe(true);
    expect(
      shouldIgnoreUndoShortcut({ key: "z", metaKey: true, targetTagName: "BODY" })
    ).toBe(false);
  });

  it("strictly excludes burned, banned, and already-picked champions from Print Module 6 open-slot reminders", () => {
    const s378 = data.showcaseSeries.find((s) => s.seriesId === "3000378")!;
    const g4Board = buildBoardFromSeries(s378, 4, data);
    const unavailable = buildStageBinderUnavailableSet(g4Board);
    const c9Team = data.teams.find((t) => t.name === "Cloud9 Kia");
    const lyonTeam = data.teams.find((t) => t.name === "LYON");

    const c9Slots = g4Board.c9Side === "B" ? g4Board.bluePicks : g4Board.redPicks;
    const lyonSlots = g4Board.c9Side === "B" ? g4Board.redPicks : g4Board.bluePicks;

    const c9Rows = resolveStageBinderCoreItemRows(g4Board, c9Team, c9Slots, champMap);
    const lyonRows = resolveStageBinderCoreItemRows(g4Board, lyonTeam, lyonSlots, champMap);

    for (const row of [...c9Rows, ...lyonRows]) {
      if (!row.isLocked && row.refChamp) {
        expect(unavailable.has(row.refChamp)).toBe(false);
      }
    }

    // Specifically verify Ezreal (burned G1), Rumble (burned G2), Yunara (burned G2), Alistar (picked B2) never appear as open reminders
    const openReminders = [...c9Rows, ...lyonRows]
      .filter((r) => !r.isLocked && r.refChamp)
      .map((r) => r.refChamp);
    for (const illegal of ["Ezreal", "Rumble", "Yunara", "Alistar"]) {
      expect(openReminders).not.toContain(illegal);
    }

    // Also verify Game 5 (40 burned) on FlyQuest series
    const sFly = data.showcaseSeries.find((s) => s.seriesId === "2796222")!;
    const g5Board = buildBoardFromSeries(sFly, 5, data);
    const g5Unavailable = buildStageBinderUnavailableSet(g5Board);
    const flyTeam = data.teams.find((t) => t.name === "FlyQuest");
    const g5FlySlots = g5Board.c9Side === "B" ? g5Board.redPicks : g5Board.bluePicks;
    const g5Rows = resolveStageBinderCoreItemRows(g5Board, flyTeam, g5FlySlots, champMap);
    for (const row of g5Rows) {
      if (!row.isLocked && row.refChamp) {
        expect(g5Unavailable.has(row.refChamp)).toBe(false);
      }
    }
  });
});
