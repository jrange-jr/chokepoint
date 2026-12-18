import type { DraftBoardState, GridAggregates, ShowcaseSeries } from "./types";
import { getNextDraftTurn, type FirstPickSide, type TeamRole, type TeamSide } from "./grid-invariants";

const ROLES: readonly TeamRole[] = ["TOP", "JGL", "MID", "BOT", "SUP"];

export const LIVE_MATCH_SERIES_ID = "live-custom-match";
export const NEW_LIVE_MATCH_OPTION = "__new_live_match__";
export const CUSTOM_SCRIM_OPPONENT = "Custom Scrim Opponent";

export interface CreateLiveMatchOptions {
  opponentName: string;
  c9Side: TeamSide;
  firstPickSide?: FirstPickSide;
  patch?: string;
}

function buildTeamRosterForLive(teamName: string, side: TeamSide, data: GridAggregates) {
  const teamAgg = data.teams.find((t) => t.name === teamName);
  const players = ROLES.map((role) => {
    const rolePlayers = teamAgg?.players.filter((p) => p.role === role) ?? [];
    const hasLatestTeamMetadata = rolePlayers.some((player) => Boolean(player.latestTeamName));
    const eligiblePlayers = hasLatestTeamMetadata
      ? rolePlayers.filter((player) => player.latestTeamName === teamName)
      : rolePlayers;
    const match = eligiblePlayers
      .sort((a, b) =>
        Number(Boolean(b.isStarter)) - Number(Boolean(a.isStarter)) ||
        (b.lastPlayedDate ?? "").localeCompare(a.lastPlayedDate ?? "") ||
        b.games - a.games
      )[0];
    return {
      name: match?.name ?? "",
      role,
      char: "",
      nw14: 0,
    };
  });
  return {
    name: teamName,
    side,
    won: false,
    players,
  };
}

function buildEmptySlotsFromRoster(
  roster: Array<{ name: string; role: TeamRole }>
): DraftBoardState["bluePicks"] {
  return ROLES.map((role, idx) => {
    const p = roster.find((x) => x.role === role) ?? roster[idx];
    return {
      champ: null,
      role,
      flex: false,
      playerName: p?.name || undefined,
    };
  });
}

/**
 * Creates a clean Game 1 Hard Fearless Live Match / Scrim series against ANY GRID team
 * or an unlisted Custom Scrim Opponent.
 */
export function createLiveMatchSeries(
  options: CreateLiveMatchOptions,
  data: GridAggregates
): { series: ShowcaseSeries; board: DraftBoardState } {
  const oppName = options.opponentName.trim() || CUSTOM_SCRIM_OPPONENT;
  const c9Name = "Cloud9 Kia";
  const c9Side = options.c9Side;
  const firstPickSide = options.firstPickSide ?? "blue";
  const patch = options.patch ?? data.meta.latestPatch ?? "16.17";

  const blueName = c9Side === "B" ? c9Name : oppName;
  const redName = c9Side === "B" ? oppName : c9Name;

  const blueTeam = buildTeamRosterForLive(blueName, "B", data);
  const redTeam = buildTeamRosterForLive(redName, "R", data);

  const game1 = {
    seq: 1,
    patch,
    duration: 0,
    firstPickSide,
    priorBurned: [] as string[],
    draftActions: [],
    teams: [blueTeam, redTeam],
  };

  const series: ShowcaseSeries = {
    seriesId: LIVE_MATCH_SERIES_ID,
    event: "Live Match / Scrim",
    stage: "Hard Fearless Bo5",
    scheduledStart: new Date().toISOString().slice(0, 10),
    teamsLabel: `${blueName} vs ${redName}`,
    games: [game1],
  };

  const board: DraftBoardState = {
    seriesId: LIVE_MATCH_SERIES_ID,
    gameNumber: 1,
    patch,
    c9Side,
    firstPickSide,
    blueTeamName: blueName,
    redTeamName: redName,
    burnedChamps: [],
    blueBans: [null, null, null, null, null],
    redBans: [null, null, null, null, null],
    bluePicks: buildEmptySlotsFromRoster(blueTeam.players),
    redPicks: buildEmptySlotsFromRoster(redTeam.players),
    activeTarget: getNextDraftTurn(
      [null, null, null, null, null],
      [null, null, null, null, null],
      buildEmptySlotsFromRoster(blueTeam.players),
      buildEmptySlotsFromRoster(redTeam.players),
      firstPickSide
    ) ?? { side: c9Side, kind: "pick", slotIndex: 0 },
  };

  return { series, board };
}

