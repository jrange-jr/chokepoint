import {
  getDraftSchedule,
  getNextDraftTurn,
  type FirstPickSide,
  type NextDraftTurn,
  type TeamRole,
  type TeamSide,
} from "./grid-invariants";
import {
  advanceLiveMatchToNextGame,
  buildBoardFromSeries,
  createLiveMatchSeries,
  LIVE_MATCH_SERIES_ID,
  type CreateLiveMatchOptions,
} from "./presets";
import type {
  ChampionAggregate,
  DraftBoardState,
  DraftSlotAssignment,
  GridAggregates,
  ShowcaseGame,
  ShowcaseSeries,
  TeamPlayerProfile,
} from "./types";

export const LIVE_BO5_STORAGE_KEY = "chokepoint_live_bo5_v1";
export const MAX_UNDO_DEPTH = 50;

const ROLES: readonly TeamRole[] = ["TOP", "JGL", "MID", "BOT", "SUP"];
const ROLE_SET = new Set<TeamRole>(ROLES);

export interface LiveBo5Session {
  version: 1;
  activeSeriesSelected: boolean;
  viewingGameNumber: number;
  series: ShowcaseSeries;
  boardsByGame: Record<number, DraftBoardState>;
}

export interface DraftUndoSnapshot {
  board: DraftBoardState;
  liveSession: LiveBo5Session | null;
}

export interface UndoShortcutEventLike {
  key: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
  defaultPrevented?: boolean;
  targetTagName?: string | null;
  targetIsContentEditable?: boolean;
}

export function cloneDraftBoard(board: DraftBoardState): DraftBoardState {
  return {
    ...board,
    burnedChamps: [...board.burnedChamps],
    blueBans: [...board.blueBans],
    redBans: [...board.redBans],
    bluePicks: board.bluePicks.map((s) => ({ ...s })),
    redPicks: board.redPicks.map((s) => ({ ...s })),
    activeTarget: { ...board.activeTarget },
  };
}

export function cloneLiveBo5Session(session: LiveBo5Session): LiveBo5Session {
  const boardsByGame: Record<number, DraftBoardState> = {};
  for (const [key, b] of Object.entries(session.boardsByGame)) {
    const seq = Number(key);
    if (Number.isInteger(seq) && b) {
      boardsByGame[seq] = cloneDraftBoard(b);
    }
  }
  return {
    version: 1,
    activeSeriesSelected: session.activeSeriesSelected,
    viewingGameNumber: session.viewingGameNumber,
    series: {
      ...session.series,
      games: session.series.games.map((g) => ({
        ...g,
        priorBurned: [...g.priorBurned],
        draftActions: g.draftActions.map((da) => ({ ...da })),
        teams: g.teams.map((t) => ({
          ...t,
          players: t.players.map((p) => ({ ...p })),
        })),
      })),
    },
    boardsByGame,
  };
}

export function clearDraftBoardSlot(
  board: DraftBoardState,
  side: TeamSide,
  kind: "pick" | "ban",
  slotIndex: number
): DraftBoardState {
  if (slotIndex < 0 || slotIndex > 4) return board;
  const next = cloneDraftBoard(board);
  if (kind === "ban") {
    if (side === "B") next.blueBans[slotIndex] = null;
    else next.redBans[slotIndex] = null;
    next.activeTarget = { side, kind: "ban", slotIndex };
    return next;
  }
  if (side === "B") {
    next.bluePicks[slotIndex] = { ...next.bluePicks[slotIndex], champ: null };
  } else {
    next.redPicks[slotIndex] = { ...next.redPicks[slotIndex], champ: null };
  }
  next.activeTarget = { side, kind: "pick", slotIndex };
  return next;
}

