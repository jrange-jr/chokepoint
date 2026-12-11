import type { ScrimOverride } from "./types";

const STORAGE_KEY = "chokepoint_scrim_overrides_v1";

export const DEFAULT_SCRIM_PRESETS: ScrimOverride[] = [
  {
    champ: "Nocturne",
    mode: "HOT",
    role: "JGL",
    deltaPct: 2.5,
    note: "Blaber scrim priority (global dive)",
  },
  {
    champ: "Orianna",
    mode: "HOT",
    role: "MID",
    deltaPct: 2.0,
    note: "Mid lane control scrim comfort",
  },
  {
    champ: "Rakan",
    mode: "POCKET",
    role: "SUP",
    deltaPct: 2.2,
    note: "Vulcan engage pocket",
  },
];

export function loadScrimOverrides(): ScrimOverride[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ScrimOverride[]) : [];
  } catch {
    return [];
  }
}

export function saveScrimOverrides(overrides: readonly ScrimOverride[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(overrides));
  } catch {
    // Ignore storage quota errors cleanly
  }
}