/**
 * Burns all picked champions (never bans) from Game `k` into Game `k+1`'s Hard Fearless ledger
 * (up to Game 5 / 40+ burned champions) and prepares a clean Game `k+1` board.
 */
export function advanceLiveMatchToNextGame(
  series: ShowcaseSeries,
  currentBoard: DraftBoardState,
  data: GridAggregates,
  nextC9Side?: TeamSide
): { series: ShowcaseSeries; board: DraftBoardState } {
  if (currentBoard.gameNumber >= 5) {
    return { series, board: currentBoard };
  }

  const curSeq = currentBoard.gameNumber;
  const pickedThisGame = [
    ...currentBoard.bluePicks.map((s) => s.champ),
    ...currentBoard.redPicks.map((s) => s.champ),
  ].filter((x): x is string => Boolean(x));

  const nextBurned = Array.from(new Set([...currentBoard.burnedChamps, ...pickedThisGame]));

  // Snapshot current game's picks & bans into series.games[curSeq - 1] for BurnedLedgerDrawer & history
  const completedActions: ShowcaseSeries["games"][number]["draftActions"] = [];
  for (let i = 0; i < 5; i += 1) {
    if (currentBoard.blueBans[i]) {
      completedActions.push({ side: "B", kind: "ban", characterId: currentBoard.blueBans[i]! });
    }
    if (currentBoard.redBans[i]) {
      completedActions.push({ side: "R", kind: "ban", characterId: currentBoard.redBans[i]! });
    }
  }
  for (let i = 0; i < 5; i += 1) {
    if (currentBoard.bluePicks[i]?.champ) {
      completedActions.push({
        side: "B",
        kind: "pick",
        characterId: currentBoard.bluePicks[i].champ!,
      });
    }
    if (currentBoard.redPicks[i]?.champ) {
      completedActions.push({
        side: "R",
        kind: "pick",
        characterId: currentBoard.redPicks[i].champ!,
      });
    }
  }

  const snapSidePlayers = (
    slots: DraftBoardState["bluePicks"],
    teamName: string,
    side: TeamSide
  ) => {
    const baseRoster = buildTeamRosterForLive(teamName, side, data).players;
    return slots.map((s, idx) => {
      const role = s.role ?? ROLES[idx];
      const fallbackName = baseRoster.find((p) => p.role === role)?.name ?? "";
      return {
        name: s.playerName ?? fallbackName,
        role,
        char: s.champ ?? "",
        nw14: 0,
      };
    });
  };

  const firstPickSide = currentBoard.firstPickSide ?? "blue";

  const completedGameSnapshot: ShowcaseSeries["games"][number] = {
    seq: curSeq,
    patch: currentBoard.patch,
    duration: 0,
    firstPickSide,
    priorBurned: [...currentBoard.burnedChamps],
    draftActions: completedActions,
    teams: [
      {
        name: currentBoard.blueTeamName,
        side: "B",
        won: false,
        players: snapSidePlayers(currentBoard.bluePicks, currentBoard.blueTeamName, "B"),
      },
      {
        name: currentBoard.redTeamName,
        side: "R",
        won: false,
        players: snapSidePlayers(currentBoard.redPicks, currentBoard.redTeamName, "R"),
      },
    ],
  };

  const nextSeq = curSeq + 1;
  const sideForNext = nextC9Side ?? currentBoard.c9Side;
  const c9Name =
    currentBoard.c9Side === "B" ? currentBoard.blueTeamName : currentBoard.redTeamName;
  const oppName =
    currentBoard.c9Side === "B" ? currentBoard.redTeamName : currentBoard.blueTeamName;

  const nextBlueName = sideForNext === "B" ? c9Name : oppName;
  const nextRedName = sideForNext === "B" ? oppName : c9Name;

  // Earlier-game non-truncation guard: if later games already exist, preserve them
  // and update their cumulative priorBurned rather than deleting G(curSeq+1)+.
  const laterGames = series.games
    .filter((g) => g.seq > curSeq)
    .sort((a, b) => a.seq - b.seq);

  if (laterGames.length > 0) {
    const runningBurned = [...nextBurned];
    const updatedLaterGames = laterGames.map((lg) => {
      const updatedLg: ShowcaseSeries["games"][number] = {
        ...lg,
        priorBurned: [...runningBurned],
      };
      for (const da of lg.draftActions) {
        if (da.kind === "pick" && da.characterId && !runningBurned.includes(da.characterId)) {
          runningBurned.push(da.characterId);
        }
      }
      return updatedLg;
    });
    const preservedGames = series.games
      .filter((g) => g.seq < curSeq)
      .concat([completedGameSnapshot], updatedLaterGames);
    const updatedSeries: ShowcaseSeries = {
      ...series,
      games: preservedGames,
    };
    return {
      series: updatedSeries,
      board: buildBoardFromSeries(updatedSeries, nextSeq, data),
    };
  }

  const nextBlueTeam = buildTeamRosterForLive(nextBlueName, "B", data);
  const nextRedTeam = buildTeamRosterForLive(nextRedName, "R", data);

  const nextGameObj: ShowcaseSeries["games"][number] = {
    seq: nextSeq,
    patch: currentBoard.patch,
    duration: 0,
    firstPickSide,
    priorBurned: nextBurned,
    draftActions: [],
    teams: [nextBlueTeam, nextRedTeam],
  };

  const priorGames = series.games
    .filter((g) => g.seq < curSeq)
    .concat([completedGameSnapshot, nextGameObj]);

  const updatedSeries: ShowcaseSeries = {
    ...series,
    teamsLabel: `${nextBlueName} vs ${nextRedName}`,
    games: priorGames,
  };

  const nextBlueSlots = buildEmptySlotsFromRoster(nextBlueTeam.players);
  const nextRedSlots = buildEmptySlotsFromRoster(nextRedTeam.players);

  const nextBoard: DraftBoardState = {
    seriesId: series.seriesId,
    gameNumber: nextSeq,
    patch: currentBoard.patch,
    c9Side: sideForNext,
    firstPickSide,
    blueTeamName: nextBlueName,
    redTeamName: nextRedName,
    burnedChamps: nextBurned,
    blueBans: [null, null, null, null, null],
    redBans: [null, null, null, null, null],
    bluePicks: nextBlueSlots,
    redPicks: nextRedSlots,
    activeTarget:
      getNextDraftTurn(
        [null, null, null, null, null],
        [null, null, null, null, null],
        nextBlueSlots,
        nextRedSlots,
        firstPickSide
      ) ?? { side: sideForNext, kind: "pick", slotIndex: 0 },
  };

  return { series: updatedSeries, board: nextBoard };
}