function buildGameSnapshotFromBoard(
  board: DraftBoardState,
  priorGame: ShowcaseGame | undefined,
  data: GridAggregates
): ShowcaseGame {
  const draftActions: ShowcaseGame["draftActions"] = [];
  for (let i = 0; i < 5; i += 1) {
    if (board.blueBans[i]) {
      draftActions.push({ side: "B", kind: "ban", characterId: board.blueBans[i]! });
    }
    if (board.redBans[i]) {
      draftActions.push({ side: "R", kind: "ban", characterId: board.redBans[i]! });
    }
  }
  for (let i = 0; i < 5; i += 1) {
    if (board.bluePicks[i]?.champ) {
      draftActions.push({ side: "B", kind: "pick", characterId: board.bluePicks[i].champ! });
    }
    if (board.redPicks[i]?.champ) {
      draftActions.push({ side: "R", kind: "pick", characterId: board.redPicks[i].champ! });
    }
  }

  const snapTeamPlayers = (
    slots: readonly DraftSlotAssignment[],
    teamName: string
  ): ShowcaseGame["teams"][number]["players"] => {
    const teamAgg = data.teams.find((t) => t.name === teamName);
    return slots.map((s, idx) => {
      const role = s.role ?? ROLES[idx] ?? "MID";
      const fallbackName =
        teamAgg?.players.find((p) => p.role === role && p.isStarter)?.name ??
        teamAgg?.players.find((p) => p.role === role)?.name ??
        "";
      return {
        name: s.playerName ?? fallbackName,
        role,
        char: s.champ ?? "",
        nw14: 0,
      };
    });
  };

  const priorBlue = priorGame?.teams.find((t) => t.side === "B");
  const priorRed = priorGame?.teams.find((t) => t.side === "R");

  return {
    seq: board.gameNumber,
    patch: board.patch,
    duration: priorGame?.duration ?? 0,
    firstPickSide: board.firstPickSide ?? priorGame?.firstPickSide ?? "blue",
    priorBurned: [...board.burnedChamps],
    draftActions,
    teams: [
      {
        name: board.blueTeamName,
        side: "B",
        won: Boolean(priorBlue?.won),
        players: snapTeamPlayers(board.bluePicks, board.blueTeamName),
      },
      {
        name: board.redTeamName,
        side: "R",
        won: Boolean(priorRed?.won),
        players: snapTeamPlayers(board.redPicks, board.redTeamName),
      },
    ],
  };
}

export function reconcileLiveBo5Session(
  session: LiveBo5Session,
  data: GridAggregates
): LiveBo5Session {
  const next = cloneLiveBo5Session(session);
  const seqs = Object.keys(next.boardsByGame)
    .map(Number)
    .filter((n) => Number.isInteger(n) && n >= 1 && n <= 5)
    .sort((a, b) => a - b);

  const maxSeq = seqs.length > 0 ? seqs[seqs.length - 1] : 1;
  const cumulativeBurned: string[] = [];
  const nextGames: ShowcaseGame[] = [];

  for (let seq = 1; seq <= maxSeq; seq += 1) {
    const existingGame = next.series.games.find((g) => g.seq === seq);
    const b =
      next.boardsByGame[seq] ??
      buildBoardFromSeries(
        {
          ...next.series,
          games: nextGames.length > 0 ? nextGames : next.series.games,
        },
        seq,
        data
      );
    b.gameNumber = seq;
    b.burnedChamps = [...cumulativeBurned];
    next.boardsByGame[seq] = b;

    const snapped = buildGameSnapshotFromBoard(b, existingGame, data);
    nextGames.push(snapped);

    for (const s of [...b.bluePicks, ...b.redPicks]) {
      if (s.champ && !cumulativeBurned.includes(s.champ)) {
        cumulativeBurned.push(s.champ);
      }
    }
  }

  const clampedViewing = Math.max(1, Math.min(maxSeq, next.viewingGameNumber || 1));
  const viewedBoard = next.boardsByGame[clampedViewing] ?? next.boardsByGame[1];
  next.viewingGameNumber = clampedViewing;
  next.series = {
    ...next.series,
    seriesId: LIVE_MATCH_SERIES_ID,
    teamsLabel: viewedBoard
      ? `${viewedBoard.blueTeamName} vs ${viewedBoard.redTeamName}`
      : next.series.teamsLabel,
    games: nextGames,
  };

  return next;
}

export function createLiveBo5Session(
  options: CreateLiveMatchOptions,
  data: GridAggregates
): LiveBo5Session {
  const created = createLiveMatchSeries(options, data);
  const initial: LiveBo5Session = {
    version: 1,
    activeSeriesSelected: true,
    viewingGameNumber: 1,
    series: created.series,
    boardsByGame: {
      1: cloneDraftBoard(created.board),
    },
  };
  return reconcileLiveBo5Session(initial, data);
}

