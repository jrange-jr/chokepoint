import rawData from "@/data/grid-aggregates.json";
import {
  applyDraftReversals,
  validateHardFearlessLockout,
  type DraftAction,
  type GridDraftEvent,
  type HardFearlessGame,
  type TeamRole,
  type TeamSide,
} from "./grid-invariants";
import type {
  GridAggregates,
  ShowcaseGame,
  ShowcasePlayer,
  ShowcaseTeam,
  UploadValidationError,
  UploadValidationResult,
} from "./types";

export const MAX_STREAM_UPLOAD_BYTES = 250 * 1024 * 1024; // 250 MB browser-local streaming ceiling
const MAX_REPORTED_ERRORS = 25;

const aggregateData = rawData as unknown as GridAggregates;

const CANONICAL_CHAMP_MAP = new Map<string, string>();
const CHAMP_PRIMARY_ROLE = new Map<string, TeamRole>();
for (const c of aggregateData.champions) {
  CANONICAL_CHAMP_MAP.set(c.name.trim().toLowerCase(), c.name);
  if (c.ddragonId) {
    CANONICAL_CHAMP_MAP.set(c.ddragonId.trim().toLowerCase(), c.name);
  }
  CHAMP_PRIMARY_ROLE.set(c.name, c.primaryRole);
}

interface RawCapturedDraftEvent {
  row: number;
  type: GridDraftEvent["type"];
  side: TeamSide | null;
  actorId?: string;
  actorName?: string;
  characterId: string;
}

interface StateDraftActionRaw {
  drafterId?: string;
  kind: "ban" | "pick";
  characterId: string;
}

interface GameStreamMeta {
  seq: number;
  patch: string;
  duration: number;
  finished: boolean;
  teams: Array<{
    id?: string;
    name: string;
    side: TeamSide;
    won: boolean;
    players: Array<{ name: string; char: string; nw14: number }>;
  }>;
  teamSideById: Map<string, TeamSide>;
  teamNameById: Map<string, string>;
  sideActorNames: Partial<Record<TeamSide, string>>;
  rawDraftEvents: RawCapturedDraftEvent[];
  stateDraftActions: StateDraftActionRaw[];
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

function parseTeamSide(rawSide: unknown): TeamSide | null {
  if (typeof rawSide !== "string") return null;
  const s = rawSide.trim().toLowerCase();
  if (s === "blue" || s === "b") return "B";
  if (s === "red" || s === "r") return "R";
  return null;
}

function canonicalizeChampion(rawName: unknown): string | null {
  if (typeof rawName !== "string") return null;
  const trimmed = rawName.trim();
  if (!trimmed) return null;
  return CANONICAL_CHAMP_MAP.get(trimmed.toLowerCase()) ?? null;
}

function createGameMeta(seq: number): GameStreamMeta {
  return {
    seq,
    patch: aggregateData.meta.latestPatch ?? "16.17",
    duration: 0,
    finished: false,
    teams: [],
    teamSideById: new Map<string, TeamSide>(),
    teamNameById: new Map<string, string>(),
    sideActorNames: {},
    rawDraftEvents: [],
    stateDraftActions: [],
  };
}

class GridUploadScanner {
  private readonly errors: UploadValidationError[] = [];
  private readonly gamesMap = new Map<number, GameStreamMeta>();
  private readonly seriesTeamNames = new Map<string, string>();
  private recordsSeen = 0;
  private currentStreamSeq = 1;
  private explicitSeriesLabel: string | null = null;

  private pushError(err: UploadValidationError): void {
    if (this.errors.length < MAX_REPORTED_ERRORS) {
      this.errors.push(err);
    }
  }

  private ensureGame(seq: number): GameStreamMeta {
    let meta = this.gamesMap.get(seq);
    if (!meta) {
      meta = createGameMeta(seq);
      this.gamesMap.set(seq, meta);
    }
    return meta;
  }

