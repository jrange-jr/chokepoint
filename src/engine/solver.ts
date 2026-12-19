import type { TeamRole, TeamSide } from "./grid-invariants";
import { getNextDraftTurn, validateRoleLegality } from "./grid-invariants";
import { buildFearlessAvailability, cloneBitmask, clearBit, hasBit, setBit } from "./bitmask";
import { normalizeScrimOverrides } from "./scrim-overrides";
import type {
  CandidateRiskBadge,
  BanRecommendation,
  ChampionAggregate,
  CompProfileSummary,
  DraftBoardState,
  DraftSlotAssignment,
  DuoAggregate,
  DuoFracture,
  FlexRoleDistributionItem,
  GridAggregates,
  LiveDraftWinProb,
  MatchupAggregate,
  NextGamePoolSqueeze,
  OffRoleNotice,
  PinchAlert,
  RemovedCounterNote,
  RiftProjection,
  ScrimOverride,
  SectorKey,
  SolverCandidate,
  SolverResult,
  TeamAggregate,
  TeamPlayerPoolItem,
  TeamPlayerProfile,
} from "./types";

const ROLES: readonly TeamRole[] = ["TOP", "JGL", "MID", "BOT", "SUP"];
const SAFE_BLIND_ROLE_EXCLUSIONS = new Map<string, ReadonlySet<TeamRole>>([
  ["vayne", new Set(["TOP"])],
  ["zyra", new Set(["JGL"])],
]);
const KAPPA = 16; // Empirical Bayes prior strength
const HORIZON = 4; // Tactical lookahead horizon H = 4
const BEAM_B = 7; // Role-constrained admissibility sieve width b <= 7

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function ebRate(wins: number, games: number, prior = 0.5, kappa = KAPPA): number {
  return (wins + kappa * prior) / (games + kappa);
}

function recencyWeightedRecord(champion: ChampionAggregate): { wins: number; games: number } {
  if (champion.games15 === undefined || champion.games16 === undefined) {
    return { wins: champion.wins, games: champion.games };
  }
  return {
    wins: (champion.wins15 ?? 0) * 0.5 + (champion.wins16 ?? 0),
    games: champion.games15 * 0.5 + champion.games16,
  };
}

function championRate(champion: ChampionAggregate): number {
  const record = recencyWeightedRecord(champion);
  return ebRate(record.wins, record.games, 0.5, KAPPA);
}

function championReliability(champion: ChampionAggregate): number {
  const { games } = recencyWeightedRecord(champion);
  return games / (games + KAPPA);
}

function canonicalChampionKey(name: string): string {
  return name.trim().toLowerCase();
}

function getOverride(
  overrides: ReadonlyMap<string, ScrimOverride>,
  champ: string,
  role: TeamRole | null | undefined
): ScrimOverride | undefined {
  if (overrides.size === 0) return undefined;
  const key = canonicalChampionKey(champ);
  return (role ? overrides.get(`${key}|${role}`) : undefined) ?? overrides.get(`${key}|*`);
}

function overrideLogitDelta(logit: number, deltaPct: number): number {
  if (!Number.isFinite(logit) || !Number.isFinite(deltaPct) || deltaPct === 0) return 0;
  const probability = logisticWinProb(logit);
  const target = clamp(probability + deltaPct / 100, 0.001, 0.999);
  return Math.log(target / (1 - target)) - logit;
}

function logisticWinProb(logit: number): number {
  return 1 / (1 + Math.exp(-logit));
}

