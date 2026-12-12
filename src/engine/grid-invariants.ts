export type TeamSide = "B" | "R";
export type DraftActionKind = "ban" | "pick";
export type FirstPickSide = "blue" | "red";

export type GridDraftEvent =
  | {
      type: "team-banned-character" | "team-!banned-character";
      side: TeamSide;
      characterId: string;
    }
  | {
      type: "team-picked-character" | "team-!picked-character";
      side: TeamSide;
      characterId: string;
    };

export interface DraftAction {
  side: TeamSide;
  kind: DraftActionKind;
  characterId: string;
}

export interface DraftSlot {
  side: TeamSide;
  kind: DraftActionKind;
  label: string;
}

export interface NextDraftTurn extends DraftSlot {
  step: number;
  slotIndex: number;
}

export interface DraftStep {
  step: number;
  slot: DraftSlot;
  action: DraftAction | null;
}

export interface InvariantIssue {
  code: string;
  message: string;
  game?: number;
  step?: number;
  index?: number;
}

export interface DraftReversalResult {
  actions: DraftAction[];
  issues: InvariantIssue[];
}

export interface DraftValidationResult {
  valid: boolean;
  steps: DraftStep[];
  issues: InvariantIssue[];
}

const slot = (side: TeamSide, kind: DraftActionKind, label: string): DraftSlot => ({
  side,
  kind,
  label,
});

export const DRAFT_SCHEDULE: readonly DraftSlot[] = [
  slot("B", "ban", "B1"),
  slot("R", "ban", "R1"),
  slot("B", "ban", "B2"),
  slot("R", "ban", "R2"),
  slot("B", "ban", "B3"),
  slot("R", "ban", "R3"),
  slot("B", "pick", "B1"),
  slot("R", "pick", "R1"),
  slot("R", "pick", "R2"),
  slot("B", "pick", "B2"),
  slot("B", "pick", "B3"),
  slot("R", "pick", "R3"),
  slot("R", "ban", "R4"),
  slot("B", "ban", "B4"),
  slot("R", "ban", "R5"),
  slot("B", "ban", "B5"),
  slot("R", "pick", "R4"),
  slot("B", "pick", "B4"),
  slot("B", "pick", "B5"),
  slot("R", "pick", "R5"),
];

export function getDraftSchedule(firstPickSide: FirstPickSide = "blue"): readonly DraftSlot[] {
  if (firstPickSide === "blue") return DRAFT_SCHEDULE;
  return DRAFT_SCHEDULE.map((draftSlot) => ({
    ...draftSlot,
    side: draftSlot.side === "B" ? "R" : "B",
    label: `${draftSlot.side === "B" ? "R" : "B"}${draftSlot.label.slice(1)}`,
  }));
}

export function getNextDraftTurn(
  blueBans: readonly (string | null)[],
  redBans: readonly (string | null)[],
  bluePicks: readonly { champ: string | null }[],
  redPicks: readonly { champ: string | null }[],
  firstPickSide: FirstPickSide = "blue"
): NextDraftTurn | null {
  const actionCounts: Record<TeamSide, Record<DraftActionKind, number>> = {
    B: {
      ban: blueBans.filter(Boolean).length,
      pick: bluePicks.filter((pick) => Boolean(pick.champ)).length,
    },
    R: {
      ban: redBans.filter(Boolean).length,
      pick: redPicks.filter((pick) => Boolean(pick.champ)).length,
    },
  };
  const nextIndexes: Record<TeamSide, Record<DraftActionKind, number>> = {
    B: { ban: 0, pick: 0 },
    R: { ban: 0, pick: 0 },
  };
  for (const [stepIndex, draftSlot] of getDraftSchedule(firstPickSide).entries()) {
    const slotIndex = nextIndexes[draftSlot.side][draftSlot.kind]++;
    if (slotIndex >= actionCounts[draftSlot.side][draftSlot.kind]) {
      return { ...draftSlot, step: stepIndex + 1, slotIndex };
    }
  }
  return null;
}

function describeEvent(event: GridDraftEvent): {
  action: DraftAction;
  reversal: boolean;
} {
  switch (event.type) {
    case "team-banned-character":
      return { action: { side: event.side, kind: "ban", characterId: event.characterId }, reversal: false };
    case "team-!banned-character":
      return { action: { side: event.side, kind: "ban", characterId: event.characterId }, reversal: true };
    case "team-picked-character":
      return { action: { side: event.side, kind: "pick", characterId: event.characterId }, reversal: false };
    case "team-!picked-character":
      return { action: { side: event.side, kind: "pick", characterId: event.characterId }, reversal: true };
  }
}

