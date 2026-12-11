import { describe, expect, it } from "vitest";
import {
  applyDraftReversals,
  validateDraftState,
  validateHardFearlessLockout,
  validateRoleLegality,
  type GridDraftEvent,
} from "../grid-invariants";

describe("GRID Invariants (Junie-authored core)", () => {
  it("applies LIFO ! reversals for bans and picks cleanly", () => {
    const events: GridDraftEvent[] = [
      { type: "team-banned-character", side: "B", characterId: "Azir" },
      { type: "team-!banned-character", side: "B", characterId: "Azir" },
      { type: "team-banned-character", side: "B", characterId: "Vi" },
      { type: "team-picked-character", side: "B", characterId: "Orianna" },
      { type: "team-!picked-character", side: "B", characterId: "Orianna" },
      { type: "team-picked-character", side: "B", characterId: "Syndra" },
    ];
    const res = applyDraftReversals(events);
    expect(res.issues).toHaveLength(0);
    expect(res.actions).toEqual([
      { side: "B", kind: "ban", characterId: "Vi" },
      { side: "B", kind: "pick", characterId: "Syndra" },
    ]);
  });

  it("flags orphan ! reversals without crashing", () => {
    const res = applyDraftReversals([
      { type: "team-!banned-character", side: "R", characterId: "Olaf" },
    ]);
    expect(res.issues.length).toBeGreaterThan(0);
    expect(res.issues[0]?.code).toBe("orphan-draft-reversal");
  });

  it("enforces Hard Fearless asymmetry: picks lock across G1-G5, bans reset", () => {
    const validIssues = validateHardFearlessLockout([
      { game: 1, picks: ["Azir", "Vi", "Rell"], bans: ["Orianna", "Gwen"] },
      { game: 2, picks: ["Orianna", "Gwen", "Jinx"], bans: ["Azir", "Vi"] },
    ]);
    expect(validIssues).toHaveLength(0);

    const invalidIssues = validateHardFearlessLockout([
      { game: 1, picks: ["Azir", "Vi"] },
      { game: 2, picks: ["Azir", "Jinx"] },
    ]);
    expect(invalidIssues.some((i) => i.code === "fearless-pick-reused")).toBe(true);
  });

  it("enforces [ROLE / FLEX] legality on duplicate roles", () => {
    const illegal = validateRoleLegality([
      { characterId: "Vi", role: "JGL", flex: false },
      { characterId: "Poppy", role: "JGL", flex: false },
    ]);
    expect(illegal.some((i) => i.code === "role-locked-duplicate")).toBe(true);

    const legalFlex = validateRoleLegality([
      { characterId: "Vi", role: "JGL", flex: false },
      { characterId: "Poppy", role: "JGL", flex: true },
    ]);
    expect(legalFlex).toHaveLength(0);
  });

  it("validates a complete 20-step pro draft schedule", () => {
    const schedule: GridDraftEvent[] = [
      { type: "team-banned-character", side: "B", characterId: "C1" },
      { type: "team-banned-character", side: "R", characterId: "C2" },
      { type: "team-banned-character", side: "B", characterId: "C3" },
      { type: "team-banned-character", side: "R", characterId: "C4" },
      { type: "team-banned-character", side: "B", characterId: "C5" },
      { type: "team-banned-character", side: "R", characterId: "C6" },
      { type: "team-picked-character", side: "B", characterId: "P1" },
      { type: "team-picked-character", side: "R", characterId: "P2" },
      { type: "team-picked-character", side: "R", characterId: "P3" },
      { type: "team-picked-character", side: "B", characterId: "P4" },
      { type: "team-picked-character", side: "B", characterId: "P5" },
      { type: "team-picked-character", side: "R", characterId: "P6" },
      { type: "team-banned-character", side: "R", characterId: "C7" },
      { type: "team-banned-character", side: "B", characterId: "C8" },
      { type: "team-banned-character", side: "R", characterId: "C9" },
      { type: "team-banned-character", side: "B", characterId: "C10" },
      { type: "team-picked-character", side: "R", characterId: "P7" },
      { type: "team-picked-character", side: "B", characterId: "P8" },
      { type: "team-picked-character", side: "B", characterId: "P9" },
      { type: "team-picked-character", side: "R", characterId: "P10" },
    ];
    const res = validateDraftState(schedule);
    expect(res.valid).toBe(true);
    expect(res.steps).toHaveLength(20);
  });
});
