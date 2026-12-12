import type { TeamRole, TeamSide } from "./grid-invariants";
import type { DraftBoardState, DraftSlotAssignment, GridAggregates } from "./types";

const ROLES: readonly TeamRole[] = ["TOP", "JGL", "MID", "BOT", "SUP"];

const CONSUMABLE_AND_TRINKET_IDS = new Set<number>([
  2003, // Health Potion
  2010, // Total Biscuit of Everlasting Will
  2031, // Refillable Potion
  2033, // Corrupting Potion
  2055, // Control Ward
  2138, // Elixir of Iron
  2139, // Elixir of Sorcery
  2140, // Elixir of Wrath
  3340, // Stealth Ward
  3363, // Farsight Alteration
  3364, // Oracle Lens
]);

export interface ParsedLockfile {
  processName: string;
  pid: number;
  port: number;
  password: string;
  protocol: string;
}

export interface BridgeDraftSlot {
  champ: string | null;
  role: TeamRole | null;
  playerName?: string;
  hovering?: boolean;
}

export interface BridgeDraftState {
  source: "lcu-champ-select";
  phase: string;
  localSide: TeamSide;
  blueBans: (string | null)[];
  redBans: (string | null)[];
  bluePicks: BridgeDraftSlot[];
  redPicks: BridgeDraftSlot[];
  updatedAt: string;
}

export interface BridgeLiveItem {
  id: string;
  name: string;
}

export interface BridgeLivePlayer {
  champ: string;
  summonerName: string;
  role: TeamRole | null;
  level: number;
  items: BridgeLiveItem[];
}

export interface BridgeInGameState {
  source: "live-client-2999";
  gameTimeSec: number;
  gameMode: string;
  blueTeam: BridgeLivePlayer[];
  redTeam: BridgeLivePlayer[];
  objectives: {
    dragons: number;
    barons: number;
    heralds: number;
    voidgrubs: number;
    turrets: number;
  };
  updatedAt: string;
}

export interface BridgeEventPayload {
  connected: boolean;
  lcuDetected: boolean;
  liveClientDetected: boolean;
  draft: BridgeDraftState | null;
  inGame: BridgeInGameState | null;
  timestamp: string;
}

export function normalizeRiotPosition(pos: unknown): TeamRole | null {
  if (typeof pos !== "string") return null;
  const p = pos.trim().toLowerCase();
  if (p === "top") return "TOP";
  if (p === "jungle" || p === "jgl") return "JGL";
  if (p === "middle" || p === "mid") return "MID";
  if (p === "bottom" || p === "bot" || p === "adc") return "BOT";
  if (p === "utility" || p === "support" || p === "sup") return "SUP";
  return null;
}

export function parseLcuLockfile(content: string): ParsedLockfile | null {
  if (typeof content !== "string") return null;
  const trimmed = content.trim();
  if (!trimmed) return null;
  const parts = trimmed.split(":");
  if (parts.length !== 5) return null;
  const [processName, pidStr, portStr, password, protocol] = parts;
  const pid = Number(pidStr);
  const port = Number(portStr);
  if (
    !processName ||
    !Number.isInteger(pid) ||
    pid <= 0 ||
    !Number.isInteger(port) ||
    port <= 0 ||
    port > 65535 ||
    !password ||
    (protocol !== "https" && protocol !== "http")
  ) {
    return null;
  }
  return { processName, pid, port, password, protocol };
}

interface LcuTeamPlayer {
  cellId?: number;
  team?: number;
  championId?: number;
  championPickIntent?: number;
  assignedPosition?: string;
  summonerName?: string;
  gameName?: string;
}

interface LcuAction {
  actorCellId?: number;
  championId?: number;
  completed?: boolean;
  isInProgress?: boolean;
  type?: string;
}

interface LcuSessionShape {
  timer?: { phase?: string };
  myTeam?: LcuTeamPlayer[];
  theirTeam?: LcuTeamPlayer[];
  bans?: {
    myTeamBans?: number[];
    theirTeamBans?: number[];
  };
  actions?: LcuAction[][];
}

function padFive<T>(items: T[], filler: () => T): T[] {
  const out = items.slice(0, 5);
  while (out.length < 5) out.push(filler());
  return out;
}