export function applyDraftReversals(events: readonly GridDraftEvent[]): DraftReversalResult {
  const actions: DraftAction[] = [];
  const issues: InvariantIssue[] = [];

  events.forEach((event, index) => {
    const { action, reversal } = describeEvent(event);
    if (!action.characterId.trim()) {
      issues.push({ code: "empty-character-id", message: "Draft events require a character ID.", index });
      return;
    }

    if (!reversal) {
      actions.push(action);
      return;
    }

    let targetIndex = -1;
    for (let actionIndex = actions.length - 1; actionIndex >= 0; actionIndex -= 1) {
      const candidate = actions[actionIndex];
      if (
        candidate.side === action.side &&
        candidate.kind === action.kind &&
        candidate.characterId === action.characterId
      ) {
        targetIndex = actionIndex;
        break;
      }
    }
    if (targetIndex === -1) {
      issues.push({
        code: "orphan-draft-reversal",
        message: `Reversal has no active matching ${action.kind} for ${action.characterId}.`,
        index,
      });
      return;
    }
    actions.splice(targetIndex, 1);
  });

  return { actions, issues };
}

export function validateDraftState(
  events: readonly GridDraftEvent[],
  firstPickSide: FirstPickSide = "blue"
): DraftValidationResult {
  const { actions, issues } = applyDraftReversals(events);
  const schedule = getDraftSchedule(firstPickSide);
  if (actions.length !== schedule.length) {
    issues.push({
      code: "draft-step-count",
      message: `Expected exactly ${schedule.length} active draft actions; found ${actions.length}.`,
    });
  }

  schedule.forEach((expected, index) => {
    const action = actions[index];
    if (
      action &&
      (action.side !== expected.side || action.kind !== expected.kind)
    ) {
      issues.push({
        code: "draft-order-mismatch",
        message: `Step ${index + 1} must be ${expected.side} ${expected.kind} (${expected.label}).`,
        step: index + 1,
      });
    }
  });

  return {
    valid: issues.length === 0,
    steps: schedule.map((expected, index) => ({
      step: index + 1,
      slot: expected,
      action: actions[index] ?? null,
    })),
    issues,
  };
}

export interface HardFearlessGame {
  game: number;
  picks: readonly string[];
  bans?: readonly string[];
}

export function validateHardFearlessLockout(games: readonly HardFearlessGame[]): InvariantIssue[] {
  const issues: InvariantIssue[] = [];
  const seenGames = new Set<number>();
  const pickedInSeries = new Map<string, number>();

  games.forEach(({ game, picks }) => {
    if (!Number.isInteger(game) || game < 1 || game > 5) {
      issues.push({ code: "invalid-game-number", message: "Hard Fearless games must be numbered 1–5.", game });
    }
    if (seenGames.has(game)) {
      issues.push({ code: "duplicate-game-number", message: `Game ${game} is listed more than once.`, game });
    }
    seenGames.add(game);

    picks.forEach((characterId, index) => {
      if (!characterId.trim()) {
        issues.push({ code: "empty-character-id", message: "Picks require a character ID.", game, index });
        return;
      }
      const priorGame = pickedInSeries.get(characterId);
      if (priorGame !== undefined) {
        issues.push({
          code: "fearless-pick-reused",
          message: `${characterId} was already picked in Game ${priorGame}; picks stay locked for Games 1–5.`,
          game,
          index,
        });
      } else {
        pickedInSeries.set(characterId, game);
      }
    });
  });

  return issues;
}

export type TeamRole = "TOP" | "JGL" | "MID" | "BOT" | "SUP";

export interface RoleAssignment {
  characterId: string;
  role: TeamRole;
  flex?: boolean;
}

export function validateRoleLegality(assignments: readonly RoleAssignment[]): InvariantIssue[] {
  const issues: InvariantIssue[] = [];
  const roleCounts = new Map<TeamRole, { count: number; hasFlex: boolean }>();

  assignments.forEach(({ characterId, role, flex = false }, index) => {
    if (!characterId.trim()) {
      issues.push({ code: "empty-character-id", message: "Role assignments require a character ID.", index });
    }

    const current = roleCounts.get(role);
    if (current && (current.count >= 2 || (!current.hasFlex && !flex))) {
      issues.push({
        code: "role-locked-duplicate",
        message: `${role} is already assigned; duplicate role assignments require an explicit flex and are limited to two picks.`,
        index,
      });
    }
    roleCounts.set(role, {
      count: (current?.count ?? 0) + 1,
      hasFlex: Boolean(current?.hasFlex || flex),
    });
  });

  return issues;
}