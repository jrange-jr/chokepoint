import type { FirstPickSide, NextDraftTurn, TeamRole, TeamSide } from "./grid-invariants";

export type SectorKey = "TOP_LANE" | "TOP_RIVER" | "MID_LANE" | "BOT_RIVER" | "BOT_LANE";

export interface PatchObjectiveProfile {
  games: number;
  voidgrubs: { medianClockSec: number; avgPerGame: number };
  dragons: { medianClockSec: number; avgPerGame: number };
  riftHerald: { medianClockSec: number };
  baron: { medianClockSec: number };
  atakhan: { count: number; medianClockSec: number };
  turretPlates: {
    avgPerGame: number;
    allTiersAvgPerGame?: number;
    medianClockSec: number;
  };
  firstTower: { medianClockSec: number };
}

export interface CoreItemStat {
  id: string;
  name: string;
  count: number;
}

export interface ChampionAggregate {
  idx: number;
  name: string;
  games: number;
  wins: number;
  games15?: number;
  wins15?: number;
  games16?: number;
  wins16?: number;
  bans: number;
  roleCounts: Record<TeamRole, number>;
  primaryRole: TeamRole;
  flexRoles: TeamRole[];
  p1BlindGames: number;
  p1BlindWins: number;
  p1BlindByRole?: Partial<Record<TeamRole, { games: number; wins: number }>>;
  p2CounterGames: number;
  p2CounterWins: number;
  openAtPhase2: number;
  bannedInPhase2: number;
  avgGD10: number;
  avgGD14: number;
  avgLvlD10: number;
  avgLvlD14: number;
  lateWrDelta: number;
  earlySectors: Record<SectorKey, number>;
  cwSectors: Record<SectorKey, number>;
  coreItems?: CoreItemStat[];
  damageType?: "AD" | "AP" | "MIXED";
  isFrontline?: boolean;
  ddragonId?: string;
  ddragonKey?: string;
  ddragonVersion?: string;
  title?: string;
  archetype5: [number, number, number, number, number];
  subtitle: string;
}

export interface DuoAggregate {
  rolePair: "MID_JGL" | "BOT_SUP" | "TOP_JGL";
  a: string;
  b: string;
  games: number;
  wins: number;
  avgGD14: number;
  topRiverRate: number;
  botRiverRate: number;
}

export interface MatchupAggregate {
  role: TeamRole;
  a: string;
  b: string;
  games: number;
  wins: number;
  avgGD10: number;
  avgGD14: number;
}

export interface TeamPlayerPoolItem {
  champ: string;
  games: number;
  wins: number;
  p1BlindGames: number;
}

export interface TeamPlayerProfile {
  name: string;
  role: TeamRole;
  games: number;
  isStarter?: boolean;
  lastPlayedDate?: string;
  latestTeamName?: string;
  avgGD14?: number;
  pool: TeamPlayerPoolItem[];
}

export interface TeamBehavioralTendencies {
  goldDeficit14: {
    trailing: { games: number; wins: number; winRate: number | null };
    ahead: { games: number; wins: number; winRate: number | null };
  };
  seriesComfort: {
    g12: { picks: number; repeatPicks: number; repeatRate: number | null };
    g35: { picks: number; repeatPicks: number; repeatRate: number | null };
    repeatRateChange: number | null;
  };
}

export interface TeamAggregate {
  name: string;
  games: number;
  wins: number;
  g12WinRate: number;
  g35WinRate: number;
  phase1Bans: Array<{ champ: string; count: number }>;
  phase2Bans: Array<{ champ: string; count: number }>;
  topRepeatedPicks?: Array<{ champ: string; role: TeamRole; count: number; wins: number }>;
  fearlessByGame?: Array<{ game: number; games: number; wins: number; uniqueChamps: number }>;
  earlyObjectives?: {
    firstVoidgrubsPct: number;
    firstVoidgrubsN: number;
    firstDragonPct: number;
    firstDragonN: number;
  };
  behavioralTendencies: TeamBehavioralTendencies;
  earlySectors: Record<SectorKey, number>;
  players: TeamPlayerProfile[];
}

export interface ShowcaseDraftAction {
  side: TeamSide;
  kind: "ban" | "pick";
  characterId: string;
}

export interface ShowcasePlayer {
  name: string;
  role: TeamRole;
  char: string;
  nw14: number;
}