export function updateLiveBo5GameBoard(
  session: LiveBo5Session,
  board: DraftBoardState,
  data: GridAggregates
): LiveBo5Session {
  const next = cloneLiveBo5Session(session);
  next.boardsByGame[board.gameNumber] = cloneDraftBoard(board);
  next.viewingGameNumber = board.gameNumber;
  return reconcileLiveBo5Session(next, data);
}

export function selectLiveBo5Game(
  session: LiveBo5Session,
  gameNumber: number,
  data: GridAggregates
): { session: LiveBo5Session; board: DraftBoardState } {
  const reconciled = reconcileLiveBo5Session(session, data);
  const maxSeq = reconciled.series.games.length;
  const targetG = Math.max(1, Math.min(maxSeq, gameNumber));
  const nextSession: LiveBo5Session = {
    ...reconciled,
    viewingGameNumber: targetG,
    series: {
      ...reconciled.series,
      teamsLabel: `${reconciled.boardsByGame[targetG].blueTeamName} vs ${reconciled.boardsByGame[targetG].redTeamName}`,
    },
  };
  return {
    session: nextSession,
    board: cloneDraftBoard(nextSession.boardsByGame[targetG]),
  };
}

export function advanceLiveBo5Game(
  session: LiveBo5Session,
  currentBoard: DraftBoardState,
  data: GridAggregates,
  nextC9Side?: TeamSide
): { session: LiveBo5Session; board: DraftBoardState } {
  const synced = updateLiveBo5GameBoard(session, currentBoard, data);
  const latestSeq = synced.series.games.length;

  // Non-destructive guard: if viewing an earlier game when later games already exist,
  // never truncate later games — jump safely to the latest existing game instead.
  if (currentBoard.gameNumber < latestSeq) {
    return selectLiveBo5Game(synced, latestSeq, data);
  }

  if (currentBoard.gameNumber >= 5) {
    return {
      session: synced,
      board: cloneDraftBoard(synced.boardsByGame[currentBoard.gameNumber]),
    };
  }

  const advanced = advanceLiveMatchToNextGame(
    synced.series,
    synced.boardsByGame[currentBoard.gameNumber],
    data,
    nextC9Side
  );

  const nextSession = cloneLiveBo5Session(synced);
  nextSession.series = advanced.series;
  nextSession.boardsByGame[advanced.board.gameNumber] = cloneDraftBoard(advanced.board);
  nextSession.viewingGameNumber = advanced.board.gameNumber;
  const reconciled = reconcileLiveBo5Session(nextSession, data);
  return {
    session: reconciled,
    board: cloneDraftBoard(reconciled.boardsByGame[advanced.board.gameNumber]),
  };
}