export function parseLcuChampSelectSession(
  session: unknown,
  champIdToName: ReadonlyMap<number, string>,
  updatedAt = new Date().toISOString()
): BridgeDraftState | null {
  if (!session || typeof session !== "object") return null;
  const s = session as LcuSessionShape;
  if (!Array.isArray(s.myTeam) && !Array.isArray(s.theirTeam)) return null;

  const myTeam = Array.isArray(s.myTeam) ? s.myTeam : [];
  const theirTeam = Array.isArray(s.theirTeam) ? s.theirTeam : [];

  const localSide: TeamSide = myTeam.some((p) => p.team === 2) ? "R" : "B";
  const oppSide: TeamSide = localSide === "B" ? "R" : "B";

  // Map cellId -> side for ban/pick action attribution
  const cellSide = new Map<number, TeamSide>();
  for (const p of myTeam) {
    if (typeof p.cellId === "number") cellSide.set(p.cellId, localSide);
  }
  for (const p of theirTeam) {
    if (typeof p.cellId === "number") cellSide.set(p.cellId, oppSide);
  }

  // Active in-progress hover map (cellId -> championId)
  const activeHoverByCell = new Map<number, number>();
  const flatActions: LcuAction[] = Array.isArray(s.actions) ? s.actions.flat() : [];

  const blueBansRaw: string[] = [];
  const redBansRaw: string[] = [];
  const pushBan = (side: TeamSide, champId: number | undefined) => {
    if (!champId || champId <= 0) return;
    const name = champIdToName.get(champId) ?? `Champ#${champId}`;
    const target = side === "B" ? blueBansRaw : redBansRaw;
    if (!target.includes(name) && target.length < 5) target.push(name);
  };

  for (const act of flatActions) {
    if (!act || typeof act !== "object") continue;
    if (act.type === "ban" && act.completed && typeof act.championId === "number") {
      const side = typeof act.actorCellId === "number" ? cellSide.get(act.actorCellId) ?? localSide : localSide;
      pushBan(side, act.championId);
    } else if (
      act.type === "pick" &&
      !act.completed &&
      act.isInProgress &&
      typeof act.actorCellId === "number" &&
      typeof act.championId === "number" &&
      act.championId > 0
    ) {
      activeHoverByCell.set(act.actorCellId, act.championId);
    }
  }

  // Also include session.bans arrays if present
  for (const id of s.bans?.myTeamBans ?? []) pushBan(localSide, id);
  for (const id of s.bans?.theirTeamBans ?? []) pushBan(oppSide, id);

  const mapTeamSlots = (team: LcuTeamPlayer[]): BridgeDraftSlot[] => {
    const mapped: BridgeDraftSlot[] = team.slice(0, 5).map((p, idx) => {
      const lockedId = typeof p.championId === "number" && p.championId > 0 ? p.championId : 0;
      const hoverId =
        lockedId === 0
          ? (typeof p.cellId === "number" ? activeHoverByCell.get(p.cellId) : undefined) ||
            (typeof p.championPickIntent === "number" && p.championPickIntent > 0
              ? p.championPickIntent
              : 0)
          : 0;
      const resolvedId = lockedId || hoverId;
      const champ = resolvedId > 0 ? champIdToName.get(resolvedId) ?? `Champ#${resolvedId}` : null;
      const role = normalizeRiotPosition(p.assignedPosition) ?? ROLES[idx] ?? null;
      const playerName = (p.gameName || p.summonerName || "").trim() || undefined;
      return {
        champ,
        role,
        playerName,
        hovering: lockedId === 0 && hoverId > 0,
      };
    });
    return padFive(mapped, () => ({ champ: null, role: null }));
  };

  const blueRaw = localSide === "B" ? myTeam : theirTeam;
  const redRaw = localSide === "B" ? theirTeam : myTeam;

  return {
    source: "lcu-champ-select",
    phase: s.timer?.phase ?? "CHAMP_SELECT",
    localSide,
    blueBans: padFive<string | null>(blueBansRaw, () => null),
    redBans: padFive<string | null>(redBansRaw, () => null),
    bluePicks: mapTeamSlots(blueRaw),
    redPicks: mapTeamSlots(redRaw),
    updatedAt,
  };
}

interface LiveClientItemShape {
  itemID?: number;
  displayName?: string;
  consumable?: boolean;
}

interface LiveClientPlayerShape {
  championName?: string;
  summonerName?: string;
  riotIdGameName?: string;
  position?: string;
  team?: string;
  level?: number;
  items?: LiveClientItemShape[];
}

interface LiveClientEventShape {
  EventName?: string;
}