export interface ShowcaseTeam {
  name: string;
  side: TeamSide;
  won: boolean;
  players: ShowcasePlayer[];
}

export interface ShowcaseGame {
  seq: number;
  patch: string;
  duration: number;
  firstPickSide?: "blue" | "red";
  priorBurned: string[];
  draftActions: ShowcaseDraftAction[];
  teams: ShowcaseTeam[];
}

export interface ShowcaseSeries {
  seriesId: string;
  event: string;
  stage: string;
  scheduledStart: string;
  teamsLabel: string;
  games: ShowcaseGame[];
}

export interface GridAggregates {
  meta: {
    seriesCount: number;
    gamesCount: number;
    c9SeriesCount: number;
    patchRange: string;
    dateRange: string;
    latestPatch?: string;
    patchGames?: Record<string, number>;
    patch15Share?: number;
    patch16Share?: number;
    patchRecencyWeights?: Record<string, number>;
    goldAt14SnapshotGames?: number;
    goldAt14SnapshotWindowSec?: [number, number];
    duoRowsAvailable?: number;
    duoRowsTruncated?: number;
    matchupRowsAvailable?: number;
    matchupRowsTruncated?: number;
    backtest?: {
      modelName: string;
      trainingPatch: string;
      holdoutPatch: string;
      trainingGames: number;
      holdoutGames: number;
      sideBaselineBlueWinRate: number;
      fittedChampionScale: number;
      model: { brier: number; logLoss: number };
      sideBaseline: { brier: number; logLoss: number };
      brierImprovement: number;
      logLossImprovement: number;
    };
    compiledAt: string;
    roleInference: {
      totalPlayerGames: number;
      signalACoveragePct: number;
      signalBCoveragePct: number;
      consensusAgreementPct: number;
    };
    reversalsHandled: {
      banReversals: number;
      pickReversals: number;
      itemReversals: number;
    };
  };
  patchObjectives: {
    "15.x": PatchObjectiveProfile;
    "16.x": PatchObjectiveProfile;
  };
  fearlessShift: {
    g12: {
      games: number;
      uniqueChamps: number;
      blueWinRate: number;
      avgDurationSec: number;
      avgEarlyKills14: number;
    };
    g35: {
      games: number;
      uniqueChamps: number;
      blueWinRate: number;
      avgDurationSec: number;
      avgEarlyKills14: number;
    };
    byGame?: Array<{
      game: number;
      games: number;
      uniqueChamps: number;
      burnedAvg: number;
      blueWinRate: number;
      avgDurationSec: number;
      avgEarlyKills14: number;
    }>;
  };
  champions: ChampionAggregate[];
  duos: DuoAggregate[];
  matchups: MatchupAggregate[];
  teams: TeamAggregate[];
  showcaseSeries: ShowcaseSeries[];
}

export interface DraftSlotAssignment {
  champ: string | null;
  role: TeamRole | null;
  flex?: boolean;
  playerName?: string;
}

export interface DraftBoardState {
  seriesId: string;
  gameNumber: number;
  patch: string;
  c9Side: TeamSide;
  firstPickSide?: FirstPickSide;
  blueTeamName: string;
  redTeamName: string;
  burnedChamps: string[];
  blueBans: (string | null)[];
  redBans: (string | null)[];
  bluePicks: DraftSlotAssignment[];
  redPicks: DraftSlotAssignment[];
  activeTarget: { side: TeamSide; kind: "pick" | "ban"; slotIndex: number };
}

export interface NextGameRolePool {
  role: TeamRole;
  playerName: string | null;
  comfortPicksLeft: number | null;
  safeBlindsLeft: number | null;
  comfortChamps: string[];
  safeBlindChamps: string[];
}

export interface NextGamePoolSqueeze {
  nextGameNumber: number;
  burnedChamps: string[];
  roles: NextGameRolePool[];
}

export interface ScrimOverride {
  champ: string;
  mode: "HOT" | "POCKET" | "NERF" | "TARGET_BAN";
  role?: TeamRole;
  deltaPct: number;
  note?: string;
}

export interface PinchAlert {
  side: TeamSide;
  role: TeamRole;
  slotIndex: number;
  safeBlindsLeft: number;
  topBlindOptions: string[];
  severity: "CRITICAL" | "TIGHT";
  label: string;
}

