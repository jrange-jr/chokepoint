const GOLD_DEFICIT_THRESHOLD = 1500;

export function getTeamGoldSnapshotAt14(gameState) {
  const clock = gameState?.clock?.currentSeconds;
  if (
    typeof clock !== "number" ||
    clock < 810 ||
    clock > 870 ||
    !Array.isArray(gameState.teams) ||
    gameState.teams.length !== 2
  ) {
    return null;
  }

  const teams = [];
  for (const team of gameState.teams) {
    if (
      !team?.id ||
      typeof team.money !== "number" ||
      !Number.isFinite(team.money) ||
      team.money < 0 ||
      !Array.isArray(team.players) ||
      team.players.length !== 5
    ) {
      return null;
    }
    const playerGold = team.players.map((player) => player?.money);
    if (playerGold.some((gold) => typeof gold !== "number" || !Number.isFinite(gold) || gold < 0)) return null;
    const summedPlayerGold = playerGold.reduce((sum, gold) => sum + gold, 0);
    if (summedPlayerGold !== team.money) return null;
    teams.push({
      teamId: team.id,
      totalGold: team.money,
    });
  }
  return teams;
}

export function createTeamBehavioralAccumulator() {
  return {
    goldDeficit14: {
      trailing: { wins: 0, games: 0 },
      ahead: { wins: 0, games: 0 },
    },
    seriesComfort: {
      g12: { picks: 0, repeatPicks: 0 },
      g35: { picks: 0, repeatPicks: 0 },
    },
  };
}

export function recordGoldDeficitResult(accumulator, goldDifference, won) {
  if (!Number.isFinite(goldDifference)) return;
  const split =
    goldDifference < -GOLD_DEFICIT_THRESHOLD
      ? accumulator.goldDeficit14.trailing
      : goldDifference > GOLD_DEFICIT_THRESHOLD
        ? accumulator.goldDeficit14.ahead
        : null;
  if (!split) return;
  split.games += 1;
  if (won) split.wins += 1;
}

export function recordComfortPick(accumulator, gameNumber, isRepeatPick) {
  const split = gameNumber >= 1 && gameNumber <= 2
    ? accumulator.seriesComfort.g12
    : gameNumber >= 3 && gameNumber <= 5
      ? accumulator.seriesComfort.g35
      : null;
  if (!split) return;
  split.picks += 1;
  if (isRepeatPick) split.repeatPicks += 1;
}

export function summarizeTeamBehavior(accumulator) {
  const summarizeRate = (wins, games) => ({
    wins,
    games,
    winRate: games ? Math.round((wins / games) * 1000) / 1000 : null,
  });
  const summarizeRepeats = ({ picks, repeatPicks }) => ({
    picks,
    repeatPicks,
    repeatRate: picks ? Math.round((repeatPicks / picks) * 1000) / 1000 : null,
  });
  const g12 = summarizeRepeats(accumulator.seriesComfort.g12);
  const g35 = summarizeRepeats(accumulator.seriesComfort.g35);

  return {
    goldDeficit14: {
      trailing: summarizeRate(
        accumulator.goldDeficit14.trailing.wins,
        accumulator.goldDeficit14.trailing.games
      ),
      ahead: summarizeRate(
        accumulator.goldDeficit14.ahead.wins,
        accumulator.goldDeficit14.ahead.games
      ),
    },
    seriesComfort: {
      g12,
      g35,
      repeatRateChange:
        g12.repeatRate === null || g35.repeatRate === null
          ? null
          : Math.round((g35.repeatRate - g12.repeatRate) * 1000) / 1000,
    },
  };
}