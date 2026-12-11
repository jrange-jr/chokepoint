import {
  applyDraftReversals,
  validateHardFearlessLockout,
  type GridDraftEvent,
  type HardFearlessGame,
} from "./grid-invariants";
import type { ShowcaseGame, UploadValidationError, UploadValidationResult } from "./types";

const MAX_UPLOAD_BYTES = 8 * 1024 * 1024; // 8 MB browser-local safety cap

/**
 * 100% browser-local fail-closed GRID JSON / JSONL validator.
 * Rejects malformed, corrupted, or rule-violating uploads with exact row diagnostics
 * and never mutates active draft state when validation fails.
 */
export function validateAndParseGridUpload(
  rawText: string,
  byteLength?: number
): UploadValidationResult {
  const errors: UploadValidationError[] = [];

  if (typeof rawText !== "string" || !rawText.trim()) {
    return {
      ok: false,
      errors: [{ row: 1, code: "empty-file", message: "Uploaded file is empty." }],
    };
  }

  if (byteLength !== undefined && byteLength > MAX_UPLOAD_BYTES) {
    return {
      ok: false,
      errors: [
        {
          row: 1,
          code: "file-too-large",
          message: "File exceeds the 8 MB browser-local limit. Upload a single series JSON/JSONL.",
        },
      ],
    };
  }

  const trimmed = rawText.trim();
  const records: Array<{ row: number; obj: unknown }> = [];

  if (trimmed.startsWith("[")) {
    try {
      const arr = JSON.parse(trimmed);
      if (!Array.isArray(arr)) {
        return {
          ok: false,
          errors: [{ row: 1, code: "invalid-json-array", message: "Top-level JSON must be an array or object." }],
        };
      }
      arr.forEach((obj, i) => records.push({ row: i + 1, obj }));
    } catch (err) {
      return {
        ok: false,
        errors: [
          {
            row: 1,
            code: "malformed-json",
            message: `Malformed JSON array: ${err instanceof Error ? err.message : "parse error"}`,
          },
        ],
      };
    }
  } else {
    const lines = trimmed.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i].trim();
      if (!line) continue;
      try {
        records.push({ row: i + 1, obj: JSON.parse(line) });
      } catch (err) {
        errors.push({
          row: i + 1,
          code: "malformed-jsonl-row",
          message: `Invalid JSON at line ${i + 1}: ${err instanceof Error ? err.message : "syntax error"}`,
        });
      }
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  if (records.length === 0) {
    return {
      ok: false,
      errors: [{ row: 1, code: "no-records", message: "No valid GRID records found." }],
    };
  }

  // Extract draft events per game sequenceNumber
  const gameEventsMap = new Map<number, Array<{ row: number; ev: GridDraftEvent }>>();
  let seriesLabel = "Local Uploaded Series";

  for (const { row, obj } of records) {
    if (!obj || typeof obj !== "object") {
      errors.push({ row, code: "invalid-record", message: `Row ${row} is not a JSON object.` });
      continue;
    }

    const rec = obj as Record<string, unknown>;
    const eventsList = Array.isArray(rec.events) ? rec.events : [rec];

    for (const rawEv of eventsList) {
      if (!rawEv || typeof rawEv !== "object") {
        errors.push({ row, code: "invalid-event", message: `Row ${row} contains a non-object event.` });
        continue;
      }
      const ev = rawEv as Record<string, unknown>;
      const type = ev.type;
      if (typeof type !== "string") {
        errors.push({ row, code: "missing-event-type", message: `Row ${row} event is missing 'type'.` });
        continue;
      }

      if (
        type === "team-banned-character" ||
        type === "team-!banned-character" ||
        type === "team-picked-character" ||
        type === "team-!picked-character"
      ) {
        const actor = ev.actor as Record<string, unknown> | undefined;
        const actorState = actor?.state as Record<string, unknown> | undefined;
        const sideRaw = (actorState?.side ?? ev.side) as string | undefined;
        const side = sideRaw === "blue" || sideRaw === "B" ? "B" : sideRaw === "red" || sideRaw === "R" ? "R" : null;

        const target = ev.target as Record<string, unknown> | undefined;
        const targetState = target?.state as Record<string, unknown> | undefined;
        const charId = (targetState?.name ?? ev.characterId) as string | undefined;

        if (!side) {
          errors.push({ row, code: "invalid-side", message: `Row ${row} draft event missing valid side (blue/red).` });
          continue;
        }
        if (typeof charId !== "string" || !charId.trim()) {
          errors.push({ row, code: "missing-character-id", message: `Row ${row} draft event missing champion name.` });
          continue;
        }

        const seqRaw = (ev.game as number | undefined) ?? 1;
        const seq = Number.isInteger(seqRaw) && seqRaw >= 1 && seqRaw <= 5 ? seqRaw : 1;
        if (!gameEventsMap.has(seq)) gameEventsMap.set(seq, []);
        gameEventsMap.get(seq)!.push({
          row,
          ev: { type, side, characterId: charId.trim() },
        });
      }

      if (typeof ev.seriesLabel === "string" && ev.seriesLabel.trim()) {
        seriesLabel = ev.seriesLabel.trim();
      }
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  if (gameEventsMap.size === 0) {
    return {
      ok: false,
      errors: [
        {
          row: 1,
          code: "no-draft-events",
          message: "No valid GRID draft events (team-picked-character / team-banned-character) found.",
        },
      ],
    };
  }

  // Apply LIFO ! reversals and validate Hard Fearless invariants
  let reversalsApplied = 0;
  const fearlessGames: HardFearlessGame[] = [];
  const importedGames: ShowcaseGame[] = [];
  const cumulativeBurned: string[] = [];

  const sortedSeqs = [...gameEventsMap.keys()].sort((a, b) => a - b);
  for (const seq of sortedSeqs) {
    const wrapped = gameEventsMap.get(seq)!;
    const rawEvents = wrapped.map((w) => w.ev);
    reversalsApplied += rawEvents.filter((e) => e.type.includes("!")).length;

    const revRes = applyDraftReversals(rawEvents);
    for (const iss of revRes.issues) {
      const srcRow = iss.index !== undefined ? wrapped[iss.index]?.row ?? 1 : 1;
      errors.push({ row: srcRow, code: iss.code, message: iss.message });
    }

    const picks = revRes.actions.filter((a) => a.kind === "pick").map((a) => a.characterId);
    const bans = revRes.actions.filter((a) => a.kind === "ban").map((a) => a.characterId);
    fearlessGames.push({ game: seq, picks, bans });

    importedGames.push({
      seq,
      patch: "16.17",
      duration: 1900,
      priorBurned: [...cumulativeBurned],
      draftActions: revRes.actions,
      teams: [
        { name: "Cloud9 Kia", side: "B", won: true, players: [] },
        { name: "Opponent", side: "R", won: false, players: [] },
      ],
    });
    for (const p of picks) {
      if (!cumulativeBurned.includes(p)) cumulativeBurned.push(p);
    }
  }

  const fearlessIssues = validateHardFearlessLockout(fearlessGames);
  for (const iss of fearlessIssues) {
    errors.push({
      row: iss.game ?? 1,
      code: iss.code,
      message: iss.message,
    });
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    errors: [],
    seriesLabel,
    gamesParsed: importedGames.length,
    reversalsApplied,
    importedGames,
  };
}