/**
 * Builds an authentic live DraftBoardState from any compiled Cloud9 Kia showcase series.
 * In Game 4 / Game 5, pauses at a decisive Phase-2 pivot (B1-B3 / R1-R3 locked + bans)
 * so the coach sees live pinch alerts, burned champions, and #1/#2/#3 calls immediately on boot.
 */
export function buildBoardFromSeries(
  series: ShowcaseSeries,
  gameNumber: number,
  data: GridAggregates,
  c9SideOverride?: TeamSide
): DraftBoardState {
  const gIdx = Math.max(0, Math.min(series.games.length - 1, gameNumber - 1));
  const game = series.games[gIdx];
  const blueTeam = game.teams.find((t) => t.side === "B") ?? game.teams[0];
  const redTeam = game.teams.find((t) => t.side === "R") ?? game.teams[1];

  const defaultC9Side: TeamSide = blueTeam.name.includes("Cloud9") ? "B" : "R";
  const c9Side = c9SideOverride ?? defaultC9Side;

  const champRoleMap = new Map<string, TeamRole>();
  for (const c of data.champions) champRoleMap.set(c.name, c.primaryRole);

  const playerRoleMap = new Map<string, { role: TeamRole; playerName: string }>();
  for (const t of game.teams) {
    for (const p of t.players) {
      if (p.char) playerRoleMap.set(p.char, { role: p.role, playerName: p.name });
    }
  }

  // Reconstruct bans and picks in draft order
  const blueBans: (string | null)[] = [null, null, null, null, null];
  const redBans: (string | null)[] = [null, null, null, null, null];
  const bluePicksRaw: Array<{ champ: string; role: TeamRole; playerName?: string }> = [];
  const redPicksRaw: Array<{ champ: string; role: TeamRole; playerName?: string }> = [];

  let bBanIdx = 0;
  let rBanIdx = 0;
  for (const da of game.draftActions) {
    if (!da.characterId) continue;
    if (da.kind === "ban") {
      if (da.side === "B" && bBanIdx < 5) blueBans[bBanIdx++] = da.characterId;
      if (da.side === "R" && rBanIdx < 5) redBans[rBanIdx++] = da.characterId;
    } else {
      const info = playerRoleMap.get(da.characterId);
      const role = info?.role ?? champRoleMap.get(da.characterId) ?? "MID";
      const entry = { champ: da.characterId, role, playerName: info?.playerName };
      if (da.side === "B") bluePicksRaw.push(entry);
      else redPicksRaw.push(entry);
    }
  }

  // For an empty live match game, keep all 5 slots open cleanly; on historical Game 4-5
  // crisis mode, hold slots 4 & 5 open so the coach sees Phase-2 Pinch + Rift immediately.
  const isLiveSeries = series.seriesId === LIVE_MATCH_SERIES_ID;
  const hasRecordedPicks = bluePicksRaw.length > 0 || redPicksRaw.length > 0;
  const isLivePivot = !isLiveSeries && game.seq >= 4;
  const openCount = isLiveSeries ? (hasRecordedPicks ? 5 : 0) : isLivePivot ? 3 : 5;

  const toSlots = (
    raw: Array<{ champ: string; role: TeamRole; playerName?: string }>,
    teamRoster: typeof blueTeam.players
  ) => {
    const lockedCount = Math.min(openCount, raw.length);
    const usedRoles = new Set(raw.slice(0, lockedCount).map((r) => r.role));
    const remRoles = ROLES.filter((r) => !usedRoles.has(r));
    const slots = Array.from({ length: 5 }, (_, i) => {
      if (i < lockedCount && raw[i]) {
        const cObj = data.champions.find((c) => c.name === raw[i].champ);
        return {
          champ: raw[i].champ,
          role: raw[i].role,
          flex: (cObj?.flexRoles.length ?? 0) > 1,
          playerName: raw[i].playerName,
        };
      }
      const fallbackRole = remRoles[i - lockedCount] ?? ROLES[i];
      const pMatch = teamRoster.find((p) => p.role === fallbackRole);
      return {
        champ: null,
        role: fallbackRole,
        flex: false,
        playerName: pMatch?.name || undefined,
      };
    });
    return slots;
  };

  const bluePicks = toSlots(bluePicksRaw, blueTeam.players);
  const redPicks = toSlots(redPicksRaw, redTeam.players);

  const firstPickSide = game.firstPickSide ?? "blue";
  const firstOpenIdx = getNextDraftTurn(blueBans, redBans, bluePicks, redPicks, firstPickSide);

  return {
    seriesId: series.seriesId,
    gameNumber: game.seq,
    patch: game.patch,
    c9Side,
    firstPickSide,
    blueTeamName: blueTeam.name,
    redTeamName: redTeam.name,
    burnedChamps: [...game.priorBurned],
    blueBans,
    redBans,
    bluePicks,
    redPicks,
    activeTarget: firstOpenIdx
      ? { side: firstOpenIdx.side, kind: firstOpenIdx.kind, slotIndex: firstOpenIdx.slotIndex }
      : { side: c9Side, kind: "pick", slotIndex: 4 },
  };
}