export interface DuoFracture {
  rolePair: "MID_JGL" | "BOT_SUP" | "TOP_JGL";
  champs: [string, string];
  wins: number;
  games: number;
  avgGD14: number;
  status: "BROKEN" | "INTACT" | "THREATENED";
  note: string;
}

export interface RemovedCounterNote {
  counter: string;
  games: number;
  losses: number;
  reason: "burned" | "banned";
}

export interface CompProfileSummary {
  adCount: number;
  apCount: number;
  mixedCount: number;
  frontlineCount: number;
  totalPicked: number;
  warning: string | null;
}

export interface RiftProjection {
  patchMajor: "15.x" | "16.x";
  c9OpeningSector: SectorKey;
  c9VectorLabel: string;
  enemySeveredSector: SectorKey;
  enemySeveredLabel: string;
  supportEvidenceN: number;
  supportWins: number;
  supportScope: "GLOBAL_CHAMPION" | "NONE";
  controlWardSector: SectorKey;
  objectiveLabel: string;
  objectiveClockText: string;
  hasAtakhan: boolean;
}

export interface CandidateRiskBadge {
  kind: "P2_BAN_RISK" | "ENEMY_STEAL_RISK";
  riskPct: number;
  sampleN: number;
  tier: "HIGH" | "MODERATE" | "LOW";
  label: string;
}

export interface FlexRoleDistributionItem {
  role: TeamRole;
  games: number;
  sharePct: number;
}

export interface OffRoleNotice {
  champ: string;
  assignedRole: TeamRole;
  assignedSharePct: number;
  primaryRole: TeamRole;
  primarySharePct: number;
  moveTargetSlotIndex: number | null;
  swapTargetSlotIndex?: number | null;
  label: string;
}

export interface LiveDraftWinProb {
  blueWinPct: number;
  redWinPct: number;
  c9WinPct: number;
  sidePriorBluePct: number;
  breakdown: {
    sideBiasPct: number;
    champMetaPct: number;
    matchupSynergyPct: number;
    comfortDeltaPct: number;
    fearlessSqueezePct: number;
    scrimOverridePct: number;
  };
}

export interface SolverCandidate {
  rank: 1 | 2 | 3;
  champ: string;
  role: TeamRole;
  isFlex: boolean;
  subtitle: string;
  winProbPct: number;
  winDeltaPct: number;
  safeFloorPct: number;
  punishCeilingPct: number;
  hits: number;
  sampleN: number;
  playerHits: number;
  playerSampleN: number;
  isSmallSampleFallback: boolean;
  scrimAdjusted: boolean;
  scrimMode: ScrimOverride["mode"] | null;
  scrimDeltaPct: number | null;
  branchTargetRole: TeamRole | null;
  branchBanTargets: string[];
  branchBlind: string;
  branchHold: string;
  howToWin: string;
  duoNote: string | null;
  removedCounters: RemovedCounterNote[];
  fearlessRipple: string;
  draftPhase: "PHASE_1" | "PHASE_2";
  holdRisk: CandidateRiskBadge | null;
  compProfile: CompProfileSummary;
  rift: RiftProjection;
}

export interface BanRecommendation {
  actingSide: TeamSide;
  banSlotIndex: number;
  champ: string;
  role: TeamRole;
  opponentGames: number;
  opponentWins: number;
  label: string;
}

export interface SolverResult {
  elapsedMs: number;
  nodesVisited: number;
  ttHits: number;
  baseWinProbPct: number;
  liveWinProb: LiveDraftWinProb;
  compProfile: CompProfileSummary;
  lockedCompProfile: CompProfileSummary;
  lockedRift: RiftProjection;
  safeFloorPct: number;
  punishCeilingPct: number;
  pinchAlerts: PinchAlert[];
  duoFractures: DuoFracture[];
  draftComplete: boolean;
  nextTurn: NextDraftTurn | null;
  banRecommendations: BanRecommendation[];
  candidates: SolverCandidate[];
}

export interface UploadValidationError {
  row: number;
  code: string;
  message: string;
}

export interface UploadValidationResult {
  ok: boolean;
  errors: UploadValidationError[];
  seriesLabel?: string;
  gamesParsed?: number;
  reversalsApplied?: number;
  importedGames?: ShowcaseGame[];
}