  private ingestSeriesState(sState: Record<string, unknown>): number | null {
    if (Array.isArray(sState.teams)) {
      for (const rawTeam of sState.teams) {
        if (!isRecord(rawTeam)) continue;
        const tId = typeof rawTeam.id === "string" ? rawTeam.id : undefined;
        const tName = typeof rawTeam.name === "string" ? rawTeam.name.trim() : "";
        if (tId && tName) {
          this.seriesTeamNames.set(tId, tName);
        }
      }
    }

    if (!Array.isArray(sState.games) || sState.games.length === 0) {
      return null;
    }

    let activeSeq: number | null = null;
    for (const rawGame of sState.games) {
      if (!isRecord(rawGame)) continue;
      const gSeq = rawGame.sequenceNumber;
      if (typeof gSeq !== "number" || !Number.isInteger(gSeq) || gSeq < 1 || gSeq > 5) {
        continue;
      }
      activeSeq = gSeq;
      const meta = this.ensureGame(gSeq);

      const titleVer = isRecord(rawGame.titleVersion) ? rawGame.titleVersion : null;
      if (typeof titleVer?.name === "string" && titleVer.name.trim()) {
        meta.patch = titleVer.name.trim();
      }
      const clock = isRecord(rawGame.clock) ? rawGame.clock : null;
      if (typeof clock?.currentSeconds === "number" && Number.isFinite(clock.currentSeconds)) {
        meta.duration = Math.max(meta.duration, Math.max(0, Math.round(clock.currentSeconds)));
      }
      if (typeof rawGame.finished === "boolean") {
        meta.finished = meta.finished || rawGame.finished;
      }

      if (Array.isArray(rawGame.teams) && rawGame.teams.length > 0) {
        const parsedTeams: GameStreamMeta["teams"] = [];
        for (const rawTeam of rawGame.teams) {
          if (!isRecord(rawTeam)) continue;
          const side = parseTeamSide(rawTeam.side);
          if (!side) continue;
          const tId = typeof rawTeam.id === "string" ? rawTeam.id : undefined;
          const rawName = typeof rawTeam.name === "string" ? rawTeam.name.trim() : "";
          const resolvedName =
            rawName || (tId ? this.seriesTeamNames.get(tId) : undefined) || "";
          if (tId) {
            meta.teamSideById.set(tId, side);
            if (resolvedName) meta.teamNameById.set(tId, resolvedName);
          }
          const players: Array<{ name: string; char: string; nw14: number }> = [];
          if (Array.isArray(rawTeam.players)) {
            for (const rawPlayer of rawTeam.players) {
              if (!isRecord(rawPlayer)) continue;
              const pName = typeof rawPlayer.name === "string" ? rawPlayer.name.trim() : "";
              const charObj = isRecord(rawPlayer.character) ? rawPlayer.character : null;
              const charCanon = canonicalizeChampion(charObj?.name) ?? "";
              const nw =
                typeof rawPlayer.netWorth === "number" && Number.isFinite(rawPlayer.netWorth)
                  ? rawPlayer.netWorth
                  : 0;
              if (pName || charCanon) {
                players.push({ name: pName, char: charCanon, nw14: nw });
              }
            }
          }
          parsedTeams.push({
            id: tId,
            name: resolvedName,
            side,
            won: Boolean(rawTeam.won),
            players,
          });
        }
        if (parsedTeams.length > 0) {
          meta.teams = parsedTeams;
        }
      }

      if (Array.isArray(rawGame.draftActions) && rawGame.draftActions.length > 0) {
        const compact: StateDraftActionRaw[] = [];
        for (const rawDa of rawGame.draftActions) {
          if (!isRecord(rawDa)) continue;
          const drafter = isRecord(rawDa.drafter) ? rawDa.drafter : null;
          const draftable = isRecord(rawDa.draftable) ? rawDa.draftable : null;
          const canon = canonicalizeChampion(draftable?.name);
          if (!canon) continue;
          compact.push({
            drafterId: typeof drafter?.id === "string" ? drafter.id : undefined,
            kind: rawDa.type === "ban" ? "ban" : "pick",
            characterId: canon,
          });
        }
        if (compact.length > 0) {
          meta.stateDraftActions = compact;
        }
      }
    }

    if (activeSeq !== null) {
      this.currentStreamSeq = activeSeq;
    }
    return activeSeq;
  }