function formatClock(sec: number): string {
  if (!sec || sec <= 0) return "—";
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

function sectorLabel(sec: SectorKey): string {
  switch (sec) {
    case "TOP_LANE":
      return "Top Lane Priority";
    case "TOP_RIVER":
      return "Top River / Voidgrubs";
    case "MID_LANE":
      return "Mid Wave Control";
    case "BOT_RIVER":
      return "Bot River / Dragon";
    case "BOT_LANE":
      return "Bot Lane Tempo";
  }
}

function defaultSectorForRole(role: TeamRole): SectorKey {
  switch (role) {
    case "TOP":
    case "JGL":
      return "TOP_RIVER";
    case "MID":
      return "MID_LANE";
    case "BOT":
    case "SUP":
      return "BOT_RIVER";
  }
}

function topSector(sectors: Record<SectorKey, number>, role: TeamRole): SectorKey {
  const fallback = defaultSectorForRole(role);
  let total = 0;
  let best = fallback;
  let bestVal = -1;
  (Object.keys(sectors) as SectorKey[]).forEach((k) => {
    total += sectors[k];
    if (sectors[k] > bestVal) {
      bestVal = sectors[k];
      best = k;
    }
  });
  return total >= 12 ? best : fallback;
}

// Fast 32-bit deterministic Zobrist-style hash over picks + side (zero string allocations)
function zobristKey(
  c9Idx: readonly number[],
  oppIdx: readonly number[],
  ply: number,
  isC9Turn: boolean
): number {
  let h1 = (ply * 2654435761) ^ (isC9Turn ? 0x9e3779b9 : 0x85ebca6b);
  let sumA = 0;
  let xorA = 0;
  for (let i = 0; i < c9Idx.length; i += 1) {
    const v = c9Idx[i] + 1;
    sumA += v * 31;
    xorA ^= (v * 2246822519) >>> 0;
  }
  let sumB = 0;
  let xorB = 0;
  for (let i = 0; i < oppIdx.length; i += 1) {
    const v = oppIdx[i] + 1;
    sumB += v * 37;
    xorB ^= (v * 3266489917) >>> 0;
  }
  h1 = (h1 ^ sumA ^ xorA ^ ((sumB << 7) | (sumB >>> 25)) ^ xorB) >>> 0;
  return h1;
}

interface SolverIndexes {
  champByName: Map<string, ChampionAggregate>;
  champByIdx: Map<number, ChampionAggregate>;
  champsByRole: Map<TeamRole, ChampionAggregate[]>;
  duoMap: Map<string, DuoAggregate>;
  duosByPairChamp: Map<string, DuoAggregate[]>;
  matchupMap: Map<string, MatchupAggregate>;
  matchupsByRoleChamp: Map<string, MatchupAggregate[]>;
  teamByName: Map<string, TeamAggregate>;
  teamPoolByPlayerRole: Map<string, Map<string, Map<string, TeamPlayerPoolItem>>>;
  totalProGames: number;
  globalP2BanPrior: number;
}

const indexCache = new WeakMap<GridAggregates, SolverIndexes>();

function getIndexes(data: GridAggregates): SolverIndexes {
  const cached = indexCache.get(data);
  if (cached) return cached;

  const champByName = new Map<string, ChampionAggregate>();
  const champByIdx = new Map<number, ChampionAggregate>();
  const champsByRole = new Map<TeamRole, ChampionAggregate[]>();
  for (const r of ROLES) champsByRole.set(r, []);

  for (let i = 0; i < data.champions.length; i += 1) {
    const c = data.champions[i];
    champByName.set(c.name, c);
    champByIdx.set(c.idx, c);
    champsByRole.get(c.primaryRole)?.push(c);
    for (let j = 0; j < c.flexRoles.length; j += 1) {
      const fr = c.flexRoles[j];
      if (fr !== c.primaryRole) champsByRole.get(fr)?.push(c);
    }
  }

  const duoMap = new Map<string, DuoAggregate>();
  const duosByPairChamp = new Map<string, DuoAggregate[]>();
  const pushDuoIdx = (pair: string, champ: string, d: DuoAggregate) => {
    const k = `${pair}|${champ}`;
    let arr = duosByPairChamp.get(k);
    if (!arr) {
      arr = [];
      duosByPairChamp.set(k, arr);
    }
    arr.push(d);
  };
  for (let i = 0; i < data.duos.length; i += 1) {
    const d = data.duos[i];
    duoMap.set(`${d.rolePair}|${d.a}|${d.b}`, d);
    duoMap.set(`${d.rolePair}|${d.b}|${d.a}`, d);
    pushDuoIdx(d.rolePair, d.a, d);
    if (d.b !== d.a) pushDuoIdx(d.rolePair, d.b, d);
  }

  const matchupMap = new Map<string, MatchupAggregate>();
  const matchupsByRoleChamp = new Map<string, MatchupAggregate[]>();
  for (let i = 0; i < data.matchups.length; i += 1) {
    const m = data.matchups[i];
    matchupMap.set(`${m.role}|${m.a}|${m.b}`, m);
    const rk = `${m.role}|${m.a}`;
    let arr = matchupsByRoleChamp.get(rk);
    if (!arr) {
      arr = [];
      matchupsByRoleChamp.set(rk, arr);
    }
    arr.push(m);
  }

  const teamByName = new Map<string, TeamAggregate>();
  const teamPoolByPlayerRole = new Map<string, Map<string, Map<string, TeamPlayerPoolItem>>>();
  for (let i = 0; i < data.teams.length; i += 1) {
    const t = data.teams[i];
    teamByName.set(t.name, t);

    const poolLookup = new Map<string, Map<string, TeamPlayerPoolItem>>();
    for (const p of t.players) {
      const pMap = new Map<string, TeamPlayerPoolItem>();
      for (const item of p.pool) pMap.set(item.champ, item);
      poolLookup.set(p.name, pMap);

      const roleKey = `ROLE:${p.role}`;
      let rMap = poolLookup.get(roleKey);
      if (!rMap) {
        rMap = new Map<string, TeamPlayerPoolItem>();
        poolLookup.set(roleKey, rMap);
      }
      for (const item of p.pool) {
        const prev = rMap.get(item.champ);
        if (!prev) {
          rMap.set(item.champ, { ...item });
        } else {
          rMap.set(item.champ, {
            champ: item.champ,
            games: prev.games + item.games,
            wins: prev.wins + item.wins,
            p1BlindGames: prev.p1BlindGames + item.p1BlindGames,
          });
        }
      }
    }
    teamPoolByPlayerRole.set(t.name, poolLookup);
  }

  let totalOpenP2 = 0;
  let totalBannedP2 = 0;
  for (let i = 0; i < data.champions.length; i += 1) {
    totalOpenP2 += data.champions[i].openAtPhase2 ?? 0;
    totalBannedP2 += data.champions[i].bannedInPhase2 ?? 0;
  }
  const globalP2BanPrior = totalOpenP2 > 0 ? totalBannedP2 / totalOpenP2 : 0.04;

  const idx: SolverIndexes = {
    champByName,
    champByIdx,
    champsByRole,
    duoMap,
    duosByPairChamp,
    matchupMap,
    matchupsByRoleChamp,
    teamByName,
    teamPoolByPlayerRole,
    totalProGames: Math.max(1, data.meta.gamesCount),
    globalP2BanPrior,
  };
  indexCache.set(data, idx);

  // One-time bytecode warm on first dataset load so the first live draft turn avoids cold-JIT jitter
  if (data.showcaseSeries.length > 0 && data.champions.length >= 10) {
    const emptySlots: DraftSlotAssignment[] = ROLES.map((r) => ({ champ: null, role: r }));
    const warmBoard: DraftBoardState = {
      seriesId: "warm",
      gameNumber: 4,
      patch: "16.17",
      c9Side: "B",
      blueTeamName: data.teams[0]?.name ?? "Cloud9 Kia",
      redTeamName: data.teams[1]?.name ?? "LYON",
      burnedChamps: [],
      blueBans: [null, null, null, null, null],
      redBans: [null, null, null, null, null],
      bluePicks: [
        { champ: data.champions[0].name, role: data.champions[0].primaryRole },
        { champ: data.champions[1].name, role: data.champions[1].primaryRole },
        { champ: data.champions[2].name, role: data.champions[2].primaryRole },
        emptySlots[3],
        emptySlots[4],
      ],
      redPicks: [
        { champ: data.champions[3].name, role: data.champions[3].primaryRole },
        { champ: data.champions[4].name, role: data.champions[4].primaryRole },
        { champ: data.champions[5].name, role: data.champions[5].primaryRole },
        emptySlots[3],
        emptySlots[4],
      ],
      activeTarget: { side: "B", kind: "pick", slotIndex: 3 },
    };
    runChokepointSolver(warmBoard, data, []);
  }

  return idx;
}

function getPlayerPoolMap(
  idx: SolverIndexes,
  teamName: string,
  role: TeamRole | null | undefined,
  playerName?: string
): Map<string, TeamPlayerPoolItem> | undefined {
  const teamLookup = idx.teamPoolByPlayerRole.get(teamName);
  if (!teamLookup) return undefined;
  if (playerName) {
    return teamLookup.get(playerName);
  }
  if (role) return teamLookup.get(`ROLE:${role}`);
  return undefined;
}

function getPoolHit(
  idx: SolverIndexes,
  teamName: string,
  champName: string,
  role: TeamRole | null | undefined,
  playerName?: string
): TeamPlayerPoolItem | undefined {
  const m = getPlayerPoolMap(idx, teamName, role, playerName);
  return m?.get(champName);
}

function filledRoles(slots: readonly DraftSlotAssignment[]): Set<TeamRole> {
  const s = new Set<TeamRole>();
  for (const slot of slots) {
    if (slot.champ && slot.role) s.add(slot.role);
  }
  return s;
}

function openRoles(slots: readonly DraftSlotAssignment[]): TeamRole[] {
  const filled = filledRoles(slots);
  return ROLES.filter((r) => !filled.has(r));
}

export function getChampionRoleDistribution(
  champ: ChampionAggregate | undefined
): FlexRoleDistributionItem[] {
  if (!champ) return [];
  const roles =
    champ.flexRoles.length > 0
      ? [...new Set([champ.primaryRole, ...champ.flexRoles])]
      : [champ.primaryRole];
  const counts = roles.map((role) => ({
    role,
    games: champ.roleCounts[role] ?? 0,
  }));
  const total = counts.reduce((sum, item) => sum + item.games, 0);
  if (total <= 0) {
    const even = Math.floor(100 / roles.length);
    let rem = 100 - even * roles.length;
    return counts.map((item) => {
      const extra = rem > 0 ? 1 : 0;
      if (rem > 0) rem -= 1;
      return { role: item.role, games: 0, sharePct: even + extra };
    });
  }
  const raw = counts.map((item) => ({
    role: item.role,
    games: item.games,
    sharePct: Math.round((item.games / total) * 100),
  }));
  raw.sort((a, b) => b.games - a.games);
  const diff = 100 - raw.reduce((s, r) => s + r.sharePct, 0);
  if (raw.length > 0 && diff !== 0) {
    raw[0] = { ...raw[0], sharePct: Math.max(1, raw[0].sharePct + diff) };
  }
  return raw;
}

function enumerateFlexAssignments(
  slots: readonly DraftSlotAssignment[],
  idx: SolverIndexes
): TeamRole[][] {
  const lockedConcrete = new Set<TeamRole>();
  const flexIndices: number[] = [];
  const flexChoices: TeamRole[][] = [];

  for (let i = 0; i < slots.length; i += 1) {
    const s = slots[i];
    if (!s.champ) continue;
    if (s.role) {
      lockedConcrete.add(s.role);
    } else {
      const c = idx.champByName.get(s.champ);
      const eligible = c
        ? [...new Set([c.primaryRole, ...c.flexRoles])]
        : [...ROLES];
      flexIndices.push(i);
      flexChoices.push(eligible);
    }
  }

  if (flexIndices.length === 0) return [];

  const results: TeamRole[][] = [];
  const used = new Set<TeamRole>(lockedConcrete);
  const current: TeamRole[] = new Array(flexIndices.length);

  function backtrack(pos: number) {
    if (pos === flexIndices.length) {
      results.push([...current]);
      return;
    }
    const choices = flexChoices[pos];
    for (let j = 0; j < choices.length; j += 1) {
      const r = choices[j];
      if (used.has(r)) continue;
      used.add(r);
      current[pos] = r;
      backtrack(pos + 1);
      used.delete(r);
    }
  }
  backtrack(0);

  return results;
}

function feasibleOpenRolesWithIdx(
  slots: readonly DraftSlotAssignment[],
  idx: SolverIndexes
): TeamRole[] {
  const hasUnassignedFlex = slots.some((s) => Boolean(s.champ) && !s.role);
  if (!hasUnassignedFlex) return openRoles(slots);

  const assignments = enumerateFlexAssignments(slots, idx);
  if (assignments.length === 0) return openRoles(slots);

  const concreteFilled = filledRoles(slots);
  const openSet = new Set<TeamRole>();
  for (const perm of assignments) {
    const used = new Set<TeamRole>(concreteFilled);
    for (const r of perm) used.add(r);
    for (const r of ROLES) {
      if (!used.has(r)) openSet.add(r);
    }
  }
  return ROLES.filter((r) => openSet.has(r));
}

export function feasibleOpenRoles(
  slots: readonly DraftSlotAssignment[],
  data: GridAggregates
): TeamRole[] {
  return feasibleOpenRolesWithIdx(slots, getIndexes(data));
}

function resolveFlexTeamSlotsInternal(
  slots: readonly DraftSlotAssignment[],
  oppSlots: readonly DraftSlotAssignment[],
  side: TeamSide,
  teamName: string,
  oppTeamName: string,
  gameNumber: number,
  data: GridAggregates,
  idx: SolverIndexes,
  overrideMap: Map<string, ScrimOverride>
): DraftSlotAssignment[] {
  const flexIndices: number[] = [];
  for (let i = 0; i < slots.length; i += 1) {
    if (slots[i].champ && !slots[i].role) flexIndices.push(i);
  }
  if (flexIndices.length === 0) return [...slots];

  const teamObj = idx.teamByName.get(teamName);
  const starterFor = (role: TeamRole): string | undefined => {
    const p =
      teamObj?.players.find((pl) => pl.role === role && pl.isStarter) ??
      teamObj?.players.find((pl) => pl.role === role);
    return p?.name || slots.find((s) => s.role === role)?.playerName;
  };

  const assignments = enumerateFlexAssignments(slots, idx);
  if (assignments.length === 0) {
    const fallbackOpen = openRoles(slots);
    let fbIdx = 0;
    return slots.map((s) => {
      if (s.champ && !s.role) {
        const c = idx.champByName.get(s.champ);
        const role = fallbackOpen[fbIdx++] ?? c?.primaryRole ?? "MID";
        return { ...s, role, playerName: s.playerName ?? starterFor(role) };
      }
      return s;
    });
  }

  let bestSlots: DraftSlotAssignment[] = [...slots];
  let bestProb = -Infinity;

  for (const perm of assignments) {
    const used = new Set<TeamRole>(filledRoles(slots));
    for (const r of perm) used.add(r);
    const remainingOpen = ROLES.filter((r) => !used.has(r));
    let remIdx = 0;
    let flexCursor = 0;

    const candidateSlots = slots.map((s) => {
      if (s.champ && !s.role) {
        const assignedRole = perm[flexCursor++];
        return {
          ...s,
          role: assignedRole,
          playerName: starterFor(assignedRole),
        };
      }
      if (!s.champ) {
        const openRole = remainingOpen[remIdx++] ?? s.role ?? "MID";
        return {
          ...s,
          role: openRole,
          playerName: starterFor(openRole),
        };
      }
      return s;
    });

    const ev = evaluateBoard(
      candidateSlots,
      oppSlots,
      side,
      teamName,
      oppTeamName,
      gameNumber,
      data,
      idx,
      overrideMap
    );
    if (ev.prob > bestProb) {
      bestProb = ev.prob;
      bestSlots = candidateSlots;
    }
  }

  return bestSlots;
}

export function resolveFlexTeamSlots(
  slots: readonly DraftSlotAssignment[],
  oppSlots: readonly DraftSlotAssignment[],
  side: TeamSide,
  teamName: string,
  oppTeamName: string,
  gameNumber: number,
  data: GridAggregates,
  scrimOverrides: readonly ScrimOverride[] = []
): DraftSlotAssignment[] {
  const idx = getIndexes(data);
  const overrideMap = new Map<string, ScrimOverride>();
  for (const ov of normalizeScrimOverrides(scrimOverrides, data.champions)) {
    overrideMap.set(`${canonicalChampionKey(ov.champ)}|${ov.role ?? "*"}`, ov);
  }
  return resolveFlexTeamSlotsInternal(
    slots,
    oppSlots,
    side,
    teamName,
    oppTeamName,
    gameNumber,
    data,
    idx,
    overrideMap
  );
}

function isStrictRoleEligible(
  c: ChampionAggregate,
  role: TeamRole,
  oppPlayerGames: number
): boolean {
  const roleCount = c.roleCounts[role] ?? 0;
  if (c.games === 0) return c.primaryRole === role || c.flexRoles.includes(role);
  const share = roleCount / c.games;
  if (c.primaryRole === role) return true;
  return c.flexRoles.includes(role) && roleCount >= 4 && share >= 0.15 && (oppPlayerGames === 0 || oppPlayerGames >= 4);
}

function isSafeBlindChampion(champion: ChampionAggregate, role: TeamRole): boolean {
  const blindRecord = champion.p1BlindByRole?.[role];
  return Boolean(
    !SAFE_BLIND_ROLE_EXCLUSIONS.get(canonicalChampionKey(champion.name))?.has(role) &&
    champion.primaryRole === role &&
    champion.roleCounts[role] >= 12 &&
    blindRecord &&
    blindRecord.games >= 6 &&
    Number.isFinite(blindRecord.wins) &&
    Number.isFinite(blindRecord.games)
  );
}

export { isSafeBlindChampion as isSafeBlindPick };

function playerComfortTerm(poolHit: TeamPlayerPoolItem | undefined): number {
  if (!poolHit || poolHit.games <= 0) return 0;
  const vol = Math.min(0.055, Math.log1p(poolHit.games) * 0.022);
  const wrDelta = (ebRate(poolHit.wins, poolHit.games, 0.5, 6) - 0.5) * 0.18;
  return vol + wrDelta;
}

/**
 * 5-Axis Structural Archetype Rollout:
 * Ensures unseen Game 4-5 pairs still get smooth, bounded structural synergy/balance
 * without ever returning NaN or Infinity.
 */
function structuralCompScore(champs: readonly ChampionAggregate[]): number {
  if (champs.length === 0) return 0;
  let a0 = 0;
  let a1 = 0;
  let a2 = 0;
  let a3 = 0;
  let a4 = 0;
  for (let i = 0; i < champs.length; i += 1) {
    const ar = champs[i].archetype5;
    a0 += (ar[0] ?? 0.5) - 0.5;
    a1 += (ar[1] ?? 0.5) - 0.5;
    a2 += (ar[2] ?? 0.5) - 0.5;
    a3 += (ar[3] ?? 0.5) - 0.5;
    a4 += (ar[4] ?? 0.5) - 0.5;
  }
  return clamp((a0 * 1.4 + a1 * 1.3 + a2 * 1.2 + a3 * 1.25 + a4 * 1.2) / 5, -0.22, 0.22);
}

export function computeCompProfile(
  slots: readonly DraftSlotAssignment[],
  idx: SolverIndexes
): CompProfileSummary {
  let adCount = 0;
  let apCount = 0;
  let mixedCount = 0;
  let frontlineCount = 0;
  let totalPicked = 0;

  for (const s of slots) {
    if (!s.champ) continue;
    const c = idx.champByName.get(s.champ);
    if (!c) continue;
    totalPicked += 1;
    const dt =
      c.damageType ??
      (c.primaryRole === "MID" ? "AP" : c.primaryRole === "BOT" ? "AD" : "MIXED");
    if (dt === "AD") adCount += 1;
    else if (dt === "AP") apCount += 1;
    else mixedCount += 1;
    if (c.isFrontline ?? (c.primaryRole === "TOP" || c.primaryRole === "SUP")) {
      frontlineCount += 1;
    }
  }

  let warning: string | null = null;
  if (totalPicked >= 3 && adCount >= 3 && apCount === 0) {
    warning = "Heavy AD (0 AP threats)";
  } else if (totalPicked >= 3 && apCount >= 3 && adCount === 0) {
    warning = "Heavy AP (0 AD threats)";
  } else if (totalPicked >= 3 && frontlineCount === 0) {
    warning = "No Frontline / Engage yet";
  }

  return { adCount, apCount, mixedCount, frontlineCount, totalPicked, warning };
}

/**
 * Non-blocking Off-Role Pick Reminder (< 5% historical GRID share in assigned slot role).
 */
export function detectOffRolePick(
  slot: DraftSlotAssignment,
  teamPicks: readonly DraftSlotAssignment[],
  champ: ChampionAggregate | undefined
): OffRoleNotice | null {
  if (!slot.champ || !slot.role || !champ || champ.games <= 0) return null;
  const assignedCount = champ.roleCounts[slot.role] ?? 0;
  const assignedShare = assignedCount / champ.games;
  if (assignedShare >= 0.05 || champ.primaryRole === slot.role) return null;

  const primaryRole = champ.primaryRole;
  const primaryCount = champ.roleCounts[primaryRole] ?? 0;
  const assignedSharePct = Math.round(assignedShare * 100);
  const primarySharePct = Math.round((primaryCount / champ.games) * 100);

  const openPrimaryIdx = teamPicks.findIndex((s) => s.role === primaryRole && !s.champ);
  const moveTargetSlotIndex = openPrimaryIdx >= 0 ? openPrimaryIdx : null;
  const swapTargetIdx =
    moveTargetSlotIndex === null
      ? teamPicks.findIndex((s, idx) => s.role === primaryRole && Boolean(s.champ) && teamPicks[idx] !== slot)
      : -1;
  const swapTargetSlotIndex = swapTargetIdx >= 0 ? swapTargetIdx : null;

  return {
    champ: slot.champ,
    assignedRole: slot.role,
    assignedSharePct,
    primaryRole,
    primarySharePct,
    moveTargetSlotIndex,
    swapTargetSlotIndex,
    label: `Off-role · ${assignedSharePct}% ${slot.role} in GRID (${primaryRole} ${primarySharePct}%)`,
  };
}

/**
 * Holds a Phase-1 multi-role flex pick in an unassigned FLEX state (`role: null`).
 */
export function holdPickAsUnassignedFlex(
  teamPicks: readonly DraftSlotAssignment[],
  slotIndex: number,
  champ: ChampionAggregate | undefined
): DraftSlotAssignment[] {
  const slot = teamPicks[slotIndex];
  if (!slot?.champ || !champ || champ.flexRoles.length <= 1) return [...teamPicks];
  return teamPicks.map((s, idx) =>
    idx === slotIndex
      ? {
          ...s,
          role: null,
          flex: true,
          playerName: undefined,
        }
      : s
  );
}

/**
 * Assigns a locked pick (or swaps two occupied lanes) to `targetRole` in 1 click,
 * maintaining a valid 5-role lane structure across the team's 5 slots.
 */
export function assignOrSwapPickRole(
  teamPicks: readonly DraftSlotAssignment[],
  fromSlotIndex: number,
  targetRole: TeamRole,
  teamPlayers: readonly TeamPlayerProfile[] = []
): DraftSlotAssignment[] {
  const fromSlot = teamPicks[fromSlotIndex];
  if (!fromSlot?.champ) return [...teamPicks];

  const starterFor = (role: TeamRole): string | undefined => {
    const match =
      teamPlayers.find((p) => p.role === role && p.isStarter) ??
      teamPlayers.find((p) => p.role === role);
    if (match?.name) return match.name;
    return teamPicks.find((s) => s.role === role)?.playerName;
  };

  if (fromSlot.role === targetRole) return [...teamPicks];

  const targetIdx = teamPicks.findIndex(
    (s, idx) => idx !== fromSlotIndex && s.role === targetRole
  );
  const otherRoles = new Set(
    teamPicks
      .filter((_, idx) => idx !== fromSlotIndex)
      .map((s) => s.role)
      .filter((r): r is TeamRole => Boolean(r))
  );
  const freedRole =
    fromSlot.role ?? ROLES.find((r) => !otherRoles.has(r)) ?? "MID";

  if (targetIdx < 0) {
    return teamPicks.map((s, idx) =>
      idx === fromSlotIndex
        ? {
            ...s,
            role: targetRole,
            playerName: starterFor(targetRole) ?? s.playerName,
          }
        : s
    );
  }

  const targetSlot = teamPicks[targetIdx];

  // Case 1: Target lane is occupied -> 1-click Swap ↔ <ROLE>
  if (targetSlot.champ) {
    if (fromSlot.role !== null) {
      return teamPicks.map((s, idx) => {
        if (idx === fromSlotIndex) {
          return {
            ...s,
            champ: targetSlot.champ,
            flex: targetSlot.flex,
          };
        }
        if (idx === targetIdx) {
          return {
            ...s,
            champ: fromSlot.champ,
            flex: fromSlot.flex,
          };
        }
        return s;
      });
    }
    return teamPicks.map((s, idx) => {
      if (idx === fromSlotIndex) {
        return {
          ...s,
          role: targetRole,
          playerName: starterFor(targetRole),
        };
      }
      if (idx === targetIdx) {
        return {
          ...s,
          role: freedRole,
          playerName: starterFor(freedRole),
        };
      }
      return s;
    });
  }

  // Case 2: Target lane is empty -> Commit unassigned FLEX in-place or Move committed pick
  if (fromSlot.role === null) {
    return teamPicks.map((s, idx) => {
      if (idx === fromSlotIndex) {
        return {
          ...s,
          role: targetRole,
          playerName: starterFor(targetRole),
        };
      }
      if (idx === targetIdx) {
        return {
          ...s,
          champ: null,
          role: freedRole,
          flex: false,
          playerName: starterFor(freedRole),
        };
      }
      return s;
    });
  }

  return teamPicks.map((s, idx) => {
    if (idx === targetIdx) {
      return {
        ...s,
        champ: fromSlot.champ,
        role: targetRole,
        flex: fromSlot.flex,
      };
    }
    if (idx === fromSlotIndex) {
      return {
        ...s,
        champ: null,
      };
    }
    return s;
  });
}

/**
 * Moves an off-role champion into that team's open primary-role slot in 1 click.
 */
export function moveOffRolePickToPrimary(
  teamPicks: readonly DraftSlotAssignment[],
  fromSlotIndex: number,
  champ: ChampionAggregate | undefined
): DraftSlotAssignment[] {
  const slot = teamPicks[fromSlotIndex];
  if (!slot) return [...teamPicks];
  const notice = detectOffRolePick(slot, teamPicks, champ);
  if (!notice || notice.moveTargetSlotIndex === null) return [...teamPicks];
  const toIdx = notice.moveTargetSlotIndex;
  return teamPicks.map((s, idx) => {
    if (idx === toIdx) {
      return {
        ...s,
        champ: slot.champ,
        role: notice.primaryRole,
        flex: slot.flex,
      };
    }
    if (idx === fromSlotIndex) {
      return {
        ...s,
        champ: null,
      };
    }
    return s;
  });
}

function isPositiveDuoSynergy(
  d: DuoAggregate,
  champA: ChampionAggregate | undefined,
  champB: ChampionAggregate | undefined
): boolean {
  if (d.games < 5) return false;
  const rawWr = d.wins / d.games;
  if (rawWr < 0.5) return false;
  const baseA = champA ? ebRate(champA.wins, champA.games, 0.5, KAPPA) : 0.5;
  const baseB = champB ? ebRate(champB.wins, champB.games, 0.5, KAPPA) : 0.5;
  const baselineWr = (baseA + baseB) / 2;
  return rawWr > baselineWr;
}

function countRemovedCounters(
  champName: string,
  role: TeamRole,
  burnedSet: ReadonlySet<string>,
  bansSet: ReadonlySet<string>,
  idx: SolverIndexes
): number {
  const list = idx.matchupsByRoleChamp.get(`${role}|${champName}`);
  if (!list) return 0;
  let cnt = 0;
  for (let i = 0; i < list.length; i += 1) {
    const m = list[i];
    if (m.games < 4) continue;
    if ((m.wins + 5) / (m.games + 10) >= 0.46) continue;
    if (burnedSet.has(m.b) || bansSet.has(m.b)) cnt += 1;
  }
  return cnt;
}

function detectRemovedCounters(
  champName: string,
  role: TeamRole,
  burnedSet: ReadonlySet<string>,
  bansSet: ReadonlySet<string>,
  idx: SolverIndexes
): RemovedCounterNote[] {
  const list = idx.matchupsByRoleChamp.get(`${role}|${champName}`) ?? [];
  const removed: RemovedCounterNote[] = [];
  for (let i = 0; i < list.length; i += 1) {
    const m = list[i];
    if (m.games < 4) continue;
    const wr = ebRate(m.wins, m.games, 0.5, 10);
    if (wr >= 0.46) continue;
    if (burnedSet.has(m.b)) {
      removed.push({
        counter: m.b,
        games: m.games,
        losses: m.games - m.wins,
        reason: "burned",
      });
    } else if (bansSet.has(m.b)) {
      removed.push({
        counter: m.b,
        games: m.games,
        losses: m.games - m.wins,
        reason: "banned",
      });
    }
  }
  removed.sort((a, b) => b.games - a.games);
  return removed.slice(0, 2);
}

function countOpenRoleOptions(
  role: TeamRole,
  teamName: string,
  availMask: Uint32Array,
  idx: SolverIndexes,
  playerName?: string
): number {
  const poolMap = getPlayerPoolMap(idx, teamName, role, playerName);
  if (playerName && !poolMap) return 0;
  let safeCount = 0;
  const roleChamps = idx.champsByRole.get(role) ?? [];
  for (const champion of roleChamps) {
    if (!hasBit(availMask, champion.idx) || !isSafeBlindChampion(champion, role)) continue;
    if (playerName && (poolMap?.get(champion.name)?.games ?? 0) < 1) continue;
    safeCount += 1;
  }
  return Math.min(safeCount, 6);
}

function computeLiveDraftWinProbInternal(
  board: DraftBoardState,
  data: GridAggregates,
  idx: SolverIndexes,
  availMask: Uint32Array,
  overrideMap: Map<string, ScrimOverride>,
  burnedSetArg?: ReadonlySet<string>,
  bansSetArg?: ReadonlySet<string>
): LiveDraftWinProb {
  const sidePrior =
    board.gameNumber >= 3 ? data.fearlessShift.g35.blueWinRate : data.fearlessShift.g12.blueWinRate;
  const sideBiasLogit = (sidePrior - 0.5) * 1.35;

  let champMetaLogit = 0;
  let matchupSynergyLogit = 0;
  let comfortDeltaLogit = 0;
  let scrimDeltaPct = 0;

  const burnedSet = burnedSetArg ?? new Set(board.burnedChamps);
  const bansSet =
    bansSetArg ??
    new Set([
      ...board.blueBans.filter((x): x is string => Boolean(x)),
      ...board.redBans.filter((x): x is string => Boolean(x)),
    ]);

  const blueChamps: ChampionAggregate[] = [];
  const redChamps: ChampionAggregate[] = [];
  const blueByRole: Partial<Record<TeamRole, string>> = {};
  const redByRole: Partial<Record<TeamRole, string>> = {};

  const resolvedBluePicks = resolveFlexTeamSlotsInternal(
    board.bluePicks,
    board.redPicks,
    "B",
    board.blueTeamName,
    board.redTeamName,
    board.gameNumber,
    data,
    idx,
    overrideMap
  );
  const resolvedRedPicks = resolveFlexTeamSlotsInternal(
    board.redPicks,
    resolvedBluePicks,
    "R",
    board.redTeamName,
    board.blueTeamName,
    board.gameNumber,
    data,
    idx,
    overrideMap
  );

  for (let i = 0; i < resolvedBluePicks.length; i += 1) {
    const s = resolvedBluePicks[i];
    if (!s.champ) continue;
    if (s.role) blueByRole[s.role] = s.champ;
    const c = idx.champByName.get(s.champ);
    if (!c) continue;
    blueChamps.push(c);
    const wr = championRate(c);
    const rel = championReliability(c);
    const gdTerm = clamp((c.avgGD14 * rel) / 4800, -0.045, 0.045);
    const lateBonus = board.gameNumber >= 3 ? clamp(c.lateWrDelta * 0.45, -0.025, 0.025) : 0;
    const poolHit = getPoolHit(idx, board.blueTeamName, c.name, s.role, s.playerName);
    const ov = board.c9Side === "B" ? getOverride(overrideMap, c.name, s.role) : undefined;
    const removedCnt = s.role
      ? countRemovedCounters(c.name, s.role, burnedSet, bansSet, idx)
      : 0;
    champMetaLogit +=
      (wr - 0.5) * 1.15 +
      gdTerm +
      lateBonus +
      Math.min(0.06, removedCnt * 0.03);
    comfortDeltaLogit += playerComfortTerm(poolHit);
    if (ov) scrimDeltaPct += ov.deltaPct;
  }

  for (let i = 0; i < resolvedRedPicks.length; i += 1) {
    const s = resolvedRedPicks[i];
    if (!s.champ) continue;
    if (s.role) redByRole[s.role] = s.champ;
    const c = idx.champByName.get(s.champ);
    if (!c) continue;
    redChamps.push(c);
    const wr = championRate(c);
    const rel = championReliability(c);
    const gdTerm = clamp((c.avgGD14 * rel) / 4800, -0.045, 0.045);
    const lateBonus = board.gameNumber >= 3 ? clamp(c.lateWrDelta * 0.45, -0.025, 0.025) : 0;
    const poolHit = getPoolHit(idx, board.redTeamName, c.name, s.role, s.playerName);
    const ov = board.c9Side === "R" ? getOverride(overrideMap, c.name, s.role) : undefined;
    const removedCnt = s.role
      ? countRemovedCounters(c.name, s.role, burnedSet, bansSet, idx)
      : 0;
    champMetaLogit -=
      (wr - 0.5) * 1.15 +
      gdTerm +
      lateBonus +
      Math.min(0.06, removedCnt * 0.03);
    comfortDeltaLogit -= playerComfortTerm(poolHit);
    if (ov) scrimDeltaPct -= ov.deltaPct;
  }

  for (let i = 0; i < ROLES.length; i += 1) {
    const r = ROLES[i];
    const bC = blueByRole[r];
    const rC = redByRole[r];
    if (bC && rC) {
      const m = idx.matchupMap.get(`${r}|${bC}|${rC}`);
      if (m && m.games >= 4) {
        const mWr = ebRate(m.wins, m.games, 0.5, 12);
        matchupSynergyLogit += (mWr - 0.5) * 0.85 + clamp(m.avgGD14 / 6000, -0.025, 0.025);
      }
    }
  }

  const addDuoLogit = (pair: "MID_JGL" | "BOT_SUP" | "TOP_JGL", cA?: string, cB?: string) => {
    if (!cA || !cB) return 0;
    const d = idx.duoMap.get(`${pair}|${cA}|${cB}`);
    if (!d || d.games < 5) return 0;
    return (ebRate(d.wins, d.games, 0.5, 12) - 0.5) * 0.8;
  };
  matchupSynergyLogit +=
    addDuoLogit("MID_JGL", blueByRole.MID, blueByRole.JGL) +
    addDuoLogit("BOT_SUP", blueByRole.BOT, blueByRole.SUP) +
    addDuoLogit("TOP_JGL", blueByRole.TOP, blueByRole.JGL) -
    addDuoLogit("MID_JGL", redByRole.MID, redByRole.JGL) -
    addDuoLogit("BOT_SUP", redByRole.BOT, redByRole.SUP) -
    addDuoLogit("TOP_JGL", redByRole.TOP, redByRole.JGL);

  matchupSynergyLogit += (structuralCompScore(blueChamps) - structuralCompScore(redChamps)) * 0.55;

  let fearlessSqueezeLogit = 0;
  const teamSqueezeScore = (slots: readonly DraftSlotAssignment[], teamName: string) => {
    return ROLES.reduce((sum, role) => {
      const slotPlayer = slots.find((slot) => slot.role === role)?.playerName;
      const options = countOpenRoleOptions(role, teamName, availMask, idx, slotPlayer);
      return sum + (options === 0 ? -0.035 : options === 1 ? -0.022 : options === 2 ? -0.012 : 0);
    }, 0) / ROLES.length;
  };
  fearlessSqueezeLogit +=
    teamSqueezeScore(board.bluePicks, board.blueTeamName) -
    teamSqueezeScore(board.redPicks, board.redTeamName);
  const banPressure = (
    bans: readonly (string | null)[],
    targetSlots: readonly DraftSlotAssignment[],
    targetTeamName: string
  ) => bans.reduce((sum, ban) => {
    if (!ban) return sum;
    const targetPressure = ROLES.reduce((roleMax, role) => {
      const playerName = targetSlots.find((slot) => slot.role === role)?.playerName;
      const hit = getPoolHit(idx, targetTeamName, ban, role, playerName);
      return Math.max(roleMax, hit && hit.games >= 2 ? Math.min(2, hit.games / 4) : 0);
    }, 0);
    return sum + targetPressure * 0.012;
  }, 0);
  fearlessSqueezeLogit +=
    banPressure(board.blueBans, board.redPicks, board.redTeamName) -
    banPressure(board.redBans, board.bluePicks, board.blueTeamName);

  const baseLogit =
    sideBiasLogit +
    champMetaLogit +
    matchupSynergyLogit +
    comfortDeltaLogit +
    fearlessSqueezeLogit;
  const totalLogit = baseLogit + overrideLogitDelta(baseLogit, scrimDeltaPct);
  const prob = clamp(logisticWinProb(totalLogit), 0.28, 0.72);
  const blueWinPct = round1(prob * 100);
  const redWinPct = round1(100 - blueWinPct);
  const c9WinPct = board.c9Side === "B" ? blueWinPct : redWinPct;

  // Map logit components proportionally to percentage points around 50%
  const scale = Math.abs(totalLogit) > 1e-6 ? (blueWinPct - 50) / totalLogit : 25;

  return {
    blueWinPct,
    redWinPct,
    c9WinPct,
    sidePriorBluePct: round1(sidePrior * 100),
    breakdown: {
      sideBiasPct: round1(sideBiasLogit * scale),
      champMetaPct: round1(champMetaLogit * scale),
      matchupSynergyPct: round1(matchupSynergyLogit * scale),
      comfortDeltaPct: round1(comfortDeltaLogit * scale),
      fearlessSqueezePct: round1(fearlessSqueezeLogit * scale),
      scrimOverridePct: round1((logisticWinProb(totalLogit) - logisticWinProb(baseLogit)) * 100),
    },
  };
}

export function computeLiveDraftWinProb(
  board: DraftBoardState,
  data: GridAggregates,
  scrimOverrides: readonly ScrimOverride[] = []
): LiveDraftWinProb {
  const idx = getIndexes(data);
  const overrideMap = new Map<string, ScrimOverride>();
  for (const ov of normalizeScrimOverrides(scrimOverrides, data.champions)) {
    overrideMap.set(`${canonicalChampionKey(ov.champ)}|${ov.role ?? "*"}`, ov);
  }

  const currentPicks = [
    ...board.bluePicks.map((s) => s.champ).filter((x): x is string => Boolean(x)),
    ...board.redPicks.map((s) => s.champ).filter((x): x is string => Boolean(x)),
  ];
  const currentBans = [
    ...board.blueBans.filter((x): x is string => Boolean(x)),
    ...board.redBans.filter((x): x is string => Boolean(x)),
  ];
  const { mask } = buildFearlessAvailability(data.champions, board.burnedChamps, currentPicks, currentBans);
  return computeLiveDraftWinProbInternal(board, data, idx, mask, overrideMap);
}

function evaluateBoard(
  c9Slots: readonly DraftSlotAssignment[],
  oppSlots: readonly DraftSlotAssignment[],
  c9Side: TeamSide,
  c9TeamName: string,
  oppTeamName: string,
  gameNumber: number,
  data: GridAggregates,
  idx: SolverIndexes,
  overrideMap: Map<string, ScrimOverride>
): { prob: number; hits: number; sampleN: number } {
  const sidePrior =
    gameNumber >= 3 ? data.fearlessShift.g35.blueWinRate : data.fearlessShift.g12.blueWinRate;
  const blueSideEdge = (sidePrior - 0.5) * 1.35;
  let logit = c9Side === "B" ? blueSideEdge : -blueSideEdge;
  let totalHits = 0;
  let totalN = 0;
  let scrimDeltaPct = 0;

  const c9Champs: ChampionAggregate[] = [];
  const oppChamps: ChampionAggregate[] = [];
  const c9ByRole: Partial<Record<TeamRole, string>> = {};
  const oppByRole: Partial<Record<TeamRole, string>> = {};

  for (let i = 0; i < c9Slots.length; i += 1) {
    const s = c9Slots[i];
    if (!s.champ) continue;
    if (s.role) c9ByRole[s.role] = s.champ;
    const c = idx.champByName.get(s.champ);
    if (!c) continue;
    c9Champs.push(c);
    const wr = championRate(c);
    const rel = championReliability(c);
    const gdTerm = clamp((c.avgGD14 * rel) / 4800, -0.045, 0.045);
    const lateBonus = gameNumber >= 3 ? clamp(c.lateWrDelta * 0.45, -0.025, 0.025) : 0;
    const poolHit = getPoolHit(idx, c9TeamName, c.name, s.role, s.playerName);
    const ov = getOverride(overrideMap, c.name, s.role);
    const comfort = playerComfortTerm(poolHit);
    logit +=
      (wr - 0.5) * 1.15 +
      gdTerm +
      lateBonus +
      comfort;
    if (ov) scrimDeltaPct += ov.deltaPct;
    totalHits += c.wins;
    totalN += c.games;
  }

  for (let i = 0; i < oppSlots.length; i += 1) {
    const s = oppSlots[i];
    if (!s.champ) continue;
    if (s.role) oppByRole[s.role] = s.champ;
    const c = idx.champByName.get(s.champ);
    if (!c) continue;
    oppChamps.push(c);
    const wr = championRate(c);
    const rel = championReliability(c);
    const gdTerm = clamp((c.avgGD14 * rel) / 4800, -0.045, 0.045);
    const lateBonus = gameNumber >= 3 ? clamp(c.lateWrDelta * 0.45, -0.025, 0.025) : 0;
    const poolHit = getPoolHit(idx, oppTeamName, c.name, s.role, s.playerName);
    const comfort = playerComfortTerm(poolHit);
    logit -= (wr - 0.5) * 1.15 + gdTerm + lateBonus + comfort;
  }

  for (let i = 0; i < ROLES.length; i += 1) {
    const r = ROLES[i];
    const c9C = c9ByRole[r];
    const oppC = oppByRole[r];
    if (c9C && oppC) {
      const m = idx.matchupMap.get(`${r}|${c9C}|${oppC}`);
      if (m && m.games >= 4) {
        const mWr = ebRate(m.wins, m.games, 0.5, 12);
        logit += (mWr - 0.5) * 0.85 + clamp(m.avgGD14 / 6000, -0.025, 0.025);
        totalHits += m.wins;
        totalN += m.games;
      }
    }
  }

  const addDuoEval = (pair: "MID_JGL" | "BOT_SUP" | "TOP_JGL", cA?: string, cB?: string, sign = 1) => {
    if (!cA || !cB) return;
    const d = idx.duoMap.get(`${pair}|${cA}|${cB}`);
    if (!d || d.games < 5) return;
    logit += sign * (ebRate(d.wins, d.games, 0.5, 12) - 0.5) * 0.8;
    if (sign > 0) {
      totalHits += d.wins;
      totalN += d.games;
    }
  };
  addDuoEval("MID_JGL", c9ByRole.MID, c9ByRole.JGL, 1);
  addDuoEval("BOT_SUP", c9ByRole.BOT, c9ByRole.SUP, 1);
  addDuoEval("TOP_JGL", c9ByRole.TOP, c9ByRole.JGL, 1);
  addDuoEval("MID_JGL", oppByRole.MID, oppByRole.JGL, -1);
  addDuoEval("BOT_SUP", oppByRole.BOT, oppByRole.SUP, -1);
  addDuoEval("TOP_JGL", oppByRole.TOP, oppByRole.JGL, -1);

  logit += (structuralCompScore(c9Champs) - structuralCompScore(oppChamps)) * 0.55;

  const prob = clamp(logisticWinProb(logit + overrideLogitDelta(logit, scrimDeltaPct)), 0.28, 0.72);
  return { prob, hits: totalHits, sampleN: totalN };
}

interface RoleBanTarget {
  champ: string;
  oppGames: number;
  oppWins: number;
  globalGames: number;
  score: number;
}

function getOpponentRoleBanTargets(
  role: TeamRole,
  oppSlots: readonly DraftSlotAssignment[],
  oppTeamName: string,
  availMask: Uint32Array,
  idx: SolverIndexes,
  excludeChamp?: string
): RoleBanTarget[] {
  const slotPlayer = oppSlots.find((s) => !s.champ && s.role === role)?.playerName;
  const poolMap = getPlayerPoolMap(idx, oppTeamName, role, slotPlayer);
  const roleChamps = idx.champsByRole.get(role) ?? [];
  const targets: RoleBanTarget[] = [];

  for (let i = 0; i < roleChamps.length; i += 1) {
    const c = roleChamps[i];
    if (!hasBit(availMask, c.idx)) continue;
    if (excludeChamp && c.name === excludeChamp) continue;

    const poolHit = poolMap?.get(c.name);
    const oppGames = poolHit?.games ?? 0;
    const oppWins = poolHit?.wins ?? 0;
    if (!isStrictRoleEligible(c, role, oppGames)) continue;
    if (c.games < 5 && oppGames === 0) continue;

    const score =
      Math.min(oppGames, 8) * 3.5 +
      oppWins * 1.2 +
      (c.roleCounts[role] ?? 0) * 0.12 +
      (c.games + c.bans) * 0.04 +
      (ebRate(c.wins, c.games, 0.5, KAPPA) - 0.5) * 4;
    targets.push({
      champ: c.name,
      oppGames,
      oppWins,
      globalGames: c.games,
      score,
    });
  }

  targets.sort((a, b) => b.score - a.score || b.globalGames - a.globalGames);
  return targets;
}

function detectPinchAlerts(
  oppSide: TeamSide,
  oppSlots: readonly DraftSlotAssignment[],
  oppTeamName: string,
  availMask: Uint32Array,
  idx: SolverIndexes
): PinchAlert[] {
  const alerts: PinchAlert[] = [];
  const oppOpen = openRoles(oppSlots);

  for (const role of oppOpen) {
    const slotIdx = oppSlots.findIndex((s) => !s.champ && (s.role === role || !s.role));
    const resolvedSlotIdx = slotIdx >= 0 ? slotIdx : oppSlots.findIndex((s) => !s.champ);
    const slotPlayer = oppSlots[resolvedSlotIdx]?.playerName;
    const poolMap = getPlayerPoolMap(idx, oppTeamName, role, slotPlayer);

    const roleChamps = idx.champsByRole.get(role) ?? [];
    const safeBlinds: Array<{ name: string; score: number }> = [];

    for (let i = 0; i < roleChamps.length; i += 1) {
      const c = roleChamps[i];
      if (!hasBit(availMask, c.idx)) continue;
      const poolHit = poolMap?.get(c.name);
      const oppGames = poolHit?.games ?? 0;
      if (!isStrictRoleEligible(c, role, oppGames)) continue;

      if (isSafeBlindChampion(c, role) && (!slotPlayer || poolHit?.games)) {
        safeBlinds.push({
          name: c.name,
          score: (poolHit?.games ?? 0) * 10 + (c.p1BlindByRole?.[role]?.games ?? 0) + c.games * 0.1,
        });
      }
    }

    safeBlinds.sort((a, b) => b.score - a.score);

    const effectiveCount = countOpenRoleOptions(role, oppTeamName, availMask, idx, slotPlayer);
    const topOptions = safeBlinds.slice(0, 3).map((champion) => champion.name);

    if (effectiveCount <= 2) {
      alerts.push({
        side: oppSide,
        role,
        slotIndex: resolvedSlotIdx >= 0 ? resolvedSlotIdx : 3,
        safeBlindsLeft: effectiveCount,
        topBlindOptions: topOptions,
        severity: effectiveCount === 0 ? "CRITICAL" : "TIGHT",
        label:
          effectiveCount === 0
            ? "⚠ 0 Safe Blinds"
            : `⚠ ${effectiveCount} Safe Blind${effectiveCount === 1 ? "" : "s"}`,
      });
    }
  }

  return alerts.sort((a, b) => a.safeBlindsLeft - b.safeBlindsLeft);
}

function detectDuoFractures(
  oppSlots: readonly DraftSlotAssignment[],
  c9Slots: readonly DraftSlotAssignment[],
  availMask: Uint32Array,
  idx: SolverIndexes
): DuoFracture[] {
  const fractures: DuoFracture[] = [];
  const oppByR = new Map<TeamRole, string>();
  for (const s of oppSlots) {
    if (s.role && s.champ) oppByR.set(s.role, s.champ);
  }
  const c9ByR = new Map<TeamRole, string>();
  for (const s of c9Slots) {
    if (s.role && s.champ) c9ByR.set(s.role, s.champ);
  }

  const checkPair = (pairType: "MID_JGL" | "BOT_SUP" | "TOP_JGL", r1: TeamRole, r2: TeamRole) => {
    const c1 = oppByR.get(r1);
    const c2 = oppByR.get(r2);
    if (c1 && c2) {
      const d = idx.duoMap.get(`${pairType}|${c1}|${c2}`);
      if (d && d.games >= 5 && d.wins / d.games >= 0.5) {
        fractures.push({
          rolePair: pairType,
          champs: [c1, c2],
          wins: d.wins,
          games: d.games,
          avgGD14: d.avgGD14,
          status: "INTACT",
          note: `Enemy duo ${c1} + ${c2}: ${d.wins}W-${d.games - d.wins}L (${d.avgGD14 >= 0 ? "+" : ""}${d.avgGD14} GD@14)`,
        });
      }
      return;
    }

    const anchor = c1 || c2;
    if (anchor) {
      const pairDuos = idx.duosByPairChamp.get(`${pairType}|${anchor}`) ?? [];
      let bestPartner: DuoAggregate | undefined;
      let bestWr = -1;
      for (let i = 0; i < pairDuos.length; i += 1) {
        const d = pairDuos[i];
        if (d.games < 5) continue;
        const wr = d.wins / d.games;
        if (wr < 0.5) continue;
        if (
          wr > bestWr ||
          (wr === bestWr && bestPartner && d.games > bestPartner.games)
        ) {
          bestWr = wr;
          bestPartner = d;
        }
      }
      if (bestPartner) {
        const partner = bestPartner.a === anchor ? bestPartner.b : bestPartner.a;
        const partnerObj = idx.champByName.get(partner);
        const partnerAvail = partnerObj ? hasBit(availMask, partnerObj.idx) : false;
        fractures.push({
          rolePair: pairType,
          champs: [anchor, partner],
          wins: bestPartner.wins,
          games: bestPartner.games,
          avgGD14: bestPartner.avgGD14,
          status: partnerAvail ? "THREATENED" : "BROKEN",
          note: partnerAvail
            ? `Enemy threat ${anchor} + ${partner} (${bestPartner.wins}/${bestPartner.games}W) still open — ban/deny ${partner}`
            : `Enemy ${anchor} + ${partner} (${bestPartner.wins}/${bestPartner.games}W) already severed by Fearless`,
        });
      }
    }
  };

  checkPair("MID_JGL", "MID", "JGL");
  checkPair("BOT_SUP", "BOT", "SUP");
  checkPair("TOP_JGL", "TOP", "JGL");

  const c9Mid = c9ByR.get("MID");
  const c9Jgl = c9ByR.get("JGL");
  if (c9Mid && c9Jgl) {
    const d = idx.duoMap.get(`MID_JGL|${c9Mid}|${c9Jgl}`);
    if (d && isPositiveDuoSynergy(d, idx.champByName.get(c9Mid), idx.champByName.get(c9Jgl))) {
      fractures.push({
        rolePair: "MID_JGL",
        champs: [c9Mid, c9Jgl],
        wins: d.wins,
        games: d.games,
        avgGD14: d.avgGD14,
        status: "INTACT",
        note: `C9 engine ${c9Mid} + ${c9Jgl}: ${d.wins}W-${d.games - d.wins}L across ${d.games} GRID games`,
      });
    }
  }

  return fractures;
}

export function applyBranchBBanPreview(
  board: DraftBoardState,
  targets: readonly string[] | null
): DraftBoardState {
  if (!targets?.length) return board;
  const bans = board.c9Side === "B" ? board.blueBans : board.redBans;
  const openPhase2Slots = [3, 4].filter((slotIndex) => !bans[slotIndex]);
  if (openPhase2Slots.length === 0) return board;

  const unavailable = new Set(board.burnedChamps);
  for (const champ of [...board.blueBans, ...board.redBans]) {
    if (champ) unavailable.add(champ);
  }
  for (const pick of [...board.bluePicks, ...board.redPicks]) {
    if (pick.champ) unavailable.add(pick.champ);
  }

  const previewBans = [...bans];
  let targetIndex = 0;
  let previewedAny = false;
  for (const slotIndex of openPhase2Slots) {
    while (targetIndex < targets.length) {
      const target = targets[targetIndex++].trim();
      if (!target || unavailable.has(target)) continue;
      previewBans[slotIndex] = target;
      unavailable.add(target);
      previewedAny = true;
      break;
    }
  }

  if (!previewedAny) return board;
  return board.c9Side === "B"
    ? { ...board, blueBans: previewBans }
    : { ...board, redBans: previewBans };
}

export function simulateNextGamePoolSqueeze(
  board: DraftBoardState,
  opponentTeam: TeamAggregate | undefined,
  champions: readonly ChampionAggregate[]
): NextGamePoolSqueeze | null {
  if (board.gameNumber >= 5) return null;

  const enemySide = board.c9Side === "B" ? "R" : "B";
  const enemyTeamName = enemySide === "B" ? board.blueTeamName : board.redTeamName;
  const matchingTeam = opponentTeam?.name === enemyTeamName ? opponentTeam : undefined;
  const enemyPicks = enemySide === "B" ? board.bluePicks : board.redPicks;
  const burned = new Set(board.burnedChamps.filter(Boolean));
  for (const pick of [...board.bluePicks, ...board.redPicks]) {
    if (pick.champ) burned.add(pick.champ);
  }

  const roles = ROLES.map((role) => {
    const rosterSlot = enemyPicks.find((pick) => pick.role === role);
    const playerName = rosterSlot?.playerName || null;
    const player = matchingTeam?.players.find(
      (profile) => profile.role === role && (!playerName || profile.name === playerName)
    );
    if (!player || !Array.isArray(player.pool)) {
      return {
        role,
        playerName,
        comfortPicksLeft: null,
        safeBlindsLeft: null,
        comfortChamps: [],
        safeBlindChamps: [],
      };
    }

    const comfortChamps = new Set<string>();
    const safeBlindChamps = new Set<string>();
    const champByName = new Map(champions.map((champion) => [champion.name, champion]));
    for (const item of player.pool) {
      if (!item.champ || item.games <= 0 || burned.has(item.champ)) continue;
      comfortChamps.add(item.champ);
      const champion = champByName.get(item.champ);
      if (item.p1BlindGames > 0 && champion && isSafeBlindChampion(champion, role)) {
        safeBlindChamps.add(item.champ);
      }
    }
    return {
      role,
      playerName: player.name,
      comfortPicksLeft: comfortChamps.size,
      safeBlindsLeft: safeBlindChamps.size,
      comfortChamps: [...comfortChamps],
      safeBlindChamps: [...safeBlindChamps],
    };
  });

  return {
    nextGameNumber: board.gameNumber + 1,
    burnedChamps: [...burned],
    roles,
  };
}

export function runChokepointSolver(
  board: DraftBoardState,
  data: GridAggregates,
  scrimOverrides: readonly ScrimOverride[] = []
): SolverResult {
  const idx = getIndexes(data);
  const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();

  const rawC9Slots = board.c9Side === "B" ? board.bluePicks : board.redPicks;
  const rawOppSlots = board.c9Side === "B" ? board.redPicks : board.bluePicks;
  const oppSide: TeamSide = board.c9Side === "B" ? "R" : "B";
  const c9TeamName = board.c9Side === "B" ? board.blueTeamName : board.redTeamName;
  const oppTeamName = board.c9Side === "B" ? board.redTeamName : board.blueTeamName;

  const oppTeam = idx.teamByName.get(oppTeamName);

  const overrideMap = new Map<string, ScrimOverride>();
  for (const ov of normalizeScrimOverrides(scrimOverrides, data.champions)) {
    overrideMap.set(`${canonicalChampionKey(ov.champ)}|${ov.role ?? "*"}`, ov);
  }

  const oppSlots = resolveFlexTeamSlotsInternal(
    rawOppSlots,
    rawC9Slots,
    oppSide,
    oppTeamName,
    c9TeamName,
    board.gameNumber,
    data,
    idx,
    overrideMap
  );
  const c9Slots = resolveFlexTeamSlotsInternal(
    rawC9Slots,
    oppSlots,
    board.c9Side,
    c9TeamName,
    oppTeamName,
    board.gameNumber,
    data,
    idx,
    overrideMap
  );

  const currentPicks = [
    ...board.bluePicks.map((s) => s.champ).filter((x): x is string => Boolean(x)),
    ...board.redPicks.map((s) => s.champ).filter((x): x is string => Boolean(x)),
  ];
  const currentBans = [
    ...board.blueBans.filter((x): x is string => Boolean(x)),
    ...board.redBans.filter((x): x is string => Boolean(x)),
  ];

  const { mask: availMask } = buildFearlessAvailability(
    data.champions,
    board.burnedChamps,
    currentPicks,
    currentBans
  );

  const burnedSet = new Set(board.burnedChamps);
  const bansSet = new Set(currentBans);
  const liveWinProb = computeLiveDraftWinProbInternal(
    board,
    data,
    idx,
    availMask,
    overrideMap,
    burnedSet,
    bansSet
  );
  const baseCompProfile = computeCompProfile(c9Slots, idx);

  const c9OpenRoles = feasibleOpenRolesWithIdx(rawC9Slots, idx);
  const preferredRoles: TeamRole[] =
    c9OpenRoles.length > 0 ? c9OpenRoles : ["JGL", "MID", "TOP", "BOT", "SUP"];

  const currentC9LegalBase = c9Slots
    .filter((s): s is { champ: string; role: TeamRole; flex?: boolean } => Boolean(s.champ && s.role))
    .map((s) => ({ characterId: s.champ, role: s.role, flex: Boolean(s.flex) }));

  const candidatePool: Array<{
    champ: ChampionAggregate;
    role: TeamRole;
    isFlex: boolean;
    priorScore: number;
  }> = [];

  const hasOpenC9Slot = c9Slots.some((s) => !s.champ);

  for (const c of hasOpenC9Slot ? data.champions : []) {
    if (!hasBit(availMask, c.idx)) continue;
    const legalRole = preferredRoles.find((r) => {
      if (c.primaryRole !== r && !c.flexRoles.includes(r)) return false;
      const issues = validateRoleLegality([
        ...currentC9LegalBase,
        { characterId: c.name, role: r, flex: c.flexRoles.length > 1 },
      ]);
      return issues.length === 0;
    });
    if (!legalRole) continue;

    const slotPlayer = c9Slots.find((s) => !s.champ && s.role === legalRole)?.playerName;
    const poolHit = getPoolHit(idx, c9TeamName, c.name, legalRole, slotPlayer);
    const comfortBonus = playerComfortTerm(poolHit);
    const ov = getOverride(overrideMap, c.name, legalRole);
    const ovBonus = ov ? ov.deltaPct / 100 : 0;

    const baseWr = championRate(c);
    const rel = championReliability(c);
    const removedCnt = countRemovedCounters(c.name, legalRole, burnedSet, bansSet, idx);
    const priorScore =
      baseWr +
      comfortBonus +
      ovBonus +
      Math.min(0.025, removedCnt * 0.012) +
      clamp((c.avgGD14 * rel) / 4500, -0.035, 0.035);

    candidatePool.push({
      champ: c,
      role: legalRole,
      isFlex: c.flexRoles.length > 1,
      priorScore,
    });
  }

  candidatePool.sort((a, b) => b.priorScore - a.priorScore);
  const rootBeam = candidatePool.slice(0, BEAM_B);

  const baseEval = evaluateBoard(
    c9Slots,
    oppSlots,
    board.c9Side,
    c9TeamName,
    oppTeamName,
    board.gameNumber,
    data,
    idx,
    overrideMap
  );
  const pinchAlerts = detectPinchAlerts(oppSide, oppSlots, oppTeamName, availMask, idx);
  const duoFractures = detectDuoFractures(oppSlots, c9Slots, availMask, idx);

  let nodesVisited = 0;
  let ttHits = 0;
  const tt = new Map<number, { floor: number; ceiling: number }>();

  const candByRole = new Map<TeamRole, typeof candidatePool>();
  const oppByRole = new Map<TeamRole, ChampionAggregate[]>();
  for (const r of ROLES) {
    candByRole.set(
      r,
      candidatePool.filter((m) => m.role === r).slice(0, 3)
    );
    oppByRole.set(
      r,
      (idx.champsByRole.get(r) ?? [])
        .filter((c) => hasBit(availMask, c.idx) && isStrictRoleEligible(c, r, 0))
        .sort((a, b) => b.games + b.bans - (a.games + a.bans))
        .slice(0, 3)
    );
  }

  function searchDual(
    ply: number,
    curC9: DraftSlotAssignment[],
    curOpp: DraftSlotAssignment[],
    curMask: Uint32Array,
    c9IdxList: number[],
    oppIdxList: number[],
    isC9Turn: boolean,
    alpha: number,
    beta: number
  ): { floor: number; ceiling: number } {
    nodesVisited += 1;
    const key = zobristKey(c9IdxList, oppIdxList, ply, isC9Turn);
    const cached = tt.get(key);
    if (cached) {
      ttHits += 1;
      return cached;
    }

    const c9Rem = openRoles(curC9);
    const oppRem = openRoles(curOpp);
    if (ply >= HORIZON || (c9Rem.length === 0 && oppRem.length === 0)) {
      const ev = evaluateBoard(
        curC9,
        curOpp,
        board.c9Side,
        c9TeamName,
        oppTeamName,
        board.gameNumber,
        data,
        idx,
        overrideMap
      );
      const res = { floor: ev.prob, ceiling: ev.prob };
      tt.set(key, res);
      return res;
    }

    if (isC9Turn && c9Rem.length > 0) {
      const role = c9Rem[0];
      const nextSlotIdx = curC9.findIndex((s) => !s.champ && (s.role === role || !s.role));
      const resolvedSlotIdx = nextSlotIdx >= 0 ? nextSlotIdx : curC9.findIndex((s) => !s.champ);
      let bestFloor = -Infinity;
      let bestCeiling = -Infinity;

      const roleCands = candByRole.get(role) ?? [];
      let ranAny = false;

      for (let i = 0; i < roleCands.length; i += 1) {
        const mv = roleCands[i];
        if (!hasBit(curMask, mv.champ.idx)) continue;
        ranAny = true;
        const prevSlot = curC9[resolvedSlotIdx];
        clearBit(curMask, mv.champ.idx);
        curC9[resolvedSlotIdx] = {
          ...prevSlot,
          champ: mv.champ.name,
          role: mv.role,
          flex: mv.isFlex,
        };
        c9IdxList.push(mv.champ.idx);
        const child = searchDual(
          ply + 1,
          curC9,
          curOpp,
          curMask,
          c9IdxList,
          oppIdxList,
          oppRem.length === 0,
          alpha,
          beta
        );
        c9IdxList.pop();
        curC9[resolvedSlotIdx] = prevSlot;
        setBit(curMask, mv.champ.idx);
        if (child.floor > bestFloor) bestFloor = child.floor;
        if (child.ceiling > bestCeiling) bestCeiling = child.ceiling;
        if (bestFloor > alpha) alpha = bestFloor;
        if (alpha >= beta) break;
      }

      if (!ranAny) {
        const ev = evaluateBoard(
          curC9,
          curOpp,
          board.c9Side,
          c9TeamName,
          oppTeamName,
          board.gameNumber,
          data,
          idx,
          overrideMap
        );
        return { floor: ev.prob, ceiling: ev.prob };
      }

      const res = { floor: bestFloor, ceiling: bestCeiling };
      tt.set(key, res);
      return res;
    }

    if (oppRem.length > 0) {
      const role = oppRem[0];
      const nextSlotIdx = curOpp.findIndex((s) => !s.champ && (s.role === role || !s.role));
      const resolvedSlotIdx = nextSlotIdx >= 0 ? nextSlotIdx : curOpp.findIndex((s) => !s.champ);
      const roleOpps = oppByRole.get(role) ?? [];

      let minFloor = Infinity;
      let weightedCeiling = 0;
      let weightSum = 0;
      let ranAny = false;

      for (let i = 0; i < roleOpps.length; i += 1) {
        const mv = roleOpps[i];
        if (!hasBit(curMask, mv.idx)) continue;
        ranAny = true;
        const prevSlot = curOpp[resolvedSlotIdx];
        const opponentPoolHit = getPoolHit(idx, oppTeamName, mv.name, role, prevSlot?.playerName);
        clearBit(curMask, mv.idx);
        curOpp[resolvedSlotIdx] = { ...prevSlot, champ: mv.name, role };
        oppIdxList.push(mv.idx);
        const child = searchDual(
          ply + 1,
          curC9,
          curOpp,
          curMask,
          c9IdxList,
          oppIdxList,
          true,
          alpha,
          beta
        );
        oppIdxList.pop();
        curOpp[resolvedSlotIdx] = prevSlot;
        setBit(curMask, mv.idx);
        if (child.floor < minFloor) minFloor = child.floor;
        const w = (opponentPoolHit?.games ?? 0) + 1;
        weightedCeiling += child.ceiling * w;
        weightSum += w;
        if (minFloor < beta) beta = minFloor;
        if (alpha >= beta) break;
      }

      if (!ranAny) {
        const ev = evaluateBoard(
          curC9,
          curOpp,
          board.c9Side,
          c9TeamName,
          oppTeamName,
          board.gameNumber,
          data,
          idx,
          overrideMap
        );
        return { floor: ev.prob, ceiling: ev.prob };
      }

      const res = {
        floor: minFloor === Infinity ? baseEval.prob : minFloor,
        ceiling: weightSum > 0 ? weightedCeiling / weightSum : baseEval.prob,
      };
      tt.set(key, res);
      return res;
    }

    const ev = evaluateBoard(
      curC9,
      curOpp,
      board.c9Side,
      c9TeamName,
      oppTeamName,
      board.gameNumber,
      data,
      idx,
      overrideMap
    );
    return { floor: ev.prob, ceiling: ev.prob };
  }

  const c9InitIdx = c9Slots
    .map((s) => (s.champ ? idx.champByName.get(s.champ)?.idx : undefined))
    .filter((x): x is number => x !== undefined);
  const oppInitIdx = oppSlots
    .map((s) => (s.champ ? idx.champByName.get(s.champ)?.idx : undefined))
    .filter((x): x is number => x !== undefined);

  const patchMajor: "15.x" | "16.x" = board.patch.startsWith("15") ? "15.x" : "16.x";
  const patchObj = data.patchObjectives[patchMajor];
  const oppOpen = openRoles(oppSlots);

  const c9LockedCount = c9Slots.filter((s) => Boolean(s.champ)).length;
  const oppLockedCount = oppSlots.filter((s) => Boolean(s.champ)).length;
  const p2BansFilledCount =
    (board.blueBans[3] ? 1 : 0) +
    (board.blueBans[4] ? 1 : 0) +
    (board.redBans[3] ? 1 : 0) +
    (board.redBans[4] ? 1 : 0);
  const draftPhase: "PHASE_1" | "PHASE_2" =
    c9LockedCount < 3 && oppLockedCount <= 3 && p2BansFilledCount === 0
      ? "PHASE_1"
      : "PHASE_2";

  const scoredCandidates = rootBeam.map((cand) => {
    const nextMask = cloneBitmask(availMask);
    clearBit(nextMask, cand.champ.idx);

    const roleSlotIdx = c9Slots.findIndex((s) => !s.champ && s.role === cand.role);
    const targetIdx = roleSlotIdx >= 0 ? roleSlotIdx : c9Slots.findIndex((s) => !s.champ);
    const slotIdx = targetIdx >= 0 ? targetIdx : 0;

    const nextC9 = c9Slots.map((s, i) =>
      i === slotIdx ? { ...s, champ: cand.champ.name, role: cand.role, flex: cand.isFlex } : s
    );

    const mutC9 = [...nextC9];
    const mutOpp = [...oppSlots];
    const mutC9Idx = [...c9InitIdx, cand.champ.idx];
    const mutOppIdx = [...oppInitIdx];

    const dual = searchDual(
      1,
      mutC9,
      mutOpp,
      nextMask,
      mutC9Idx,
      mutOppIdx,
      false,
      0,
      1
    );

    const ev = evaluateBoard(
      nextC9,
      oppSlots,
      board.c9Side,
      c9TeamName,
      oppTeamName,
      board.gameNumber,
      data,
      idx,
      overrideMap
    );

    const winDeltaPct = round2((ev.prob - baseEval.prob) * 100);
    const winProbPct = round2(ev.prob * 100);
    const remAfterPick = openRoles(nextC9).length + oppOpen.length;
    const floorSpread =
      remAfterPick > 0 ? Math.max(0, (ev.prob - Math.min(ev.prob, dual.floor)) * 100) : 0;
    const ceilSpread =
      remAfterPick > 0 ? Math.max(0, (Math.max(ev.prob, dual.ceiling) - ev.prob) * 100) : 0;
    const safeFloorPct = round2(clamp(winProbPct - floorSpread, 25, winProbPct));
    const punishCeilingPct = round2(clamp(winProbPct + ceilSpread, winProbPct, 74));

    const c9OpeningSector = topSector(cand.champ.earlySectors, cand.role);
    const cwSector = topSector(cand.champ.cwSectors, cand.role);
    const compProfile = computeCompProfile(nextC9, idx);
    const removedCounters = detectRemovedCounters(cand.champ.name, cand.role, burnedSet, bansSet, idx);

    let enemyTargetRole: TeamRole | null = null;
    if (oppOpen.length > 0) {
      const pinchMatch = pinchAlerts.find((p) => oppOpen.includes(p.role));
      if (pinchMatch) {
        enemyTargetRole = pinchMatch.role;
      } else {
        let bestRole = oppOpen[0];
        let fewestOpts = Infinity;
        for (const r of oppOpen) {
          const rolePlayer = oppSlots.find((slot) => !slot.champ && slot.role === r)?.playerName;
          const opts = countOpenRoleOptions(r, oppTeamName, nextMask, idx, rolePlayer);
          if (opts < fewestOpts) {
            fewestOpts = opts;
            bestRole = r;
          }
        }
        enemyTargetRole = bestRole;
      }
    }

    const enemySeveredSector: SectorKey =
      enemyTargetRole === "JGL" || enemyTargetRole === "TOP"
        ? "TOP_RIVER"
        : enemyTargetRole === "SUP" || enemyTargetRole === "BOT"
        ? "BOT_RIVER"
        : c9OpeningSector === "TOP_RIVER"
        ? "BOT_RIVER"
        : "TOP_RIVER";

    let branchBanTargets: string[] = [];
    let branchBlind = "";
    let branchHold = "";
    let afterBanSafe = 0;
    const c9Bans = board.c9Side === "B" ? board.blueBans : board.redBans;
    const totalBansFilled = [...board.blueBans, ...board.redBans].filter(Boolean).length;
    const hasOpenC9Phase2Ban = [3, 4].some((slotIndex) => !c9Bans[slotIndex]);
    const mayRecommendPhase2Bans = totalBansFilled < 10 && hasOpenC9Phase2Ban;

    if (!enemyTargetRole) {
      branchBlind = `Opponent draft locked (5/5) → Lock ${cand.champ.name} to counter-close ${sectorLabel(c9OpeningSector)}`;
      branchHold = `All opponent roles filled → Finalize C9 ${cand.role} synergy with ${cand.champ.name}`;
    } else {
      const banCandidates = getOpponentRoleBanTargets(
        enemyTargetRole,
        oppSlots,
        oppTeamName,
        nextMask,
        idx,
        cand.champ.name
      );
      branchBanTargets = mayRecommendPhase2Bans ? banCandidates.slice(0, 2).map((b) => b.champ) : [];
      const enemyRolePlayer = oppSlots.find((slot) => !slot.champ && slot.role === enemyTargetRole)?.playerName;
      const oppSafeCount = countOpenRoleOptions(enemyTargetRole, oppTeamName, nextMask, idx, enemyRolePlayer);
      const postBanMask = cloneBitmask(nextMask);
      for (const champName of branchBanTargets) {
        const champion = idx.champByName.get(champName);
        if (champion) clearBit(postBanMask, champion.idx);
      }
      afterBanSafe = countOpenRoleOptions(enemyTargetRole, oppTeamName, postBanMask, idx, enemyRolePlayer);

      const blindTargetLabel = branchBanTargets[0]
        ? `${branchBanTargets[0]} (${enemyTargetRole})`
        : enemyTargetRole;
      branchBlind = `If ${oppTeamName} blinds ${blindTargetLabel} → Lock ${cand.champ.name} around ${sectorLabel(c9OpeningSector)}`;
      branchHold = mayRecommendPhase2Bans
        ? `If ${oppTeamName} holds ${enemyTargetRole} to Phase 2 → Ban ${branchBanTargets.join(" + ") || `top available ${enemyTargetRole}`} to drop their ${enemyTargetRole} safe pool to ${afterBanSafe}`
        : totalBansFilled < 10
        ? `Our Phase-2 bans previewed; keep ${enemyTargetRole} covered with ${oppSafeCount} safe blind${oppSafeCount === 1 ? "" : "s"}`
        : `Phase-2 bans are complete; keep ${enemyTargetRole} covered with ${oppSafeCount} safe blind${oppSafeCount === 1 ? "" : "s"}`;
    }

    const candWrPct = Math.round(championRate(cand.champ) * 100);
    const gdSign = cand.champ.avgGD14 >= 0 ? "+" : "";
    const objName =
      c9OpeningSector === "TOP_RIVER" || c9OpeningSector === "TOP_LANE" ? "Voidgrubs" : "Dragon";
    const objClock =
      objName === "Voidgrubs"
        ? formatClock(patchObj.voidgrubs.medianClockSec)
        : formatClock(patchObj.dragons.medianClockSec);

    let howToWin = "";
    if (enemyTargetRole && branchBanTargets.length > 0 && oppTeam && oppTeam.games > 0) {
      const roleSlotPlayer = oppSlots.find((s) => !s.champ && s.role === enemyTargetRole)?.playerName;
      const oppPoolMap = getPlayerPoolMap(idx, oppTeamName, enemyTargetRole, roleSlotPlayer);
      const repDenom = roleSlotPlayer
        ? oppTeam.players.find((p) => p.name === roleSlotPlayer)?.games || oppTeam.games
        : oppTeam.games;

      const primaryBan = branchBanTargets[0];
      const banPoolHit = oppPoolMap?.get(primaryBan);
      const topHistorical = oppPoolMap
        ? [...oppPoolMap.values()].sort((a, b) => b.games - a.games)[0]
        : undefined;
      const topHistChampObj = topHistorical ? idx.champByName.get(topHistorical.champ) : undefined;
      const topHistAlreadyRemoved =
        Boolean(topHistorical && topHistorical.champ !== primaryBan) &&
        (!topHistChampObj || !hasBit(nextMask, topHistChampObj.idx));

      if (banPoolHit && banPoolHit.games > 0) {
        const banPct = Math.round((banPoolHit.games / Math.max(1, repDenom)) * 100);
        if (topHistAlreadyRemoved && topHistorical) {
          const topPct = Math.round((topHistorical.games / Math.max(1, repDenom)) * 100);
          howToWin = `With ${oppTeamName}'s top ${enemyTargetRole} comfort ${topHistorical.champ} (${topPct}%, n=${repDenom}g) already off the board, banning ${branchBanTargets.join(" + ")} (${primaryBan}: ${banPoolHit.games}g) drops their open ${enemyTargetRole} safe pool to ${afterBanSafe} in Game ${board.gameNumber}. Lock ${cand.champ.name} (${candWrPct}% WR, ${gdSign}${cand.champ.avgGD14} GD@14, n=${cand.champ.games}) for ${objName} (${objClock}).`;
        } else {
          howToWin = `${oppTeamName} plays ${primaryBan} (${banPct}%, ${banPoolHit.games}/${repDenom}g) in ${enemyTargetRole}; banning ${branchBanTargets.join(" + ")} drops their open ${enemyTargetRole} safe pool to ${afterBanSafe} in Game ${board.gameNumber}. Lock ${cand.champ.name} (${candWrPct}% WR, ${gdSign}${cand.champ.avgGD14} GD@14, n=${cand.champ.games}) for ${objName} (${objClock}).`;
        }
      } else if (topHistAlreadyRemoved && topHistorical) {
        const topPct = Math.round((topHistorical.games / Math.max(1, repDenom)) * 100);
        howToWin = `With ${oppTeamName}'s primary ${enemyTargetRole} comfort ${topHistorical.champ} (${topPct}%, n=${repDenom}g) already removed, banning ${branchBanTargets.join(" + ")} drops their open ${enemyTargetRole} safe pool to ${afterBanSafe} in Game ${board.gameNumber}. Lock ${cand.champ.name} (${candWrPct}% WR, ${gdSign}${cand.champ.avgGD14} GD@14, n=${cand.champ.games}) for ${objName} (${objClock}).`;
      }
    }
    if (!howToWin && enemyTargetRole && branchBanTargets.length > 0) {
      howToWin = `Banning ${branchBanTargets.join(" + ")} in Phase 2 drops ${oppTeamName}'s open ${enemyTargetRole} safe pool to ${afterBanSafe} in Game ${board.gameNumber}. Lock ${cand.champ.name} (${candWrPct}% WR, ${gdSign}${cand.champ.avgGD14} GD@14, n=${cand.champ.games}) around ${sectorLabel(c9OpeningSector)} for ${objName} (${objClock}).`;
    }
    if (!howToWin) {
      howToWin = `Lock ${cand.champ.name} (${candWrPct}% WR, ${gdSign}${cand.champ.avgGD14} GD@14, n=${cand.champ.games}) around ${sectorLabel(c9OpeningSector)} and contest ${objName} (${objClock}); close out ${oppTeamName}'s draft in Game ${board.gameNumber}.`;
    }

    // Verified Positive GRID Duo Synergy ONLY (WR >= 50%, positive lift over baseline, n >= 5)
    const partnerRoles: Array<{ role: TeamRole; pair: "MID_JGL" | "BOT_SUP" | "TOP_JGL" }> =
      cand.role === "MID"
        ? [{ role: "JGL", pair: "MID_JGL" }]
        : cand.role === "JGL"
        ? [
            { role: "MID", pair: "MID_JGL" },
            { role: "TOP", pair: "TOP_JGL" },
          ]
        : cand.role === "TOP"
        ? [{ role: "JGL", pair: "TOP_JGL" }]
        : cand.role === "BOT"
        ? [{ role: "SUP", pair: "BOT_SUP" }]
        : [{ role: "BOT", pair: "BOT_SUP" }];

    let duoNote: string | null = null;
    for (const pr of partnerRoles) {
      const lockedPartner = nextC9.find((s) => s.role === pr.role)?.champ;
      if (lockedPartner) {
        const d = idx.duoMap.get(`${pr.pair}|${cand.champ.name}|${lockedPartner}`);
        const partnerObj = idx.champByName.get(lockedPartner);
        if (d && isPositiveDuoSynergy(d, cand.champ, partnerObj)) {
          duoNote = `Duo ${cand.champ.name} + ${lockedPartner}: ${d.wins}W-${d.games - d.wins}L (n=${d.games}, ${d.avgGD14 >= 0 ? "+" : ""}${d.avgGD14} GD@14)`;
          break;
        }
      } else {
        const pairList = idx.duosByPairChamp.get(`${pr.pair}|${cand.champ.name}`) ?? [];
        const bestAvailDuo = pairList
          .filter((d) => {
            const partnerName = d.a === cand.champ.name ? d.b : d.a;
            const partnerObj = idx.champByName.get(partnerName);
            if (!partnerObj || !hasBit(nextMask, partnerObj.idx)) return false;
            return isPositiveDuoSynergy(d, cand.champ, partnerObj);
          })
          .sort(
            (a, b) =>
              ebRate(b.wins, b.games, 0.5, 8) - ebRate(a.wins, a.games, 0.5, 8) ||
              b.games - a.games
          )[0];
        if (bestAvailDuo) {
          const partnerName = bestAvailDuo.a === cand.champ.name ? bestAvailDuo.b : bestAvailDuo.a;
          duoNote = `Open ${pr.role} pair: ${cand.champ.name} + ${partnerName} (${bestAvailDuo.wins}W-${bestAvailDuo.games - bestAvailDuo.wins}L, n=${bestAvailDuo.games})`;
          break;
        }
      }
    }

    // Strict Pro LoL Rule Guardrail:
    // - Phase 1 (Picks 1-3, before Phase 2 Bans): Universal Phase-2 Ban Risk % blended with opponent tendency
    // - Phase 2 (Picks 4-5, after all 10 bans): NEVER show ban risk; show Enemy steal risk ONLY if opponent still has picks & shares open role
    let holdRisk: CandidateRiskBadge | null = null;
    if (draftPhase === "PHASE_1") {
      const openN =
        cand.champ.openAtPhase2 ?? Math.max(1, idx.totalProGames - cand.champ.p1BlindGames);
      const bannedP2 = cand.champ.bannedInPhase2 ?? 0;
      const universalRate = (bannedP2 + 10 * idx.globalP2BanPrior) / (openN + 10);
      let blendedRate = universalRate;
      if (oppTeam && oppTeam.games >= 8) {
        const oppP2Hit = oppTeam.phase2Bans.find((b) => b.champ === cand.champ.name);
        if (oppP2Hit && oppP2Hit.count > 0) {
          const openShare = clamp(openN / idx.totalProGames, 0.18, 1.0);
          const estOppOpen = Math.max(oppP2Hit.count, Math.round(oppTeam.games * openShare));
          const oppRate = oppP2Hit.count / estOppOpen;
          blendedRate = universalRate * 0.7 + oppRate * 0.3;
        } else if (oppTeam.games >= 15) {
          blendedRate = universalRate * 0.92;
        }
      }
      const riskPct = Math.max(1, Math.min(95, Math.round(blendedRate * 100)));
      const tier: CandidateRiskBadge["tier"] =
        riskPct >= 18 ? "HIGH" : riskPct >= 10 ? "MODERATE" : "LOW";
      const label =
        tier === "LOW"
          ? `Safe to hold · ${riskPct}% P2 ban risk (n=${openN})`
          : `If held: ${riskPct}% P2 ban risk (n=${openN})`;
      holdRisk = {
        kind: "P2_BAN_RISK",
        riskPct,
        sampleN: openN,
        tier,
        label,
      };
    } else if (oppOpen.length > 0 && oppOpen.includes(cand.role)) {
      const oppRolePlayer = oppSlots.find((s) => !s.champ && s.role === cand.role)?.playerName;
      const oppHit = getPoolHit(idx, oppTeamName, cand.champ.name, cand.role, oppRolePlayer);
      const oppPlayerGames = oppTeam
        ? oppRolePlayer
          ? oppTeam.players.find((p) => p.name === oppRolePlayer)?.games || oppTeam.games
          : oppTeam.games
        : 0;
      const oppComfortRate = oppHit && oppPlayerGames > 0 ? oppHit.games / oppPlayerGames : 0;
      const unbannedGames = Math.max(20, idx.totalProGames - cand.champ.bans);
      const globalContestRate = cand.champ.games / unbannedGames;
      const oppSafeLeft = countOpenRoleOptions(cand.role, oppTeamName, nextMask, idx, oppRolePlayer);
      const pinchBoost = oppSafeLeft <= 1 ? 0.14 : oppSafeLeft === 2 ? 0.07 : 0;
      const rawSteal = clamp(
        globalContestRate * 1.25 + oppComfortRate * 0.75 + pinchBoost,
        0.04,
        0.88
      );
      const riskPct = Math.round(rawSteal * 100);
      const tier: CandidateRiskBadge["tier"] =
        riskPct >= 30 ? "HIGH" : riskPct >= 15 ? "MODERATE" : "LOW";
      const label =
        oppHit && oppHit.games > 0
          ? `Enemy steal risk · ${riskPct}% (${oppTeamName} ${oppHit.games}g)`
          : `Enemy steal risk · ${riskPct}% (${cand.role} open)`;
      holdRisk = {
        kind: "ENEMY_STEAL_RISK",
        riskPct,
        sampleN: cand.champ.games,
        tier,
        label,
      };
    }

    const nextBurnedCount = Math.min(50, board.burnedChamps.length + 10);
    const fearlessRipple =
      board.gameNumber >= 5
        ? `Final Game 5 (${board.burnedChamps.length} burned): locking ${cand.champ.name} leaves ${oppTeamName} ${enemyTargetRole ? `${afterBanSafe} ${enemyTargetRole} safe picks` : "zero open pivots"}.`
        : `Bo5 Ripple: ${board.burnedChamps.length} burned now → ~${nextBurnedCount} burned by Game ${board.gameNumber + 1}; locking ${cand.champ.name} & pinching ${enemyTargetRole ?? "flex"} squeezes ${oppTeamName}'s late-series pool.`;

    const ov = getOverride(overrideMap, cand.champ.name, cand.role);
    const roleOverrideKey = `${canonicalChampionKey(cand.champ.name)}|${cand.role}`;
    const wildcardOverrideKey = `${canonicalChampionKey(cand.champ.name)}|*`;
    const withoutCandidateOverride = new Map(overrideMap);
    withoutCandidateOverride.delete(overrideMap.has(roleOverrideKey) ? roleOverrideKey : wildcardOverrideKey);
    const withoutCandidateOverrideEval = ov
      ? evaluateBoard(
          nextC9,
          oppSlots,
          board.c9Side,
          c9TeamName,
          oppTeamName,
          board.gameNumber,
          data,
          idx,
          withoutCandidateOverride
        )
      : null;
    const candidatePoolHit = getPoolHit(
      idx,
      c9TeamName,
      cand.champ.name,
      cand.role,
      c9Slots.find((slot) => !slot.champ && slot.role === cand.role)?.playerName
    );

    return {
      champ: cand.champ.name,
      role: cand.role,
      isFlex: cand.isFlex,
      subtitle: cand.champ.subtitle,
      winProbPct,
      winDeltaPct,
      safeFloorPct,
      punishCeilingPct,
      hits: cand.champ.wins,
      sampleN: cand.champ.games,
      playerHits: candidatePoolHit?.wins ?? 0,
      playerSampleN: candidatePoolHit?.games ?? 0,
      isSmallSampleFallback: cand.champ.games < 8 || ev.sampleN < 12,
      scrimAdjusted: Boolean(ov),
      scrimMode: ov?.mode ?? null,
      scrimDeltaPct: withoutCandidateOverrideEval
        ? round2((ev.prob - withoutCandidateOverrideEval.prob) * 100)
        : null,
      branchTargetRole: enemyTargetRole,
      branchBanTargets,
      branchBlind,
      branchHold,
      howToWin,
      duoNote,
      removedCounters,
      fearlessRipple,
      draftPhase,
      holdRisk,
      compProfile,
      rift: {
        patchMajor,
        c9OpeningSector,
        c9VectorLabel: `${cand.champ.name} · ${sectorLabel(c9OpeningSector)}`,
        enemySeveredSector,
        enemySeveredLabel: enemyTargetRole
          ? `${oppTeamName} ${enemyTargetRole} Setup Severed`
          : `${oppTeamName} Draft Counter-Closed`,
        supportEvidenceN: cand.champ.games,
        supportWins: cand.champ.wins,
        supportScope: "GLOBAL_CHAMPION" as const,
        controlWardSector: cwSector,
        objectiveLabel: patchObj.atakhan.count > 0 ? "Grubs / Atakhan Meta" : "Grubs / Dragon Tempo",
        objectiveClockText: `Grubs ${formatClock(patchObj.voidgrubs.medianClockSec)} · Drag ${formatClock(patchObj.dragons.medianClockSec)}`,
        hasAtakhan: patchObj.atakhan.count > 0,
      },
    };
  });

  scoredCandidates.sort(
    (a, b) =>
      b.winProbPct - a.winProbPct ||
      b.winDeltaPct - a.winDeltaPct ||
      a.champ.localeCompare(b.champ) ||
      a.role.localeCompare(b.role)
  );
  const top3: SolverCandidate[] = scoredCandidates.slice(0, 3).map((c, i) => ({
    ...c,
    rank: (i + 1) as 1 | 2 | 3,
  }));

  // Fallback Rift projection for completed 5/5 locked boards (so G1-G3 & finished drafts show real GRID stats)
  const lockedSectors: Record<SectorKey, number> = {
    TOP_LANE: 0,
    TOP_RIVER: 0,
    MID_LANE: 0,
    BOT_RIVER: 0,
    BOT_LANE: 0,
  };
  for (const s of c9Slots) {
    if (!s.champ) continue;
    const c = idx.champByName.get(s.champ);
    if (!c) continue;
    (Object.keys(lockedSectors) as SectorKey[]).forEach((k) => {
      lockedSectors[k] += c.earlySectors[k] ?? 0;
    });
  }
  const lockedOpeningSector = topSector(lockedSectors, "JGL");
  const lockedEnemySector: SectorKey =
    lockedOpeningSector === "TOP_RIVER" ? "BOT_RIVER" : "TOP_RIVER";
  const lockedRift: RiftProjection = {
    patchMajor,
    c9OpeningSector: lockedOpeningSector,
    c9VectorLabel:
      c9LockedCount >= 5
        ? `Locked 5-Man · ${sectorLabel(lockedOpeningSector)}`
        : `${c9TeamName} · ${sectorLabel(lockedOpeningSector)}`,
    enemySeveredSector: lockedEnemySector,
    enemySeveredLabel:
      oppLockedCount >= 5
        ? `${oppTeamName} 5-Man Draft Locked`
        : `${oppTeamName} Setup Contested`,
    supportEvidenceN: 0,
    supportWins: 0,
    supportScope: "NONE",
    controlWardSector: lockedOpeningSector,
    objectiveLabel: patchObj.atakhan.count > 0 ? "Grubs / Atakhan Meta" : "Grubs / Dragon Tempo",
    objectiveClockText: `Grubs ${formatClock(patchObj.voidgrubs.medianClockSec)} · Drag ${formatClock(patchObj.dragons.medianClockSec)}`,
    hasAtakhan: patchObj.atakhan.count > 0,
  };

  const t1 = typeof performance !== "undefined" ? performance.now() : Date.now();
  const baseWinProbPct = liveWinProb.c9WinPct;
  const bluePickCount = board.bluePicks.filter((slot) => Boolean(slot.champ)).length;
  const redPickCount = board.redPicks.filter((slot) => Boolean(slot.champ)).length;
  const draftComplete = bluePickCount === 5 && redPickCount === 5;
  const nextTurn = getNextDraftTurn(
    board.blueBans,
    board.redBans,
    board.bluePicks,
    board.redPicks,
    board.firstPickSide ?? "blue"
  );
  const focusedBanIsEmpty =
    board.activeTarget.kind === "ban" &&
    !(board.activeTarget.side === "B" ? board.blueBans : board.redBans)[
      board.activeTarget.slotIndex
    ];
  const banRecommendations: BanRecommendation[] = [];
  if (nextTurn?.kind === "ban" || focusedBanIsEmpty) {
    const actingSide: TeamSide =
      nextTurn?.kind === "ban" ? nextTurn.side : board.activeTarget.side;
    const banSlotIndex =
      nextTurn?.kind === "ban" ? nextTurn.slotIndex : board.activeTarget.slotIndex;
    const targetSide: TeamSide = actingSide === "B" ? "R" : "B";
    const targetSlots = targetSide === "B" ? board.bluePicks : board.redPicks;
    const targetTeamName = targetSide === "B" ? board.blueTeamName : board.redTeamName;
    const scoredBans = new Map<string, { recommendation: BanRecommendation; score: number }>();
    for (const role of openRoles(targetSlots)) {
      const targets = getOpponentRoleBanTargets(role, targetSlots, targetTeamName, availMask, idx);
      for (const target of targets.slice(0, 3)) {
        const key = `${target.champ}|${role}`;
        scoredBans.set(key, {
          recommendation: {
            actingSide,
            banSlotIndex,
            champ: target.champ,
            role,
            opponentGames: target.oppGames,
            opponentWins: target.oppWins,
            label: target.oppGames > 0
              ? `Ban ${target.champ} · ${targetTeamName} ${role} (${target.oppWins}W-${target.oppGames - target.oppWins}L, n=${target.oppGames})`
              : `Ban ${target.champ} · ${targetTeamName} ${role} comfort`,
          },
          score: target.score,
        });
      }
    }
    banRecommendations.push(
      ...[...scoredBans.values()]
        .sort((a, b) => b.score - a.score || a.recommendation.champ.localeCompare(b.recommendation.champ))
        .slice(0, 3)
        .map((item) => item.recommendation)
    );
  }

  return {
    elapsedMs: Math.round((t1 - t0) * 100) / 100,
    nodesVisited,
    ttHits,
    baseWinProbPct,
    liveWinProb,
    compProfile: top3[0]?.compProfile ?? baseCompProfile,
    lockedCompProfile: baseCompProfile,
    lockedRift,
    safeFloorPct: top3[0]?.safeFloorPct ?? baseWinProbPct,
    punishCeilingPct: top3[0]?.punishCeilingPct ?? baseWinProbPct,
    pinchAlerts,
    duoFractures,
    draftComplete,
    nextTurn,
    banRecommendations,
    candidates: top3,
  };
}

/**
 * Measures the actual effective percentage-point shift produced by a specific Scrim-Hot / Patch-Nerf
 * override on our side's draft probability.
 */
export function measureEffectiveOverrideShiftPct(
  board: DraftBoardState,
  data: GridAggregates,
  allOverrides: readonly ScrimOverride[],
  targetOverride: ScrimOverride
): number {
  const idx = getIndexes(data);
  const cInfo = idx.champByName.get(targetOverride.champ);
  if (!cInfo) return 0;

  const targetKey = `${canonicalChampionKey(targetOverride.champ)}|${targetOverride.role ?? "*"}`;
  const withoutTarget = allOverrides.filter(
    (ov) => `${canonicalChampionKey(ov.champ)}|${ov.role ?? "*"}` !== targetKey
  );

  const ourSlots = board.c9Side === "B" ? board.bluePicks : board.redPicks;
  const alreadyPicked = ourSlots.some(
    (s) =>
      s.champ === cInfo.name &&
      (!targetOverride.role || s.role === targetOverride.role)
  );

  let evalBoard = board;
  if (!alreadyPicked) {
    const targetRole = targetOverride.role ?? cInfo.primaryRole;
    const nextSlots = ourSlots.map((s) => ({ ...s }));
    const openRoleIdx = nextSlots.findIndex((s) => !s.champ && s.role === targetRole);
    const anyOpenIdx = openRoleIdx >= 0 ? openRoleIdx : nextSlots.findIndex((s) => !s.champ);
    if (anyOpenIdx >= 0) {
      nextSlots[anyOpenIdx] = {
        ...nextSlots[anyOpenIdx],
        champ: cInfo.name,
        role: targetRole,
        flex: cInfo.flexRoles.length > 1,
      };
      evalBoard =
        board.c9Side === "B"
          ? { ...board, bluePicks: nextSlots }
          : { ...board, redPicks: nextSlots };
    }
  }

  const withOv = computeLiveDraftWinProb(evalBoard, data, allOverrides);
  const withoutOv = computeLiveDraftWinProb(evalBoard, data, withoutTarget);
  return round2(withOv.c9WinPct - withoutOv.c9WinPct);
}