/**
 * Reconstructs a DraftBoardState at any exact draft action step (0..draftActions.length)
 * for the in-browser Live Draft Feed (Play / Pause / Step / Reset).
 */
export function buildBoardAtDraftStep(
  series: ShowcaseSeries,
  gameNumber: number,
  stepCount: number,
  data: GridAggregates,
  c9SideOverride?: TeamSide
): DraftBoardState {
  const gIdx = Math.max(0, Math.min(series.games.length - 1, gameNumber - 1));
  const game = series.games[gIdx];
  const blueTeam = game.teams.find((t) => t.side === "B") ?? game.teams[0];
  const redTeam = game.teams.find((t) => t.side === "R") ?? game.teams[1];

  const defaultC9Side: TeamSide = blueTeam.name.includes("Cloud9") ? "B" : "R";
  const c9Side = c9SideOverride ?? defaultC9Side;
  const firstPickSide = game.firstPickSide ?? "blue";

  const champRoleMap = new Map<string, TeamRole>();
  const champFlexMap = new Map<string, boolean>();
  for (const c of data.champions) {
    champRoleMap.set(c.name, c.primaryRole);
    champFlexMap.set(c.name, c.flexRoles.length > 1);
  }

  const playerRoleMap = new Map<string, { role: TeamRole; playerName: string }>();
  for (const t of game.teams) {
    for (const p of t.players) {
      if (p.char) playerRoleMap.set(p.char, { role: p.role, playerName: p.name });
    }
  }

  const clamped = Math.max(0, Math.min(game.draftActions.length, stepCount));
  const blueBans: (string | null)[] = [null, null, null, null, null];
  const redBans: (string | null)[] = [null, null, null, null, null];
  const bluePicksRaw: Array<{ champ: string; role: TeamRole; playerName?: string }> = [];
  const redPicksRaw: Array<{ champ: string; role: TeamRole; playerName?: string }> = [];

  let bBanIdx = 0;
  let rBanIdx = 0;
  for (let i = 0; i < clamped; i += 1) {
    const da = game.draftActions[i];
    if (!da?.characterId) continue;
    if (da.kind === "ban") {
      if (da.side === "B" && bBanIdx < 5) blueBans[bBanIdx++] = da.characterId;
      if (da.side === "R" && rBanIdx < 5) redBans[rBanIdx++] = da.characterId;
    } else {
      const info = playerRoleMap.get(da.characterId);
      const role = info?.role ?? champRoleMap.get(da.characterId) ?? "MID";
      const entry = { champ: da.characterId, role, playerName: info?.playerName };
      if (da.side === "B") bluePicksRaw.push(entry);
      else redPicksRaw.push(entry);
    }
  }

  const toSlots = (
    raw: Array<{ champ: string; role: TeamRole; playerName?: string }>,
    teamRoster: typeof blueTeam.players
  ) => {
    const usedRoles = new Set(raw.map((r) => r.role));
    const remRoles = ROLES.filter((r) => !usedRoles.has(r));
    return Array.from({ length: 5 }, (_, i) => {
      if (i < raw.length) {
        return {
          champ: raw[i].champ,
          role: raw[i].role,
          flex: champFlexMap.get(raw[i].champ) ?? false,
          playerName: raw[i].playerName,
        };
      }
      const fallbackRole = remRoles[i - raw.length] ?? ROLES[i];
      const pMatch = teamRoster.find((p) => p.role === fallbackRole);
      return {
        champ: null,
        role: fallbackRole,
        flex: false,
        playerName: pMatch?.name || undefined,
      };
    });
  };

  const bluePicks = toSlots(bluePicksRaw, blueTeam.players);
  const redPicks = toSlots(redPicksRaw, redTeam.players);

  // Determine next upcoming draft target for visual focus
  let activeTarget: DraftBoardState["activeTarget"] = {
    side: c9Side,
    kind: "pick",
    slotIndex: Math.min(
      4,
      Math.max(0, (c9Side === "B" ? bluePicks : redPicks).findIndex((s) => !s.champ))
    ),
  };
  const nextAction = game.draftActions[clamped];
  if (nextAction) {
    if (nextAction.kind === "ban") {
      activeTarget = {
        side: nextAction.side,
        kind: "ban",
        slotIndex: Math.min(4, nextAction.side === "B" ? bBanIdx : rBanIdx),
      };
    } else {
      activeTarget = {
        side: nextAction.side,
        kind: "pick",
        slotIndex: Math.min(
          4,
          nextAction.side === "B" ? bluePicksRaw.length : redPicksRaw.length
        ),
      };
    }
  }

  return {
    seriesId: series.seriesId,
    gameNumber: game.seq,
    patch: game.patch,
    c9Side,
    firstPickSide,
    blueTeamName: blueTeam.name,
    redTeamName: redTeam.name,
    burnedChamps: [...game.priorBurned],
    blueBans,
    redBans,
    bluePicks,
    redPicks,
    activeTarget,
  };
}

export {
  advanceLiveBo5Game,
  clearDraftBoardSlot,
  cloneDraftBoard,
  cloneLiveBo5Session,
  createLiveBo5Session,
  filterPickerChampions,
  filterRosterPlayersByMode,
  flipLiveBo5Side,
  LIVE_BO5_STORAGE_KEY,
  loadLiveBo5Session,
  MAX_UNDO_DEPTH,
  normalizeLiveBo5Session,
  popUndoSnapshot,
  pushUndoSnapshot,
  reconcileLiveBo5Session,
  resolveAutoAdvanceTarget,
  saveLiveBo5Session,
  selectLiveBo5Game,
  shouldIgnoreUndoShortcut,
  updateLiveBo5GameBoard,
  type DraftUndoSnapshot,
  type LiveBo5Session,
  type UnavailablePickerMatch,
  type UndoShortcutEventLike,
} from "./live-session";