  public processObject(obj: unknown, row: number): void {
    this.recordsSeen += 1;
    if (!isRecord(obj)) {
      this.pushError({ row, code: "invalid-record", message: `Row ${row} is not a JSON object.` });
      return;
    }

    const recSeriesState = isRecord(obj.seriesState) ? obj.seriesState : null;
    const recActiveSeq = recSeriesState ? this.ingestSeriesState(recSeriesState) : null;
    const eventsList = Array.isArray(obj.events) ? obj.events : [obj];

    for (const rawEv of eventsList) {
      if (!isRecord(rawEv)) {
        this.pushError({
          row,
          code: "invalid-event",
          message: `Row ${row} contains a non-object event.`,
        });
        continue;
      }

      const evSeriesState = isRecord(rawEv.seriesState) ? rawEv.seriesState : null;
      const evActiveSeq = evSeriesState ? this.ingestSeriesState(evSeriesState) : recActiveSeq;

      const type = rawEv.type;
      if (typeof type !== "string") {
        this.pushError({
          row,
          code: "missing-event-type",
          message: `Row ${row} event is missing 'type'.`,
        });
        continue;
      }

      if (typeof rawEv.seriesLabel === "string" && rawEv.seriesLabel.trim()) {
        this.explicitSeriesLabel = rawEv.seriesLabel.trim();
      }

      if (type === "series-started-game") {
        const target = isRecord(rawEv.target) ? rawEv.target : null;
        const targetState = isRecord(target?.state) ? target.state : null;
        const startedSeq = targetState?.sequenceNumber;
        if (
          typeof startedSeq === "number" &&
          Number.isInteger(startedSeq) &&
          startedSeq >= 1 &&
          startedSeq <= 5
        ) {
          this.currentStreamSeq = startedSeq;
        }
      }

      if (
        type === "team-banned-character" ||
        type === "team-!banned-character" ||
        type === "team-picked-character" ||
        type === "team-!picked-character"
      ) {
        let seq = evActiveSeq ?? this.currentStreamSeq;
        if (rawEv.game !== undefined) {
          if (
            typeof rawEv.game !== "number" ||
            !Number.isInteger(rawEv.game) ||
            rawEv.game < 1 ||
            rawEv.game > 5
          ) {
            this.pushError({
              row,
              code: "invalid-game-number",
              message: `Row ${row} has invalid game number (expected integer 1–5).`,
            });
            continue;
          }
          seq = rawEv.game;
        }

        const actor = isRecord(rawEv.actor) ? rawEv.actor : null;
        const actorState = isRecord(actor?.state) ? actor.state : null;
        const actorId = typeof actor?.id === "string" ? actor.id : undefined;
        const actorName =
          typeof actorState?.name === "string" && actorState.name.trim()
            ? actorState.name.trim()
            : typeof rawEv.teamName === "string" && rawEv.teamName.trim()
            ? rawEv.teamName.trim()
            : undefined;

        const rawSide = actorState?.side ?? rawEv.side;
        const side = parseTeamSide(rawSide);
        if (rawSide !== undefined && rawSide !== null && !side) {
          this.pushError({
            row,
            code: "invalid-side",
            message: `Row ${row} draft event has invalid side (expected blue/red).`,
          });
          continue;
        }

        const target = isRecord(rawEv.target) ? rawEv.target : null;
        const targetState = isRecord(target?.state) ? target.state : null;
        const rawCharName = targetState?.name ?? rawEv.characterId;
        if (typeof rawCharName !== "string" || !rawCharName.trim()) {
          this.pushError({
            row,
            code: "missing-character-id",
            message: `Row ${row} draft event missing champion name.`,
          });
          continue;
        }

        const canonicalChamp = canonicalizeChampion(rawCharName);
        if (!canonicalChamp) {
          this.pushError({
            row,
            code: "unknown-champion",
            message: `Row ${row} references unknown champion "${rawCharName.trim()}".`,
          });
          continue;
        }

        const meta = this.ensureGame(seq);
        if (side && actorName && !meta.sideActorNames[side]) {
          meta.sideActorNames[side] = actorName;
        }
        meta.rawDraftEvents.push({
          row,
          type,
          side,
          actorId,
          actorName,
          characterId: canonicalChamp,
        });
      }
    }
  }

  public processLine(line: string, row: number): void {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      const parsed = JSON.parse(trimmed);
      this.processObject(parsed, row);
    } catch (err) {
      this.pushError({
        row,
        code: "malformed-jsonl-row",
        message: `Invalid JSON at line ${row}: ${err instanceof Error ? err.message : "syntax error"}`,
      });
    }
  }

