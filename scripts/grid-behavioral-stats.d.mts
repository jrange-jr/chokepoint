export interface GoldDeficitSplitAccumulator {
  wins: number;
  games: number;
}

export interface TeamBehavioralAccumulator {
  goldDeficit14: {
    trailing: GoldDeficitSplitAccumulator;
    ahead: GoldDeficitSplitAccumulator;
  };
  seriesComfort: {
    g12: { picks: number; repeatPicks: number };
    g35: { picks: number; repeatPicks: number };
  };
}

export function getTeamGoldSnapshotAt14(
  gameState: unknown
): Array<{ teamId: string | number; totalGold: number }> | null;
export function createTeamBehavioralAccumulator(): TeamBehavioralAccumulator;
export function recordGoldDeficitResult(
  accumulator: TeamBehavioralAccumulator,
  goldDifference: number,
  won: boolean
): void;
export function recordComfortPick(
  accumulator: TeamBehavioralAccumulator,
  gameNumber: number,
  isRepeatPick: boolean
): void;
export function summarizeTeamBehavior(accumulator: TeamBehavioralAccumulator): {
  goldDeficit14: {
    trailing: { games: number; wins: number; winRate: number | null };
    ahead: { games: number; wins: number; winRate: number | null };
  };
  seriesComfort: {
    g12: { picks: number; repeatPicks: number; repeatRate: number | null };
    g35: { picks: number; repeatPicks: number; repeatRate: number | null };
    repeatRateChange: number | null;
  };
};