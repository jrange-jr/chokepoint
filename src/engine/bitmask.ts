import type { ChampionAggregate } from "./types";

/**
 * 192-bit champion availability bitmask backed by Uint32Array(6).
 * Bit i === 1 means champion idx i is available in the current game.
 * Supports up to 192 champions with O(1) bitwise set/clear/test and zero heap churn.
 */
export const BITMASK_WORDS = 6;
export const MAX_CHAMPIONS = BITMASK_WORDS * 32;

export function createBitmask(fillOnes = false): Uint32Array {
  const mask = new Uint32Array(BITMASK_WORDS);
  if (fillOnes) {
    mask.fill(0xffffffff);
  }
  return mask;
}

export function cloneBitmask(src: Uint32Array): Uint32Array {
  return new Uint32Array(src);
}

export function setBit(mask: Uint32Array, idx: number): void {
  if (idx < 0 || idx >= MAX_CHAMPIONS) return;
  mask[idx >>> 5] |= 1 << (idx & 31);
}

export function clearBit(mask: Uint32Array, idx: number): void {
  if (idx < 0 || idx >= MAX_CHAMPIONS) return;
  mask[idx >>> 5] &= ~(1 << (idx & 31));
}

export function hasBit(mask: Uint32Array, idx: number): boolean {
  if (idx < 0 || idx >= MAX_CHAMPIONS) return false;
  return (mask[idx >>> 5] & (1 << (idx & 31))) !== 0;
}

export function popcount(mask: Uint32Array): number {
  let total = 0;
  for (let w = 0; w < mask.length; w += 1) {
    let v = mask[w] >>> 0;
    while (v !== 0) {
      v &= v - 1;
      total += 1;
    }
  }
  return total;
}

/**
 * Enforces Hard Fearless asymmetry:
 * - Every champion picked in prior games (G1..G_{k-1}) is permanently cleared.
 * - Champions picked or banned in the current game are cleared.
 * - Champions banned in prior games (unless picked in a prior game) remain AVAILABLE.
 */
export function buildFearlessAvailability(
  champions: readonly ChampionAggregate[],
  priorPickedNames: readonly string[],
  currentGamePickedNames: readonly string[],
  currentGameBannedNames: readonly string[]
): { mask: Uint32Array; nameToIdx: Map<string, number> } {
  const mask = createBitmask(false);
  const nameToIdx = new Map<string, number>();

  for (const c of champions) {
    if (c.idx >= 0 && c.idx < MAX_CHAMPIONS) {
      setBit(mask, c.idx);
      nameToIdx.set(c.name, c.idx);
    }
  }

  for (const name of priorPickedNames) {
    const idx = nameToIdx.get(name);
    if (idx !== undefined) clearBit(mask, idx);
  }
  for (const name of currentGamePickedNames) {
    const idx = nameToIdx.get(name);
    if (idx !== undefined) clearBit(mask, idx);
  }
  for (const name of currentGameBannedNames) {
    const idx = nameToIdx.get(name);
    if (idx !== undefined) clearBit(mask, idx);
  }

  return { mask, nameToIdx };
}