export function flipLiveBo5Side(
  session: LiveBo5Session,
  currentBoard: DraftBoardState,
  targetC9Side: TeamSide,
  data: GridAggregates
): { session: LiveBo5Session; board: DraftBoardState } {
  if (currentBoard.c9Side === targetC9Side) {
    return { session, board: currentBoard };
  }

  const flipped: DraftBoardState = {
    ...cloneDraftBoard(currentBoard),
    c9Side: targetC9Side,
    blueTeamName: currentBoard.redTeamName,
    redTeamName: currentBoard.blueTeamName,
    bluePicks: currentBoard.redPicks.map((s) => ({ ...s })),
    redPicks: currentBoard.bluePicks.map((s) => ({ ...s })),
    blueBans: [...currentBoard.redBans],
    redBans: [...currentBoard.blueBans],
    activeTarget: {
      side: currentBoard.activeTarget.side === "B" ? "R" : "B",
      kind: currentBoard.activeTarget.kind,
      slotIndex: currentBoard.activeTarget.slotIndex,
    },
  };

  const nextSession = updateLiveBo5GameBoard(session, flipped, data);
  return {
    session: nextSession,
    board: cloneDraftBoard(nextSession.boardsByGame[flipped.gameNumber]),
  };
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

function buildCanonicalChampionLookup(data: GridAggregates): Map<string, string> {
  const m = new Map<string, string>();
  for (const c of data.champions) {
    m.set(c.name.trim().toLowerCase(), c.name);
    if (c.ddragonId) {
      m.set(c.ddragonId.trim().toLowerCase(), c.name);
    }
  }
  return m;
}

function validateAndCanonicalizeBoard(
  raw: unknown,
  expectedSeq: number,
  champLookup: Map<string, string>
): DraftBoardState | null {
  if (!isPlainObject(raw)) return null;
  if (raw.seriesId !== LIVE_MATCH_SERIES_ID) return null;
  if (raw.gameNumber !== expectedSeq) return null;
  if (typeof raw.patch !== "string" || !raw.patch.trim()) return null;
  if (raw.c9Side !== "B" && raw.c9Side !== "R") return null;

  let firstPickSide: FirstPickSide = "blue";
  if (raw.firstPickSide !== undefined) {
    if (raw.firstPickSide !== "blue" && raw.firstPickSide !== "red") return null;
    firstPickSide = raw.firstPickSide;
  }

  if (typeof raw.blueTeamName !== "string" || !raw.blueTeamName.trim()) return null;
  if (typeof raw.redTeamName !== "string" || !raw.redTeamName.trim()) return null;
  const blueTeamName = raw.blueTeamName.trim();
  const redTeamName = raw.redTeamName.trim();
  if (blueTeamName === redTeamName) return null;

  if (!Array.isArray(raw.burnedChamps)) return null;
  const burnedChamps: string[] = [];
  const burnedSet = new Set<string>();
  for (const item of raw.burnedChamps) {
    if (typeof item !== "string") return null;
    const canonical = champLookup.get(item.trim().toLowerCase());
    if (!canonical) return null;
    if (!burnedSet.has(canonical)) {
      burnedSet.add(canonical);
      burnedChamps.push(canonical);
    }
  }

  const validateBans = (rawBans: unknown): (string | null)[] | null => {
    if (!Array.isArray(rawBans) || rawBans.length !== 5) return null;
    const out: (string | null)[] = [];
    for (const item of rawBans) {
      if (item === null) {
        out.push(null);
      } else if (typeof item === "string") {
        const canonical = champLookup.get(item.trim().toLowerCase());
        if (!canonical) return null;
        out.push(canonical);
      } else {
        return null;
      }
    }
    return out;
  };

  const validatePicks = (rawPicks: unknown): DraftSlotAssignment[] | null => {
    if (!Array.isArray(rawPicks) || rawPicks.length !== 5) return null;
    const out: DraftSlotAssignment[] = [];
    for (const item of rawPicks) {
      if (!isPlainObject(item)) return null;
      let champ: string | null = null;
      if (item.champ !== null && item.champ !== undefined) {
        if (typeof item.champ !== "string") return null;
        const canonical = champLookup.get(item.champ.trim().toLowerCase());
        if (!canonical) return null;
        champ = canonical;
      }
      let role: TeamRole | null = null;
      if (item.role !== null && item.role !== undefined) {
        if (typeof item.role !== "string" || !ROLE_SET.has(item.role as TeamRole)) return null;
        role = item.role as TeamRole;
      }
      if (item.flex !== undefined && typeof item.flex !== "boolean") return null;
      if (item.playerName !== undefined && typeof item.playerName !== "string") return null;
      out.push({
        champ,
        role,
        ...(item.flex !== undefined ? { flex: item.flex } : {}),
        ...(typeof item.playerName === "string" && item.playerName.trim()
          ? { playerName: item.playerName.trim() }
          : {}),
      });
    }
    return out;
  };

  const blueBans = validateBans(raw.blueBans);
  const redBans = validateBans(raw.redBans);
  const bluePicks = validatePicks(raw.bluePicks);
  const redPicks = validatePicks(raw.redPicks);
  if (!blueBans || !redBans || !bluePicks || !redPicks) return null;

  // Reject duplicate champions within the same board (across bans and picks)
  const seenOnBoard = new Set<string>();
  for (const ch of [...blueBans, ...redBans]) {
    if (!ch) continue;
    if (seenOnBoard.has(ch) || burnedSet.has(ch)) return null;
    seenOnBoard.add(ch);
  }
  for (const slot of [...bluePicks, ...redPicks]) {
    if (!slot.champ) continue;
    if (seenOnBoard.has(slot.champ) || burnedSet.has(slot.champ)) return null;
    seenOnBoard.add(slot.champ);
  }

  let activeTarget: DraftBoardState["activeTarget"] =
    getNextDraftTurn(blueBans, redBans, bluePicks, redPicks, firstPickSide) ?? {
      side: raw.c9Side,
      kind: "pick",
      slotIndex: 4,
    };
  if (isPlainObject(raw.activeTarget)) {
    const tSide = raw.activeTarget.side;
    const tKind = raw.activeTarget.kind;
    const tIdx = raw.activeTarget.slotIndex;
    if (
      (tSide === "B" || tSide === "R") &&
      (tKind === "pick" || tKind === "ban") &&
      typeof tIdx === "number" &&
      Number.isInteger(tIdx) &&
      tIdx >= 0 &&
      tIdx <= 4
    ) {
      activeTarget = { side: tSide, kind: tKind, slotIndex: tIdx };
    } else {
      return null;
    }
  }

  return {
    seriesId: LIVE_MATCH_SERIES_ID,
    gameNumber: expectedSeq,
    patch: raw.patch.trim(),
    c9Side: raw.c9Side,
    firstPickSide,
    blueTeamName,
    redTeamName,
    burnedChamps,
    blueBans,
    redBans,
    bluePicks,
    redPicks,
    activeTarget,
  };
}

export function normalizeLiveBo5Session(
  raw: unknown,
  data: GridAggregates
): LiveBo5Session | null {
  if (!isPlainObject(raw)) return null;
  if (raw.version !== 1) return null;
  if (typeof raw.activeSeriesSelected !== "boolean") return null;
  if (!isPlainObject(raw.series) || raw.series.seriesId !== LIVE_MATCH_SERIES_ID) return null;
  if (!Array.isArray(raw.series.games) || raw.series.games.length < 1 || raw.series.games.length > 5) {
    return null;
  }
  const gameCount = raw.series.games.length;
  if (
    typeof raw.viewingGameNumber !== "number" ||
    !Number.isInteger(raw.viewingGameNumber) ||
    raw.viewingGameNumber < 1 ||
    raw.viewingGameNumber > gameCount
  ) {
    return null;
  }
  if (!isPlainObject(raw.boardsByGame)) return null;

  const champLookup = buildCanonicalChampionLookup(data);
  const boardsByGame: Record<number, DraftBoardState> = {};
  const seriesUsedPicks = new Set<string>();

  for (let seq = 1; seq <= gameCount; seq += 1) {
    const rawBoard = raw.boardsByGame[String(seq)] ?? raw.boardsByGame[seq as unknown as string];
    const validBoard = validateAndCanonicalizeBoard(rawBoard, seq, champLookup);
    if (!validBoard) return null;

    for (const s of [...validBoard.bluePicks, ...validBoard.redPicks]) {
      if (s.champ) {
        if (seriesUsedPicks.has(s.champ)) return null;
        seriesUsedPicks.add(s.champ);
      }
    }

    boardsByGame[seq] = validBoard;
  }

  const series: ShowcaseSeries = {
    seriesId: LIVE_MATCH_SERIES_ID,
    event: typeof raw.series.event === "string" ? raw.series.event : "Live Match / Scrim",
    stage: typeof raw.series.stage === "string" ? raw.series.stage : "Hard Fearless Bo5",
    scheduledStart:
      typeof raw.series.scheduledStart === "string"
        ? raw.series.scheduledStart
        : new Date().toISOString().slice(0, 10),
    teamsLabel:
      typeof raw.series.teamsLabel === "string"
        ? raw.series.teamsLabel
        : `${boardsByGame[raw.viewingGameNumber].blueTeamName} vs ${boardsByGame[raw.viewingGameNumber].redTeamName}`,
    games: raw.series.games.slice(0, gameCount).map((g, idx) => {
      const gObj = isPlainObject(g) ? g : {};
      return {
        seq: idx + 1,
        patch: typeof gObj.patch === "string" ? gObj.patch : boardsByGame[idx + 1].patch,
        duration: typeof gObj.duration === "number" && Number.isFinite(gObj.duration) ? gObj.duration : 0,
        firstPickSide:
          gObj.firstPickSide === "red" || gObj.firstPickSide === "blue"
            ? gObj.firstPickSide
            : boardsByGame[idx + 1].firstPickSide ?? "blue",
        priorBurned: [],
        draftActions: [],
        teams: [],
      };
    }),
  };

  return reconcileLiveBo5Session(
    {
      version: 1,
      activeSeriesSelected: raw.activeSeriesSelected,
      viewingGameNumber: raw.viewingGameNumber,
      series,
      boardsByGame,
    },
    data
  );
}

export function loadLiveBo5Session(
  data: GridAggregates,
  storage?: Pick<Storage, "getItem"> | null
): LiveBo5Session | null {
  const target =
    storage !== undefined
      ? storage
      : typeof window !== "undefined"
      ? window.localStorage
      : null;
  if (!target) return null;
  try {
    const raw = target.getItem(LIVE_BO5_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return normalizeLiveBo5Session(parsed, data);
  } catch {
    return null;
  }
}

export function saveLiveBo5Session(
  session: LiveBo5Session | null,
  data: GridAggregates,
  storage?: Pick<Storage, "setItem" | "removeItem"> | null
): void {
  const target =
    storage !== undefined
      ? storage
      : typeof window !== "undefined"
      ? window.localStorage
      : null;
  if (!target) return;
  try {
    if (!session) {
      target.removeItem(LIVE_BO5_STORAGE_KEY);
      return;
    }
    const normalized = normalizeLiveBo5Session(session, data);
    if (!normalized) return;
    target.setItem(LIVE_BO5_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function pushUndoSnapshot(
  stack: readonly DraftUndoSnapshot[],
  snapshot: DraftUndoSnapshot
): DraftUndoSnapshot[] {
  const cloned: DraftUndoSnapshot = {
    board: cloneDraftBoard(snapshot.board),
    liveSession: snapshot.liveSession ? cloneLiveBo5Session(snapshot.liveSession) : null,
  };
  const next = [...stack, cloned];
  return next.length > MAX_UNDO_DEPTH ? next.slice(next.length - MAX_UNDO_DEPTH) : next;
}

export function popUndoSnapshot(stack: readonly DraftUndoSnapshot[]): {
  snapshot: DraftUndoSnapshot | null;
  nextStack: DraftUndoSnapshot[];
} {
  if (stack.length === 0) {
    return { snapshot: null, nextStack: [] };
  }
  const snapshot = stack[stack.length - 1];
  return {
    snapshot: {
      board: cloneDraftBoard(snapshot.board),
      liveSession: snapshot.liveSession ? cloneLiveBo5Session(snapshot.liveSession) : null,
    },
    nextStack: stack.slice(0, stack.length - 1),
  };
}

export function shouldIgnoreUndoShortcut(eventLike: UndoShortcutEventLike): boolean {
  if (eventLike.defaultPrevented) return true;
  if (!(eventLike.metaKey || eventLike.ctrlKey)) return true;
  if (eventLike.shiftKey || eventLike.altKey) return true;
  if (eventLike.key.toLowerCase() !== "z") return true;
  const tag = (eventLike.targetTagName ?? "").toUpperCase();
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (eventLike.targetIsContentEditable) return true;
  return false;
}

export function resolveAutoAdvanceTarget(board: DraftBoardState): NextDraftTurn | null {
  const schedule = getDraftSchedule(board.firstPickSide ?? "blue");
  const banIdx: Record<TeamSide, number> = { B: 0, R: 0 };
  const pickOrd: Record<TeamSide, number> = { B: 0, R: 0 };
  const blueLockedCount = board.bluePicks.filter((s) => Boolean(s.champ)).length;
  const redLockedCount = board.redPicks.filter((s) => Boolean(s.champ)).length;

  for (let stepIdx = 0; stepIdx < schedule.length; stepIdx += 1) {
    const slot = schedule[stepIdx];
    if (slot.kind === "ban") {
      const idx = banIdx[slot.side]++;
      const bans = slot.side === "B" ? board.blueBans : board.redBans;
      if (!bans[idx]) {
        return { ...slot, step: stepIdx + 1, slotIndex: idx };
      }
      continue;
    }

    const ord = pickOrd[slot.side]++;
    const lockedCount = slot.side === "B" ? blueLockedCount : redLockedCount;
    if (lockedCount <= ord) {
      const picks = slot.side === "B" ? board.bluePicks : board.redPicks;
      const openSlotIdx =
        picks[ord] && !picks[ord].champ ? ord : picks.findIndex((p) => !p.champ);
      return {
        ...slot,
        step: stepIdx + 1,
        slotIndex: openSlotIdx >= 0 ? openSlotIdx : ord,
      };
    }
  }
  return null;
}

export interface UnavailablePickerMatch {
  champion: ChampionAggregate;
  reason: "BURNED" | "BANNED" | "PICKED";
}

export function filterPickerChampions(
  champions: readonly ChampionAggregate[],
  board: DraftBoardState,
  roleFilter: "ALL" | TeamRole,
  searchQuery: string
): {
  openMatches: ChampionAggregate[];
  unavailableMatches: UnavailablePickerMatch[];
} {
  const burnedSet = new Set(board.burnedChamps);
  const bannedSet = new Set([
    ...board.blueBans.filter((x): x is string => Boolean(x)),
    ...board.redBans.filter((x): x is string => Boolean(x)),
  ]);
  const pickedSet = new Set([
    ...board.bluePicks.map((p) => p.champ).filter((x): x is string => Boolean(x)),
    ...board.redPicks.map((p) => p.champ).filter((x): x is string => Boolean(x)),
  ]);

  const q = searchQuery.trim().toLowerCase();

  if (!q) {
    const openMatches = champions.filter((c) => {
      if (burnedSet.has(c.name) || bannedSet.has(c.name) || pickedSet.has(c.name)) return false;
      if (roleFilter === "ALL") return true;
      return c.primaryRole === roleFilter || c.flexRoles.includes(roleFilter);
    });
    if (roleFilter !== "ALL") {
      openMatches.sort((a, b) => {
        const aPrimary = a.primaryRole === roleFilter ? 0 : 1;
        const bPrimary = b.primaryRole === roleFilter ? 0 : 1;
        return aPrimary - bPrimary || a.idx - b.idx;
      });
    } else {
      openMatches.sort((a, b) => a.idx - b.idx);
    }
    return { openMatches, unavailableMatches: [] };
  }

  // When searching, search across ALL 173 champions regardless of the active role filter tab
  const openMatches: ChampionAggregate[] = [];
  const unavailableMatches: UnavailablePickerMatch[] = [];

  for (const c of champions) {
    if (!c.name.toLowerCase().includes(q)) continue;
    if (burnedSet.has(c.name)) {
      unavailableMatches.push({ champion: c, reason: "BURNED" });
    } else if (bannedSet.has(c.name)) {
      unavailableMatches.push({ champion: c, reason: "BANNED" });
    } else if (pickedSet.has(c.name)) {
      unavailableMatches.push({ champion: c, reason: "PICKED" });
    } else {
      openMatches.push(c);
    }
  }

  openMatches.sort((a, b) => {
    const aStarts = a.name.toLowerCase().startsWith(q) ? 0 : 1;
    const bStarts = b.name.toLowerCase().startsWith(q) ? 0 : 1;
    if (aStarts !== bStarts) return aStarts - bStarts;
    if (roleFilter !== "ALL") {
      const aRole = a.primaryRole === roleFilter ? 0 : a.flexRoles.includes(roleFilter) ? 1 : 2;
      const bRole = b.primaryRole === roleFilter ? 0 : b.flexRoles.includes(roleFilter) ? 1 : 2;
      if (aRole !== bRole) return aRole - bRole;
    }
    return a.idx - b.idx;
  });

  unavailableMatches.sort((a, b) => a.champion.idx - b.champion.idx);

  return {
    openMatches,
    unavailableMatches: unavailableMatches.slice(0, 8),
  };
}

export function filterRosterPlayersByMode(
  players: readonly TeamPlayerProfile[],
  mode: "starters" | "all"
): TeamPlayerProfile[] {
  if (mode === "all") return [...players];
  const out: TeamPlayerProfile[] = [];
  for (const role of ROLES) {
    const rolePlayers = players.filter((p) => p.role === role);
    if (rolePlayers.length === 0) continue;
    const starter =
      rolePlayers.find((p) => p.isStarter) ??
      [...rolePlayers].sort(
        (a, b) =>
          (b.lastPlayedDate ?? "").localeCompare(a.lastPlayedDate ?? "") || b.games - a.games
      )[0];
    if (starter) out.push(starter);
  }
  return out;
}