  public finalize(): UploadValidationResult {
    if (this.errors.length > 0) {
      return { ok: false, errors: this.errors };
    }

    if (this.recordsSeen === 0) {
      return {
        ok: false,
        errors: [{ row: 1, code: "no-records", message: "No valid GRID records found." }],
      };
    }

    let reversalsApplied = 0;
    const fearlessGames: HardFearlessGame[] = [];
    const importedGames: ShowcaseGame[] = [];
    const cumulativeBurned: string[] = [];

    const sortedSeqs = [...this.gamesMap.keys()].sort((a, b) => a - b);

    for (const seq of sortedSeqs) {
      const meta = this.gamesMap.get(seq)!;

      let actions: DraftAction[] = [];
      if (meta.rawDraftEvents.length > 0) {
        const resolvedEvents: GridDraftEvent[] = [];
        for (const rawEv of meta.rawDraftEvents) {
          let resolvedSide = rawEv.side;
          if (!resolvedSide && rawEv.actorId) {
            resolvedSide = meta.teamSideById.get(rawEv.actorId) ?? null;
          }
          if (!resolvedSide && rawEv.actorName) {
            const matchedTeam = meta.teams.find(
              (t) => t.name.toLowerCase() === rawEv.actorName!.toLowerCase()
            );
            resolvedSide = matchedTeam?.side ?? null;
          }
          if (!resolvedSide) {
            this.pushError({
              row: rawEv.row,
              code: "invalid-side",
              message: `Row ${rawEv.row} draft event missing valid side (blue/red).`,
            });
            continue;
          }
          resolvedEvents.push({
            type: rawEv.type,
            side: resolvedSide,
            characterId: rawEv.characterId,
          });
        }

        if (this.errors.length > 0) {
          return { ok: false, errors: this.errors };
        }

        reversalsApplied += resolvedEvents.filter((e) => e.type.includes("!")).length;
        const revRes = applyDraftReversals(resolvedEvents);
        for (const iss of revRes.issues) {
          const srcRow = iss.index !== undefined ? meta.rawDraftEvents[iss.index]?.row ?? 1 : 1;
          this.pushError({ row: srcRow, code: iss.code, message: iss.message });
        }
        actions = revRes.actions;
      } else if (meta.stateDraftActions.length > 0) {
        for (const da of meta.stateDraftActions) {
          const side = da.drafterId ? meta.teamSideById.get(da.drafterId) ?? null : null;
          if (!side) {
            this.pushError({
              row: seq,
              code: "invalid-side",
              message: `Game ${seq} draftActions entry missing side mapping.`,
            });
            continue;
          }
          actions.push({ side, kind: da.kind, characterId: da.characterId });
        }
      } else {
        // Ignore empty stub games (e.g., seriesState pre-allocated future game with 0 draft actions)
        continue;
      }

      if (this.errors.length > 0) {
        return { ok: false, errors: this.errors };
      }

      const blueBansCount = actions.filter((a) => a.side === "B" && a.kind === "ban").length;
      const redBansCount = actions.filter((a) => a.side === "R" && a.kind === "ban").length;
      const bluePicksCount = actions.filter((a) => a.side === "B" && a.kind === "pick").length;
      const redPicksCount = actions.filter((a) => a.side === "R" && a.kind === "pick").length;
      if (blueBansCount > 5 || redBansCount > 5 || bluePicksCount > 5 || redPicksCount > 5) {
        this.pushError({
          row: seq,
          code: "draft-slot-overflow",
          message: `Game ${seq} exceeds 5 bans or 5 picks on a side (${blueBansCount}B/${redBansCount}R bans, ${bluePicksCount}B/${redPicksCount}R picks).`,
        });
        return { ok: false, errors: this.errors };
      }

      const picks = actions.filter((a) => a.kind === "pick").map((a) => a.characterId);
      const bans = actions.filter((a) => a.kind === "ban").map((a) => a.characterId);
      fearlessGames.push({ game: seq, picks, bans });

      const firstAction = actions.find((a) => a.kind === "ban" || a.kind === "pick");
      const firstPickSide = firstAction?.side === "R" ? "red" : "blue";

      const buildSideTeam = (side: TeamSide): ShowcaseTeam => {
        const stateTeam = meta.teams.find((t) => t.side === side);
        const sidePicks = actions
          .filter((a) => a.side === side && a.kind === "pick")
          .map((a) => a.characterId);

        const resolvedName =
          stateTeam?.name ||
          meta.sideActorNames[side] ||
          (side === "B" ? "Blue Team" : "Red Team");

        let players: ShowcasePlayer[] = [];
        if (stateTeam && stateTeam.players.length > 0) {
          players = stateTeam.players.map((p, idx) => ({
            name: p.name,
            role: (p.char ? CHAMP_PRIMARY_ROLE.get(p.char) : undefined) ?? (["TOP", "JGL", "MID", "BOT", "SUP"][idx % 5] as TeamRole),
            char: p.char,
            nw14: p.nw14,
          }));
        } else if (sidePicks.length > 0) {
          players = sidePicks.map((champ, idx) => ({
            name: "",
            role: CHAMP_PRIMARY_ROLE.get(champ) ?? (["TOP", "JGL", "MID", "BOT", "SUP"][idx % 5] as TeamRole),
            char: champ,
            nw14: 0,
          }));
        }

        return {
          name: resolvedName,
          side,
          won: Boolean(stateTeam?.won),
          players,
        };
      };

      const blueTeam = buildSideTeam("B");
      const redTeam = buildSideTeam("R");

      importedGames.push({
        seq,
        patch: meta.patch,
        duration: meta.duration,
        firstPickSide,
        priorBurned: [...cumulativeBurned],
        draftActions: actions,
        teams: [blueTeam, redTeam],
      });

      for (const p of picks) {
        if (!cumulativeBurned.includes(p)) cumulativeBurned.push(p);
      }
    }

    if (importedGames.length === 0) {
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

    const fearlessIssues = validateHardFearlessLockout(fearlessGames);
    for (const iss of fearlessIssues) {
      this.pushError({
        row: iss.game ?? 1,
        code: iss.code,
        message: iss.message,
      });
    }

    if (this.errors.length > 0) {
      return { ok: false, errors: this.errors };
    }

    const firstGame = importedGames[0];
    const g1Blue = firstGame.teams.find((t) => t.side === "B")?.name ?? "Blue Team";
    const g1Red = firstGame.teams.find((t) => t.side === "R")?.name ?? "Red Team";
    const hasRealTeamNames = g1Blue !== "Blue Team" || g1Red !== "Red Team";
    const seriesLabel =
      this.explicitSeriesLabel ??
      (hasRealTeamNames ? `${g1Blue} vs ${g1Red}` : "Local Uploaded Series");

    return {
      ok: true,
      errors: [],
      seriesLabel,
      gamesParsed: importedGames.length,
      reversalsApplied,
      importedGames,
    };
  }
}

/**
 * 100% browser-local fail-closed GRID JSON / JSONL validator.
 * Rejects malformed, corrupted, or rule-violating uploads with exact row diagnostics
 * and never mutates active draft state when validation fails.
 */
export function validateAndParseGridUpload(
  rawText: string,
  byteLength?: number
): UploadValidationResult {
  if (typeof rawText !== "string" || !rawText.trim()) {
    return {
      ok: false,
      errors: [{ row: 1, code: "empty-file", message: "Uploaded file is empty." }],
    };
  }

  if (byteLength !== undefined && byteLength > MAX_STREAM_UPLOAD_BYTES) {
    return {
      ok: false,
      errors: [
        {
          row: 1,
          code: "file-too-large",
          message: "File exceeds the 250 MB browser-local streaming limit.",
        },
      ],
    };
  }

  const trimmed = rawText.trim();
  const scanner = new GridUploadScanner();

  if (trimmed.startsWith("[")) {
    try {
      const arr = JSON.parse(trimmed);
      if (!Array.isArray(arr)) {
        return {
          ok: false,
          errors: [
            {
              row: 1,
              code: "invalid-json-array",
              message: "Top-level JSON must be an array or object.",
            },
          ],
        };
      }
      for (let i = 0; i < arr.length; i += 1) {
        scanner.processObject(arr[i], i + 1);
      }
      return scanner.finalize();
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
  }

  const lines = trimmed.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    scanner.processLine(lines[i], i + 1);
  }
  return scanner.finalize();
}

function isBlobLike(source: unknown): source is Blob {
  return Boolean(source) && typeof (source as Blob).stream === "function";
}

function isReadableStreamLike(source: unknown): source is ReadableStream<Uint8Array> {
  return Boolean(source) && typeof (source as ReadableStream<Uint8Array>).getReader === "function";
}

/**
 * Streaming browser-local GRID JSON / JSONL parser.
 * Reads chunk-by-chunk (`file.stream()` or `ReadableStream<Uint8Array>`), discarding
 * non-draft events immediately so 10–80 MB+ multi-game series import with minimal memory.
 */
export async function validateAndParseGridUploadStream(
  source: Blob | ReadableStream<Uint8Array> | AsyncIterable<Uint8Array | string>,
  options: { byteLength?: number; fileName?: string } = {}
): Promise<UploadValidationResult> {
  if (options.byteLength !== undefined && options.byteLength > MAX_STREAM_UPLOAD_BYTES) {
    return {
      ok: false,
      errors: [
        {
          row: 1,
          code: "file-too-large",
          message: "File exceeds the 250 MB browser-local streaming limit.",
        },
      ],
    };
  }

  const decoder = new TextDecoder("utf-8");
  const scanner = new GridUploadScanner();
  let bytesRead = 0;
  let lineNum = 0;
  let carry = "";
  let mode: "undecided" | "jsonl" | "json-array" = "undecided";
  const arrayChunks: string[] = [];

  const handleChunkText = (chunkText: string): UploadValidationResult | null => {
    if (mode === "undecided") {
      const combined = carry + chunkText;
      const firstNonWs = combined.trimStart();
      if (!firstNonWs) {
        carry = combined;
        return null;
      }
      if (firstNonWs.startsWith("[")) {
        mode = "json-array";
        arrayChunks.push(combined);
        carry = "";
        return null;
      }
      mode = "jsonl";
      carry = "";
      return processJsonlText(combined);
    }

    if (mode === "json-array") {
      arrayChunks.push(chunkText);
      return null;
    }

    return processJsonlText(chunkText);
  };

  const processJsonlText = (text: string): UploadValidationResult | null => {
    const combined = carry + text;
    let start = 0;
    for (let i = 0; i < combined.length; i += 1) {
      if (combined.charCodeAt(i) === 10) {
        let line = combined.slice(start, i);
        if (line.endsWith("\r")) line = line.slice(0, -1);
        lineNum += 1;
        scanner.processLine(line, lineNum);
        start = i + 1;
      }
    }
    carry = combined.slice(start);
    return null;
  };

  const pushRawChunk = (chunk: Uint8Array | string): UploadValidationResult | null => {
    if (typeof chunk === "string") {
      bytesRead += chunk.length;
      if (bytesRead > MAX_STREAM_UPLOAD_BYTES) {
        return {
          ok: false,
          errors: [
            {
              row: 1,
              code: "file-too-large",
              message: "File exceeds the 250 MB browser-local streaming limit.",
            },
          ],
        };
      }
      return handleChunkText(chunk);
    }

    bytesRead += chunk.byteLength;
    if (bytesRead > MAX_STREAM_UPLOAD_BYTES) {
      return {
        ok: false,
        errors: [
          {
            row: 1,
            code: "file-too-large",
            message: "File exceeds the 250 MB browser-local streaming limit.",
          },
        ],
      };
    }
    return handleChunkText(decoder.decode(chunk, { stream: true }));
  };

  if (isBlobLike(source) || isReadableStreamLike(source)) {
    const stream = isBlobLike(source) ? source.stream() : source;
    const reader = stream.getReader();
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) {
          const early = pushRawChunk(value);
          if (early) {
            await reader.cancel().catch(() => undefined);
            return early;
          }
        }
      }
    } finally {
      reader.releaseLock();
    }
  } else {
    for await (const chunk of source) {
      const early = pushRawChunk(chunk);
      if (early) return early;
    }
  }

  const tail = decoder.decode();
  if (tail) {
    const early = handleChunkText(tail);
    if (early) return early;
  }

  if (mode === "undecided") {
    return {
      ok: false,
      errors: [{ row: 1, code: "empty-file", message: "Uploaded file is empty." }],
    };
  }

  if (mode === "json-array") {
    return validateAndParseGridUpload(arrayChunks.join(""), bytesRead);
  }

  if (carry.trim()) {
    lineNum += 1;
    scanner.processLine(carry, lineNum);
  }

  return scanner.finalize();
}