interface LiveClientAllGameDataShape {
  allPlayers?: LiveClientPlayerShape[];
  gameData?: {
    gameTime?: number;
    gameMode?: string;
  };
  events?: {
    Events?: LiveClientEventShape[];
  };
}

export function parseLiveClientAllGameData(
  payload: unknown,
  updatedAt = new Date().toISOString()
): BridgeInGameState | null {
  if (!payload || typeof payload !== "object") return null;
  const d = payload as LiveClientAllGameDataShape;
  if (!Array.isArray(d.allPlayers) || !d.gameData || typeof d.gameData !== "object") {
    return null;
  }

  const blueTeam: BridgeLivePlayer[] = [];
  const redTeam: BridgeLivePlayer[] = [];

  for (const p of d.allPlayers) {
    if (!p || typeof p !== "object" || !p.championName) continue;
    const items: BridgeLiveItem[] = [];
    for (const it of p.items ?? []) {
      if (!it || typeof it.itemID !== "number" || !it.displayName) continue;
      if (it.consumable || CONSUMABLE_AND_TRINKET_IDS.has(it.itemID)) continue;
      items.push({ id: String(it.itemID), name: it.displayName });
    }
    const entry: BridgeLivePlayer = {
      champ: p.championName.trim(),
      summonerName: (p.riotIdGameName || p.summonerName || "").trim() || "Player",
      role: normalizeRiotPosition(p.position),
      level: typeof p.level === "number" ? p.level : 1,
      items,
    };
    if (p.team === "CHAOS") redTeam.push(entry);
    else blueTeam.push(entry);
  }

  const objectives = {
    dragons: 0,
    barons: 0,
    heralds: 0,
    voidgrubs: 0,
    turrets: 0,
  };
  for (const ev of d.events?.Events ?? []) {
    const name = ev?.EventName;
    if (name === "DragonKill") objectives.dragons += 1;
    else if (name === "BaronKill") objectives.barons += 1;
    else if (name === "HeraldKill") objectives.heralds += 1;
    else if (name === "HordeKill") objectives.voidgrubs += 1;
    else if (name === "TurretKilled") objectives.turrets += 1;
  }

  return {
    source: "live-client-2999",
    gameTimeSec: Math.round(Number(d.gameData.gameTime) || 0),
    gameMode: String(d.gameData.gameMode || "CLASSIC"),
    blueTeam,
    redTeam,
    objectives,
    updatedAt,
  };
}

export function applyBridgeDraftToBoard(
  prev: DraftBoardState,
  draft: BridgeDraftState,
  data: GridAggregates
): DraftBoardState {
  const champFlexMap = new Map<string, boolean>();
  const champRoleMap = new Map<string, TeamRole>();
  for (const c of data.champions) {
    champFlexMap.set(c.name, c.flexRoles.length > 1);
    champRoleMap.set(c.name, c.primaryRole);
  }

  const toDraftSlots = (
    slots: readonly BridgeDraftSlot[],
    fallbackSlots: readonly DraftSlotAssignment[]
  ): DraftSlotAssignment[] =>
    slots.map((s, idx) => {
      const lockedChamp = s.hovering ? null : s.champ;
      const role =
        s.role ??
        (lockedChamp ? champRoleMap.get(lockedChamp) : undefined) ??
        fallbackSlots[idx]?.role ??
        ROLES[idx] ??
        null;
      return {
        champ: lockedChamp,
        role,
        flex: lockedChamp ? champFlexMap.get(lockedChamp) ?? false : false,
        playerName: s.playerName ?? fallbackSlots[idx]?.playerName,
      };
    });

  const bluePicks = toDraftSlots(draft.bluePicks, prev.bluePicks);
  const redPicks = toDraftSlots(draft.redPicks, prev.redPicks);
  const sideChanged = draft.localSide !== prev.c9Side;
  const c9Picks = draft.localSide === "B" ? bluePicks : redPicks;
  const nextOpen = c9Picks.findIndex((s) => !s.champ);

  return {
    ...prev,
    c9Side: draft.localSide,
    blueTeamName: sideChanged ? prev.redTeamName : prev.blueTeamName,
    redTeamName: sideChanged ? prev.blueTeamName : prev.redTeamName,
    blueBans: [...draft.blueBans],
    redBans: [...draft.redBans],
    bluePicks,
    redPicks,
    activeTarget: {
      side: draft.localSide,
      kind: "pick",
      slotIndex: nextOpen >= 0 ? nextOpen : 4,
    },
  };
}
