import { describe, expect, it } from "vitest";
import { validateAndParseGridUpload } from "../grid-upload";

describe("Fail-Closed Local GRID JSON/JSONL Upload Validator", () => {
  it("rejects empty, truncated, and corrupted JSONL rows with exact line numbers", () => {
    expect(validateAndParseGridUpload("").ok).toBe(false);

    const corruptJsonl = [
      JSON.stringify({
        type: "team-picked-character",
        side: "blue",
        characterId: "Orianna",
        game: 1,
      }),
      "{broken-json-line",
      JSON.stringify({
        type: "team-picked-character",
        side: "red",
        characterId: "Azir",
        game: 1,
      }),
    ].join("\n");

    const res = validateAndParseGridUpload(corruptJsonl);
    expect(res.ok).toBe(false);
    expect(res.errors[0]?.row).toBe(2);
    expect(res.errors[0]?.code).toBe("malformed-jsonl-row");
  });

  it("rejects Hard Fearless pick reuse across games cleanly", () => {
    const illegalSeries = [
      JSON.stringify({ type: "team-picked-character", side: "blue", characterId: "Vi", game: 1 }),
      JSON.stringify({ type: "team-picked-character", side: "red", characterId: "Vi", game: 2 }),
    ].join("\n");

    const res = validateAndParseGridUpload(illegalSeries);
    expect(res.ok).toBe(false);
    expect(res.errors.some((e) => e.code === "fearless-pick-reused")).toBe(true);
  });

  it("accepts valid GRID JSONL with ! reversals and computes burned sets", () => {
    const validSeries = [
      JSON.stringify({ type: "team-banned-character", side: "blue", characterId: "Gwen", game: 1 }),
      JSON.stringify({ type: "team-!banned-character", side: "blue", characterId: "Gwen", game: 1 }),
      JSON.stringify({ type: "team-banned-character", side: "blue", characterId: "Olaf", game: 1 }),
      JSON.stringify({ type: "team-picked-character", side: "blue", characterId: "Orianna", game: 1 }),
      JSON.stringify({ type: "team-picked-character", side: "red", characterId: "Azir", game: 2 }),
    ].join("\n");

    const res = validateAndParseGridUpload(validSeries);
    expect(res.ok).toBe(true);
    expect(res.gamesParsed).toBe(2);
    expect(res.reversalsApplied).toBe(1);
    expect(res.importedGames?.[1]?.priorBurned).toContain("Orianna");
  });
});
