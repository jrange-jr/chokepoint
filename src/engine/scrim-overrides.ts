import type { TeamRole } from "./grid-invariants";
import type { ChampionAggregate, ScrimOverride } from "./types";

const STORAGE_KEY = "chokepoint_scrim_overrides_v1";
const ROLES = new Set<TeamRole>(["TOP", "JGL", "MID", "BOT", "SUP"]);
const MODES = new Set<ScrimOverride["mode"]>(["HOT", "POCKET", "NERF", "TARGET_BAN"]);

export const DEFAULT_SCRIM_PRESETS: ScrimOverride[] = [];

export function normalizeScrimOverrides(
  input: readonly unknown[],
  champions: readonly Pick<ChampionAggregate, "name">[]
): ScrimOverride[] {
  const canonicalByKey = new Map(champions.map((champion) => [champion.name.trim().toLocaleLowerCase("en-US"), champion.name]));
  const overrides = new Map<string, ScrimOverride>();
  for (const raw of input) {
    if (!raw || typeof raw !== "object") continue;
    const candidate = raw as Partial<ScrimOverride>;
    if (
      typeof candidate.champ !== "string" ||
      typeof candidate.deltaPct !== "number" ||
      !Number.isFinite(candidate.deltaPct)
    ) continue;
    if (!candidate.mode || !MODES.has(candidate.mode)) continue;
    const champ = canonicalByKey.get(candidate.champ.trim().toLocaleLowerCase("en-US"));
    if (!champ) continue;
    if (candidate.role !== undefined && !ROLES.has(candidate.role)) continue;
    if (Math.abs(candidate.deltaPct) > 10) continue;
    const isNegative = candidate.mode === "NERF" || candidate.mode === "TARGET_BAN";
    const deltaPct = (isNegative ? -1 : 1) * Math.abs(candidate.deltaPct);
    const role = candidate.role;
    const key = `${champ.toLocaleLowerCase("en-US")}|${role ?? "*"}`;
    overrides.set(key, {
      champ,
      mode: candidate.mode,
      ...(role ? { role } : {}),
      deltaPct,
      ...(typeof candidate.note === "string" && candidate.note.trim()
        ? { note: candidate.note.trim().slice(0, 120) }
        : {}),
    });
  }
  return [...overrides.values()];
}

export function loadScrimOverrides(champions: readonly Pick<ChampionAggregate, "name">[] = []): ScrimOverride[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? normalizeScrimOverrides(parsed, champions) : [];
  } catch {
    return [];
  }
}

export function saveScrimOverrides(
  overrides: readonly ScrimOverride[],
  champions: readonly Pick<ChampionAggregate, "name">[] = []
): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(normalizeScrimOverrides(overrides, champions)));
  } catch {
    // Ignore storage quota errors cleanly
  }
}
