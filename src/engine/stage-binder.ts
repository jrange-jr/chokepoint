import type { TeamRole } from "./grid-invariants";
import type {
  ChampionAggregate,
  DraftBoardState,
  DraftSlotAssignment,
  TeamAggregate,
} from "./types";

export type StageBinderSectionKey =
  | "draftBoard"
  | "primaryCall"
  | "burnedLedger"
  | "earlyRiftMacro"
  | "enemyTendencies"
  | "coreItemsGd14";

export type StageBinderConfig = Record<StageBinderSectionKey, boolean>;

export interface StageBinderSectionMeta {
  key: StageBinderSectionKey;
  label: string;
  description: string;
  defaultEnabled: boolean;
}

export const STAGE_BINDER_STORAGE_KEY = "chokepoint_stage_binder_v1";

export const STAGE_BINDER_SECTIONS: readonly StageBinderSectionMeta[] = [
  {
    key: "draftBoard",
    label: "Draft Board & Empirical Draft Edge",
    description: "Blue/Red bans, 1–5 role slots, Comp Profile & historical draft estimate",
    defaultEnabled: true,
  },
  {
    key: "primaryCall",
    label: "#1 CHOKEPOINT Call + Branch A/B + Ban/Steal Risk",
    description: "Primary pick call, Floor/Ceiling spread, Phase-1/2 risk & 2-branch pinch script",
    defaultEnabled: true,
  },
  {
    key: "burnedLedger",
    label: "Burned Fearless Ledger",
    description: "All champions locked out across prior games in this Hard Fearless series",
    defaultEnabled: true,
  },
  {
    key: "earlyRiftMacro",
    label: "Early Rift Macro (1st Grubs / 1st Drag & Opening Vector)",
    description: "Opening map vector, severed enemy setup, 1st Grubs/Drag % & patch clocks",
    defaultEnabled: true,
  },
  {
    key: "enemyTendencies",
    label: "Enemy Repeat Tendencies & Open Role Threats",
    description: "Opponent repeated picks/bans & remaining safe-blind pinch alerts",
    defaultEnabled: true,
  },
  {
    key: "coreItemsGd14",
    label: "Core Items & Player GD@14",
    description: "Optional deeper macro strip: player GD@14 & historical GRID Core Items",
    defaultEnabled: false,
  },
];

export const DEFAULT_STAGE_BINDER_CONFIG: Readonly<StageBinderConfig> = {
  draftBoard: true,
  primaryCall: true,
  burnedLedger: true,
  earlyRiftMacro: true,
  enemyTendencies: true,
  coreItemsGd14: false,
};

export function createDefaultStageBinderConfig(): StageBinderConfig {
  return { ...DEFAULT_STAGE_BINDER_CONFIG };
}

export function normalizeStageBinderConfig(raw: unknown): StageBinderConfig {
  const base = createDefaultStageBinderConfig();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return base;
  }
  const obj = raw as Record<string, unknown>;
  for (const sec of STAGE_BINDER_SECTIONS) {
    if (typeof obj[sec.key] === "boolean") {
      base[sec.key] = obj[sec.key] as boolean;
    }
  }
  return base;
}

export function toggleStageBinderSection(
  config: StageBinderConfig,
  key: StageBinderSectionKey
): StageBinderConfig {
  return {
    ...config,
    [key]: !config[key],
  };
}

export function isDefaultStageBinderConfig(config: StageBinderConfig): boolean {
  return STAGE_BINDER_SECTIONS.every(
    (sec) => config[sec.key] === DEFAULT_STAGE_BINDER_CONFIG[sec.key]
  );
}

export function countEnabledStageBinderSections(config: StageBinderConfig): number {
  let count = 0;
  for (const sec of STAGE_BINDER_SECTIONS) {
    if (config[sec.key]) count += 1;
  }
  return count;
}

export function loadStageBinderConfig(
  storage?: Pick<Storage, "getItem"> | null
): StageBinderConfig {
  const target =
    storage !== undefined
      ? storage
      : typeof window !== "undefined"
      ? window.localStorage
      : null;
  if (!target) return createDefaultStageBinderConfig();
  try {
    const raw = target.getItem(STAGE_BINDER_STORAGE_KEY);
    if (!raw) return createDefaultStageBinderConfig();
    return normalizeStageBinderConfig(JSON.parse(raw));
  } catch {
    return createDefaultStageBinderConfig();
  }
}

export function saveStageBinderConfig(
  config: StageBinderConfig,
  storage?: Pick<Storage, "setItem"> | null
): void {
  const target =
    storage !== undefined
      ? storage
      : typeof window !== "undefined"
      ? window.localStorage
      : null;
  if (!target) return;
  try {
    target.setItem(STAGE_BINDER_STORAGE_KEY, JSON.stringify(normalizeStageBinderConfig(config)));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export interface StageBinderCoreItemRow {
  role: TeamRole | null;
  playerName: string;
  avgGD14: number | null;
  isLocked: boolean;
  refChamp: string | null;
  items: string[];
}

export function buildStageBinderUnavailableSet(board: DraftBoardState): Set<string> {
  const unavailable = new Set<string>();
  for (const ch of board.burnedChamps) {
    if (ch && ch.trim()) unavailable.add(ch.trim());
  }
  for (const ch of [...board.blueBans, ...board.redBans]) {
    if (ch && ch.trim()) unavailable.add(ch.trim());
  }
  for (const slot of [...board.bluePicks, ...board.redPicks]) {
    if (slot.champ && slot.champ.trim()) unavailable.add(slot.champ.trim());
  }
  return unavailable;
}

export function resolveStageBinderCoreItemRows(
  board: DraftBoardState,
  team: TeamAggregate | undefined,
  slots: readonly DraftSlotAssignment[],
  champMap: ReadonlyMap<string, ChampionAggregate>
): StageBinderCoreItemRow[] {
  const unavailable = buildStageBinderUnavailableSet(board);
  const unavailableLower = new Set([...unavailable].map((s) => s.toLowerCase()));
  const usedOpenReminders = new Set<string>();

  return slots.map((slot) => {
    const pProf =
      team?.players.find(
        (p) =>
          (slot.playerName && p.name === slot.playerName) ||
          (!slot.playerName && p.isStarter && p.role === slot.role)
      ) ??
      team?.players.find((p) => !slot.playerName && p.role === slot.role);

    let refChamp: string | null = null;
    const isLocked = Boolean(slot.champ);

    if (slot.champ) {
      refChamp = slot.champ;
    } else if (pProf) {
      for (const cp of pProf.pool) {
        const key = cp.champ.trim().toLowerCase();
        if (!key) continue;
        if (unavailableLower.has(key) || usedOpenReminders.has(key)) continue;
        usedOpenReminders.add(key);
        refChamp = cp.champ;
        break;
      }
    }

    const items = refChamp
      ? (champMap.get(refChamp)?.coreItems ?? []).slice(0, 3).map((it) => it.name)
      : [];

    return {
      role: slot.role,
      playerName: slot.playerName ?? pProf?.name ?? "",
      avgGD14: typeof pProf?.avgGD14 === "number" ? pProf.avgGD14 : null,
      isLocked,
      refChamp,
      items,
    };
  });
}
