import { describe, expect, it } from "vitest";
import rawData from "../../data/grid-aggregates.json";
import {
  applyBridgeDraftToBoard,
  parseLcuChampSelectSession,
  parseLcuLockfile,
  parseLiveClientAllGameData,
} from "../live-bridge";
import { buildBoardAtDraftStep, buildBoardFromSeries } from "../presets";
import type { GridAggregates } from "../types";

const data = rawData as unknown as GridAggregates;

describe("Riot LCU Champ Select & Live Client Data (2999) Bridge Parsers", () => {
  it("parses Riot LCU lockfile cleanly and rejects malformed lockfiles", () => {
    const parsed = parseLcuLockfile("LeagueClient:4812:51234:secretPass123:https");
    expect(parsed).toEqual({
      processName: "LeagueClient",
      pid: 4812,
      port: 51234,
      password: "secretPass123",
      protocol: "https",
    });

    expect(parseLcuLockfile("")).toBeNull();
    expect(parseLcuLockfile("bad:lockfile:format")).toBeNull();
    expect(parseLcuLockfile("LeagueClient:notanumber:51234:pass:https")).toBeNull();
  });

  it("parses official LCU /lol-champ-select/v1/session fixture (bans, picks, hovers, side, roles)", () => {
    const champIdMap = new Map<number, string>([
      [254, "Vi"],
      [163, "Taliyah"],
      [58, "Renekton"],
      [13, "Ryze"],
      [12, "Alistar"],
      [48, "Trundle"],
      [523, "Aphelios"],
      [412, "Thresh"],
      [2, "Olaf"],
      [147, "Seraphine"],
    ]);

    const lcuSessionFixture = {
      timer: { phase: "BAN_PICK" },
      myTeam: [
        { cellId: 5, team: 2, championId: 58, assignedPosition: "top", gameName: "Thanatos" },
        { cellId: 6, team: 2, championId: 254, assignedPosition: "jungle", gameName: "Blaber" },
        { cellId: 7, team: 2, championId: 163, assignedPosition: "middle", gameName: "Loki" },
        { cellId: 8, team: 2, championId: 0, championPickIntent: 523, assignedPosition: "bottom", gameName: "Tactical" },
        { cellId: 9, team: 2, championId: 0, assignedPosition: "utility", gameName: "Vulcan" },
      ],
      theirTeam: [
        { cellId: 0, team: 1, championId: 0, assignedPosition: "top", gameName: "Dhokla" },
        { cellId: 1, team: 1, championId: 48, assignedPosition: "jungle", gameName: "Inspired" },
        { cellId: 2, team: 1, championId: 13, assignedPosition: "middle", gameName: "Saint" },
        { cellId: 3, team: 1, championId: 0, assignedPosition: "bottom", gameName: "Berserker" },
        { cellId: 4, team: 1, championId: 12, assignedPosition: "utility", gameName: "Isles" },
      ],
      bans: {
        myTeamBans: [2],
        theirTeamBans: [147],
      },
      actions: [
        [
          { actorCellId: 0, championId: 147, completed: true, isInProgress: false, type: "ban" },
          { actorCellId: 5, championId: 2, completed: true, isInProgress: false, type: "ban" },
          { actorCellId: 9, championId: 412, completed: false, isInProgress: true, type: "pick" },
        ],
      ],
    };

    const parsed = parseLcuChampSelectSession(lcuSessionFixture, champIdMap, "2026-12-11T00:00:00Z");
    expect(parsed).not.toBeNull();
    expect(parsed!.localSide).toBe("R");
    expect(parsed!.blueBans[0]).toBe("Seraphine");
    expect(parsed!.redBans[0]).toBe("Olaf");
    expect(parsed!.bluePicks[1]).toMatchObject({ champ: "Trundle", role: "JGL", hovering: false });
    expect(parsed!.redPicks[1]).toMatchObject({ champ: "Vi", role: "JGL", hovering: false });
    expect(parsed!.redPicks[3]).toMatchObject({ champ: "Aphelios", role: "BOT", hovering: true });
    expect(parsed!.redPicks[4]).toMatchObject({ champ: "Thresh", role: "SUP", hovering: true });

    expect(parseLcuChampSelectSession(null, champIdMap)).toBeNull();
    expect(parseLcuChampSelectSession({ invalid: true }, champIdMap)).toBeNull();
  });

  it("parses official Riot Live Client Data (127.0.0.1:2999/liveclientdata/allgamedata) fixture", () => {
    const live2999Fixture = {
      gameData: {
        gameMode: "CLASSIC",
        gameTime: 1142.8,
      },
      allPlayers: [
        {
          championName: "Vi",
          riotIdGameName: "Blaber",
          position: "JUNGLE",
          team: "CHAOS",
          level: 11,
          items: [
            { itemID: 6610, displayName: "Sundered Sky", consumable: false },
            { itemID: 3071, displayName: "Black Cleaver", consumable: false },
            { itemID: 3364, displayName: "Oracle Lens", consumable: false },
            { itemID: 2055, displayName: "Control Ward", consumable: true },
          ],
        },
        {
          championName: "Ryze",
          riotIdGameName: "Saint",
          position: "MIDDLE",
          team: "ORDER",
          level: 12,
          items: [
            { itemID: 6657, displayName: "Rod of Ages", consumable: false },
            { itemID: 3340, displayName: "Stealth Ward", consumable: false },
          ],
        },
      ],
      events: {
        Events: [
          { EventName: "HordeKill" },
          { EventName: "HordeKill" },
          { EventName: "DragonKill" },
          { EventName: "TurretKilled" },
        ],
      },
    };

    const parsed = parseLiveClientAllGameData(live2999Fixture, "2026-12-11T00:00:00Z");
    expect(parsed).not.toBeNull();
    expect(parsed!.gameTimeSec).toBe(1143);
    expect(parsed!.blueTeam).toHaveLength(1);
    expect(parsed!.redTeam).toHaveLength(1);
    expect(parsed!.redTeam[0].items).toEqual([
      { id: "6610", name: "Sundered Sky" },
      { id: "3071", name: "Black Cleaver" },
    ]);
    expect(parsed!.blueTeam[0].items).toEqual([{ id: "6657", name: "Rod of Ages" }]);
    expect(parsed!.objectives).toEqual({
      dragons: 1,
      barons: 0,
      heralds: 0,
      voidgrubs: 2,
      turrets: 1,
    });

    expect(parseLiveClientAllGameData({ bad: true })).toBeNull();
  });

  it("preserves Hard Fearless burnedChamps when applying bridge draft updates and supports step-by-step replay", () => {
    const s378 = data.showcaseSeries.find((s) => s.seriesId === "3000378")!;
    const baseBoard = buildBoardFromSeries(s378, 4, data);
    expect(baseBoard.burnedChamps.length).toBe(30);

    const step0 = buildBoardAtDraftStep(s378, 4, 0, data);
    expect(step0.blueBans.every((b) => b === null)).toBe(true);
    expect(step0.bluePicks.every((p) => p.champ === null)).toBe(true);
    expect(step0.burnedChamps.length).toBe(30);

    const step6 = buildBoardAtDraftStep(s378, 4, 6, data);
    expect(step6.blueBans.filter(Boolean).length).toBe(3);
    expect(step6.redBans.filter(Boolean).length).toBe(3);
    expect(step6.bluePicks.every((p) => p.champ === null)).toBe(true);

    const step20 = buildBoardAtDraftStep(s378, 4, 20, data);
    expect(step20.bluePicks.every((p) => p.champ !== null)).toBe(true);
    expect(step20.redPicks.every((p) => p.champ !== null)).toBe(true);

    const bridged = applyBridgeDraftToBoard(
      baseBoard,
      {
        source: "lcu-champ-select",
        phase: "BAN_PICK",
        localSide: "R",
        blueBans: ["Seraphine", null, null, null, null],
        redBans: ["Olaf", null, null, null, null],
        bluePicks: [
          { champ: "Ryze", role: "MID", playerName: "Saint", hovering: false },
          { champ: null, role: "TOP" },
          { champ: null, role: "JGL" },
          { champ: null, role: "BOT" },
          { champ: null, role: "SUP" },
        ],
        redPicks: [
          { champ: "Vi", role: "JGL", playerName: "Blaber", hovering: false },
          { champ: null, role: "TOP" },
          { champ: null, role: "MID" },
          { champ: null, role: "BOT" },
          { champ: null, role: "SUP" },
        ],
        updatedAt: "2026-12-11T00:00:00Z",
      },
      data
    );
    expect(bridged.burnedChamps.length).toBe(30);
    expect(bridged.bluePicks[0].champ).toBe("Ryze");
    expect(bridged.redPicks[0].champ).toBe("Vi");
  });
});
