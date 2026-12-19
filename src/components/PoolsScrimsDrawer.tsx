import { useEffect, useState, type ChangeEvent } from "react";
import { validateAndParseGridUpload, validateAndParseGridUploadStream } from "@/engine/grid-upload";
import type { TeamRole } from "@/engine/grid-invariants";
import { filterRosterPlayersByMode } from "@/engine/live-session";
import { measureEffectiveOverrideShiftPct } from "@/engine/solver";
import type {
  ChampionAggregate,
  DraftBoardState,
  GridAggregates,
  ScrimOverride,
  ShowcaseGame,
  TeamAggregate,
  UploadValidationResult,
} from "@/engine/types";
import { ChampionAvatar, ItemIcon } from "./ChampionAvatar";

interface PoolsScrimsDrawerProps {
  open: boolean;
  onClose: () => void;
  board: DraftBoardState;
  data: GridAggregates;
  c9Team: TeamAggregate | undefined;
  oppTeam: TeamAggregate | undefined;
  champMap: Map<string, ChampionAggregate>;
  fearlessShift: GridAggregates["fearlessShift"];
  scrimOverrides: ScrimOverride[];
  onChangeOverrides: (next: ScrimOverride[]) => void;
  onImportSeries: (label: string, games: ShowcaseGame[]) => void;
  onResetSafePreset: () => void;
  hasActiveLiveDraft?: boolean;
  initialFocusTeam?: "c9" | "opp";
}

export function PoolsScrimsDrawer({
  open,
  onClose,
  board,
  data,
  c9Team,
  oppTeam,
  champMap,
  fearlessShift,
  scrimOverrides,
  onChangeOverrides,
  onImportSeries,
  onResetSafePreset,
  hasActiveLiveDraft = false,
  initialFocusTeam = "opp",
}: PoolsScrimsDrawerProps) {
  const [customChamp, setCustomChamp] = useState("");
  const [customMode, setCustomMode] = useState<"HOT" | "NERF">("HOT");
  const [customRole, setCustomRole] = useState<TeamRole | "ALL">("ALL");
  const [customDeltaPct, setCustomDeltaPct] = useState("");
  const [customOverrideError, setCustomOverrideError] = useState("");
  const [uploadReport, setUploadReport] = useState<UploadValidationResult | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [confirmingReset, setConfirmingReset] = useState(false);
  const [rosterMode, setRosterMode] = useState<"starters" | "all">("starters");
  const [scoutScope, setScoutScope] = useState<"c9" | "opp">(initialFocusTeam);

  useEffect(() => {
    if (open) setScoutScope(initialFocusTeam);
  }, [open, initialFocusTeam]);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const addCustomOverride = () => {
    const trimmed = customChamp.trim();
    const canonicalChamp = [...champMap.keys()].find((name) => name.toLowerCase() === trimmed.toLowerCase());
    const deltaPct = Number(customDeltaPct);
    if (!canonicalChamp) {
      setCustomOverrideError("Choose a champion name from the GRID champion pool.");
      return;
    }
    if (!Number.isFinite(deltaPct) || deltaPct <= 0 || deltaPct > 10) {
      setCustomOverrideError("Enter a target shift greater than 0 and no more than 10 percentage points.");
      return;
    }
    const role = customRole === "ALL" ? undefined : customRole;
    const nextOverride: ScrimOverride = {
      champ: canonicalChamp,
      mode: customMode,
      ...(role ? { role } : {}),
      deltaPct: customMode === "NERF" ? -deltaPct : deltaPct,
    };
    onChangeOverrides([
      ...scrimOverrides.filter(
        (override) =>
          override.champ.toLowerCase() !== canonicalChamp.toLowerCase() || override.role !== role
      ),
      nextOverride,
    ]);
    setCustomOverrideError("");
    setCustomChamp("");
    setCustomDeltaPct("");
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploading(true);
    try {
      const res = await validateAndParseGridUploadStream(file, {
        byteLength: file.size,
        fileName: file.name,
      });
      setUploadReport(res);
      if (res.ok && res.importedGames && res.importedGames.length > 0) {
        onImportSeries(res.seriesLabel ?? file.name, res.importedGames);
      }
    } catch (err) {
      setUploadReport({
        ok: false,
        errors: [
          {
            row: 1,
            code: "file-read-error",
            message: err instanceof Error ? err.message : "Failed to read local file stream.",
          },
        ],
      });
    } finally {
      setIsUploading(false);
      e.target.value = "";
    }
  };

  const runMalformedSelfTest = () => {
    const badSample = [
      JSON.stringify({ type: "team-picked-character", side: "blue", characterId: "Orianna", game: 1 }),
      "{corrupted-grid-row-missing-brace",
    ].join("\n");
    const res = validateAndParseGridUpload(badSample, badSample.length);
    setUploadReport(res);
  };

  const scoutTeam =
    scoutScope === "c9" ? (c9Team ?? oppTeam) : (oppTeam ?? c9Team);
  const isScoutingC9 = Boolean(scoutTeam && c9Team && scoutTeam.name === c9Team.name);

  // Combine scouted team Phase 1 + Phase 2 bans for top repeated ban tendencies
  const oppCombinedBans = (() => {
    if (!scoutTeam) return [];
    const m = new Map<string, number>();
    for (const b of scoutTeam.phase1Bans) m.set(b.champ, (m.get(b.champ) || 0) + b.count);
    for (const b of scoutTeam.phase2Bans) m.set(b.champ, (m.get(b.champ) || 0) + b.count);
    return [...m.entries()]
      .map(([champ, count]) => ({ champ, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);
  })();
  const pressureTendencies = scoutTeam?.behavioralTendencies;
  const g12RepeatRate = pressureTendencies?.seriesComfort.g12.repeatRate ?? null;
  const g35RepeatRate = pressureTendencies?.seriesComfort.g35.repeatRate ?? null;
  const repeatRateChange =
    g12RepeatRate === null || g35RepeatRate === null
      ? null
      : pressureTendencies!.seriesComfort.repeatRateChange;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/60 print:hidden"
      role="dialog"
      aria-modal="true"
      aria-label="Pools, Scouting, Scrims, and Local GRID Import"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex h-full w-full max-w-3xl flex-col border-l border-[#262C36] bg-[#12161D] p-5 overflow-y-auto">
        <div className="flex items-center justify-between border-b border-[#262C36] pb-3">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#388BFD]">
              100% Browser-Local · Zero Server Uploads
            </div>
            <h2 className="text-lg font-bold text-[#ECEFF4]">
              Scouting, Core Items, Comfort Pools &amp; Scrim Overrides
            </h2>
          </div>
          <div className="flex items-center gap-2">
            {c9Team && oppTeam ? (
              <div className="flex items-center gap-1 rounded border border-[#262C36] bg-[#0F1217] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setScoutScope("c9")}
                  className={`rounded px-2 py-0.5 font-semibold transition-colors ${
                    scoutScope === "c9"
                      ? "bg-[#388BFD]/20 text-[#388BFD]"
                      : "text-[#9AA4B2] hover:text-[#ECEFF4]"
                  }`}
                >
                  {c9Team.name} ({c9Team.games}g)
                </button>
                <button
                  type="button"
                  onClick={() => setScoutScope("opp")}
                  className={`rounded px-2 py-0.5 font-semibold transition-colors ${
                    scoutScope === "opp"
                      ? "bg-[#E84057]/20 text-[#E84057]"
                      : "text-[#9AA4B2] hover:text-[#ECEFF4]"
                  }`}
                >
                  {oppTeam.name} ({oppTeam.games}g)
                </button>
              </div>
            ) : null}
            <button
              type="button"
              onClick={onClose}
              className="rounded border border-[#262C36] bg-[#171B22] px-2.5 py-1 text-xs font-medium text-[#9AA4B2] hover:text-[#ECEFF4]"
            >
              Close ✕
            </button>
          </div>
        </div>

        {/* Scouted Team Repeat Tendencies & Fearless G1->G5 Shift */}
        {scoutTeam ? (
          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
            {/* Top Repeated Pick/Ban Tendencies */}
            <div className="rounded border border-[#262C36] bg-[#171B22] p-3.5">
              <div
                className={`text-xs font-semibold uppercase tracking-wider mb-2 ${
                  isScoutingC9 ? "text-[#388BFD]" : "text-[#E84057]"
                }`}
              >
                {scoutTeam.name} Top Repeated Tendencies ({scoutTeam.games}g)
              </div>

              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#9AA4B2] mb-1">
                Repeated Picks
              </div>
              <div className="flex flex-wrap gap-1.5 mb-2.5">
                {(scoutTeam.topRepeatedPicks ?? []).slice(0, 6).map((pk) => {
                  const pct = Math.round((pk.count / Math.max(1, scoutTeam.games)) * 100);
                  return (
                    <span
                      key={`pick-${pk.champ}`}
                      className="inline-flex items-center gap-1.5 rounded border border-[#262C36] bg-[#0F1217] px-2 py-1 text-[11px] text-[#ECEFF4]"
                    >
                      <ChampionAvatar name={pk.champ} size="xs" />
                      <span>
                        {pk.champ} <span className="text-[#9AA4B2]">({pk.count}/{scoutTeam.games} · {pct}%)</span>
                      </span>
                    </span>
                  );
                })}
              </div>

              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#9AA4B2] mb-1">
                Repeated Bans
              </div>
              <div className="flex flex-wrap gap-1.5">
                {oppCombinedBans.map((bn) => {
                  const pct = Math.round((bn.count / Math.max(1, scoutTeam.games)) * 100);
                  return (
                    <span
                      key={`ban-${bn.champ}`}
                      className="inline-flex items-center gap-1.5 rounded border border-[#262C36] bg-[#0F1217] px-2 py-1 text-[11px] text-[#9AA4B2]"
                    >
                      <ChampionAvatar name={bn.champ} size="xs" banned />
                      <span>
                        {bn.champ} ({bn.count}/{scoutTeam.games} · {pct}%)
                      </span>
                    </span>
                  );
                })}
              </div>
            </div>

            {/* Fearless Shift (Game 1 -> Game 5) */}
            <div className="rounded border border-[#262C36] bg-[#171B22] p-3.5">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-[#C8AA6E]">
                  Fearless Shift (Game 1 → Game 5)
                </span>
                <span className="text-[10px] text-[#9AA4B2]">
                  {scoutTeam.name}: G1–2 {(scoutTeam.g12WinRate * 100).toFixed(0)}% · G3–5 {(scoutTeam.g35WinRate * 100).toFixed(0)}% WR
                </span>
              </div>
              <div className="grid grid-cols-4 gap-1 text-[10px] font-semibold text-[#9AA4B2] border-b border-[#262C36] pb-1">
                <span>Game</span>
                <span>Burned</span>
                <span>Pro Pool</span>
                <span>Blue WR</span>
              </div>
              <div className="divide-y divide-[#262C36]/60 text-[11px]">
                {(fearlessShift.byGame ?? []).map((row) => {
                  const oppG = scoutTeam.fearlessByGame?.find((x) => x.game === row.game);
                  return (
                    <div key={row.game} className="grid grid-cols-4 gap-1 py-1 items-center">
                      <span className="font-semibold text-[#ECEFF4]">
                        G{row.game}
                        {oppG ? (
                          <span className="ml-1 text-[10px] font-normal text-[#9AA4B2]">
                            ({oppG.wins}/{oppG.games})
                          </span>
                        ) : null}
                      </span>
                      <span className="text-[#C8AA6E]">{row.burnedAvg}</span>
                      <span className="text-[#ECEFF4]">{row.uniqueChamps} champs</span>
                      <span className={row.blueWinRate >= 0.55 ? "font-semibold text-[#388BFD]" : "text-[#9AA4B2]"}>
                        {(row.blueWinRate * 100).toFixed(1)}%
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
            {pressureTendencies ? (
              <section
                aria-label="Under-Pressure & Gold-Deficit Tendencies"
                className="rounded border border-[#262C36] bg-[#171B22] p-3.5 md:col-span-2"
              >
                <div
                  className={`text-xs font-semibold uppercase tracking-wider ${
                    isScoutingC9 ? "text-[#388BFD]" : "text-[#E84057]"
                  }`}
                >
                  Under-Pressure &amp; Gold-Deficit Tendencies · {scoutTeam.name}
                </div>
                <p className="mt-1 text-[11px] leading-snug text-[#ECEFF4]">
                  {pressureTendencies.goldDeficit14.trailing.games > 0
                    ? `${(pressureTendencies.goldDeficit14.trailing.winRate! * 100).toFixed(1)}% WR when trailing by >1,500g of team gold at 14:00 (n=${pressureTendencies.goldDeficit14.trailing.games}${pressureTendencies.goldDeficit14.trailing.games < 8 ? " · Low sample" : ""})`
                    : `No 14:00 trailing samples (n=${pressureTendencies.goldDeficit14.trailing.games})`}
                  {" · "}
                  {pressureTendencies.goldDeficit14.ahead.games > 0
                    ? `${(pressureTendencies.goldDeficit14.ahead.winRate! * 100).toFixed(1)}% WR when ahead by >1,500g of team gold at 14:00 (n=${pressureTendencies.goldDeficit14.ahead.games}${pressureTendencies.goldDeficit14.ahead.games < 8 ? " · Low sample" : ""})`
                    : `No 14:00 ahead samples (n=${pressureTendencies.goldDeficit14.ahead.games})`}
                </p>
                <div className="mt-2 grid grid-cols-1 gap-1.5 text-[11px] sm:grid-cols-2">
                  {(["g12", "g35"] as const).map((bucket) => {
                    const sample = pressureTendencies.seriesComfort[bucket];
                    const label = bucket === "g12" ? "G1–2" : "G3–5";
                    const share = sample.repeatRate === null
                      ? `— (n=${sample.picks})`
                      : `${(sample.repeatRate * 100).toFixed(1)}% · ${sample.repeatPicks}/${sample.picks} picks (n=${sample.picks})`;
                    return (
                      <div key={bucket} className="rounded border border-[#262C36] bg-[#0F1217] px-2 py-1.5 text-[#9AA4B2]">
                        <span className="font-semibold text-[#ECEFF4]">{label} repeat / comfort pick share:</span>{" "}
                        {share}
                      </div>
                    );
                  })}
                </div>
                <p className="mt-1.5 text-[11px] leading-snug text-[#ECEFF4]">
                  G3–5 repeat-share shift vs. G1–2:{" "}
                  {repeatRateChange === null
                    ? "unavailable (a bucket has no recorded picks)"
                    : `${repeatRateChange > 0 ? "+" : ""}${(repeatRateChange * 100).toFixed(1)} percentage points`}
                </p>
                <p className="mt-1.5 text-[10px] leading-snug text-[#9AA4B2]">
                  Descriptive GRID history only. Team gold at 14:00 is reconciled against all five player net-worth totals; repeat picks mean that player used the champion in an earlier recorded game.
                </p>
              </section>
            ) : null}
          </div>
        ) : null}

        {/* Local Scrim-Hot Overrides */}
        <div className="mt-4 rounded border border-[#262C36] bg-[#171B22] p-3.5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#ECEFF4]">
              Scrim-Hot / Patch-Nerf (Saved in This Browser)
            </span>
            {scrimOverrides.length > 0 ? (
              <button
                type="button"
                onClick={() => onChangeOverrides([])}
                className="text-[11px] text-[#E84057] hover:underline"
              >
                Clear All ({scrimOverrides.length})
              </button>
            ) : null}
          </div>

          <div className="flex flex-wrap gap-2">
            {scrimOverrides.map((override) => {
              const effectiveShift = measureEffectiveOverrideShiftPct(
                board,
                data,
                scrimOverrides,
                override
              );
              return (
                <div
                  key={`${override.champ}|${override.role ?? "ALL"}`}
                  className="flex items-center gap-2 rounded border border-[#262C36] bg-[#0F1217] px-2 py-1 text-[11px] text-[#ECEFF4]"
                >
                  <span>
                    {override.champ} · {override.role ?? "ALL ROLES"} · {override.mode === "NERF" ? "−" : "+"}
                    {Math.abs(override.deltaPct)} target pp{" "}
                    <span className="text-[#9AA4B2]">
                      (measured {effectiveShift >= 0 ? "+" : ""}
                      {effectiveShift.toFixed(2)} pp)
                    </span>
                  </span>
                  <button
                    type="button"
                    aria-label={`Remove ${override.champ} ${override.role ?? "all roles"} override`}
                    onClick={() =>
                      onChangeOverrides(
                        scrimOverrides.filter(
                          (candidate) =>
                            candidate.champ !== override.champ || candidate.role !== override.role
                        )
                      )
                    }
                    className="min-h-[24px] min-w-[24px] font-bold text-[#E84057] hover:text-white"
                  >
                    ×
                  </button>
                </div>
              );
            })}
          </div>

          <div
            className="mt-3 flex flex-wrap gap-2"
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addCustomOverride();
              }
            }}
          >
            <input
              type="text"
              value={customChamp}
              list="grid-champion-names"
              onChange={(e) => {
                setCustomChamp(e.target.value);
                setCustomOverrideError("");
              }}
              placeholder="Champion"
              className="min-w-32 flex-1 rounded border border-[#262C36] bg-[#0F1217] px-2.5 py-1.5 text-xs text-[#ECEFF4] placeholder-[#4B5563] focus:border-[#388BFD] focus:outline-none"
            />
            <datalist id="grid-champion-names">
              {[...champMap.keys()].map((champion) => <option key={champion} value={champion} />)}
            </datalist>
            <select
              value={customMode}
              onChange={(event) => setCustomMode(event.target.value as "HOT" | "NERF")}
              aria-label="Override direction"
              className="rounded border border-[#262C36] bg-[#0F1217] px-2 py-1.5 text-xs text-[#ECEFF4]"
            >
              <option value="HOT">Scrim-Hot +</option>
              <option value="NERF">Patch-Nerf −</option>
            </select>
            <select
              value={customRole}
              onChange={(event) => setCustomRole(event.target.value as TeamRole | "ALL")}
              aria-label="Override role scope"
              className="rounded border border-[#262C36] bg-[#0F1217] px-2 py-1.5 text-xs text-[#ECEFF4]"
            >
              <option value="ALL">All roles</option>
              {(["TOP", "JGL", "MID", "BOT", "SUP"] as const).map((role) => (
                <option key={role} value={role}>{role}</option>
              ))}
            </select>
            <label className="flex items-center gap-1 text-[11px] text-[#9AA4B2]">
              <input
                type="number"
                min="0.01"
                max="10"
                step="0.1"
                value={customDeltaPct}
                onChange={(event) => setCustomDeltaPct(event.target.value)}
                aria-label="Override target percentage points"
                className="w-16 rounded border border-[#262C36] bg-[#0F1217] px-2 py-1.5 text-xs text-[#ECEFF4]"
              />
              target pp
            </label>
            <button
              type="button"
              onClick={addCustomOverride}
              className="rounded bg-[#388BFD] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#2F7AE5]"
            >
              Add Override
            </button>
          </div>
          {customOverrideError ? <p className="mt-2 text-[11px] text-[#E84057]">{customOverrideError}</p> : null}
          <p className="mt-2 text-[10px] leading-snug text-[#9AA4B2]">
            Target percentage-point shift, applied only to the selected champion and role. The draft card shows the measured change for each recommendation.
          </p>
        </div>

        {/* Browser-Local GRID JSON / JSONL Importer (Fail-Closed) */}
        <div className="mt-4 rounded border border-[#262C36] bg-[#171B22] p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#C8AA6E]">
              Local GRID JSON / JSONL Import (0 Bytes Uploaded)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={runMalformedSelfTest}
                className="rounded border border-[#262C36] bg-[#0F1217] px-2 py-1 text-[11px] font-medium text-[#9AA4B2] hover:text-[#ECEFF4]"
              >
                Test Malformed File Guard
              </button>
              <button
                type="button"
                onClick={() => {
                  if (hasActiveLiveDraft) {
                    setConfirmingReset(true);
                    return;
                  }
                  setUploadReport(null);
                  setConfirmingReset(false);
                  onResetSafePreset();
                }}
                className="rounded border border-[#262C36] bg-[#0F1217] px-2 py-1 text-[11px] font-medium text-[#388BFD] hover:border-[#388BFD]/60"
              >
                Reset Safe Preset
              </button>
            </div>
          </div>

          {confirmingReset ? (
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded border border-[#F59E0B]/50 bg-[#F59E0B]/10 px-2.5 py-2 text-xs text-[#ECEFF4]">
              <span>Wipe active Live Match draft and reset to safe preset?</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setConfirmingReset(false);
                    setUploadReport(null);
                    onResetSafePreset();
                  }}
                  className="rounded bg-[#E84057] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#DC2626]"
                >
                  Confirm Reset
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmingReset(false)}
                  className="rounded border border-[#262C36] bg-[#0F1217] px-2.5 py-1 text-[11px] font-medium text-[#9AA4B2] hover:text-[#ECEFF4]"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : null}

          <input
            type="file"
            accept=".json,.jsonl"
            disabled={isUploading}
            aria-label="Upload local GRID JSON or JSONL file"
            onChange={handleFileChange}
            className="block w-full text-xs text-[#9AA4B2] file:mr-3 file:rounded file:border file:border-[#262C36] file:bg-[#0F1217] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-[#ECEFF4] hover:file:border-[#388BFD]"
          />

          {isUploading ? (
            <div className="mt-2 text-[11px] font-medium text-[#388BFD]">
              Scanning local GRID stream (0 bytes uploaded)…
            </div>
          ) : null}

          {uploadReport ? (
            <div
              className={`mt-3 rounded border p-2.5 text-xs ${
                uploadReport.ok
                  ? "border-[#388BFD]/50 bg-[#388BFD]/10 text-[#ECEFF4]"
                  : "border-[#E84057]/60 bg-[#E84057]/10 text-[#ECEFF4]"
              }`}
            >
              {uploadReport.ok ? (
                <div>
                  Imported <strong>{uploadReport.seriesLabel}</strong> ({uploadReport.gamesParsed} games,{" "}
                  {uploadReport.reversalsApplied} GRID reversals reconciled).
                </div>
              ) : (
                <div>
                  <div className="font-semibold text-[#E84057]">
                    Upload Rejected Safely (Last Clean Draft Preserved)
                  </div>
                  <ul className="mt-1 space-y-1 text-[11px] text-[#ECEFF4]">
                    {uploadReport.errors.map((err, i) => (
                      <li key={i}>
                        Row {err.row} [{err.code}]: {err.message}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : null}
        </div>

        {/* Roster Comfort Pools + Historical Core Items */}
        <div className="mt-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#9AA4B2]">
            <span className="font-semibold uppercase tracking-wider text-[#ECEFF4]">
              Roster Comfort Pools &amp; Historical Core Items
            </span>
            <div className="flex items-center gap-1 rounded border border-[#262C36] bg-[#0F1217] p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setRosterMode("starters")}
                className={`rounded px-2 py-0.5 font-semibold transition-colors ${
                  rosterMode === "starters"
                    ? "bg-[#388BFD]/20 text-[#388BFD]"
                    : "text-[#9AA4B2] hover:text-[#ECEFF4]"
                }`}
              >
                Active 5 Starters
              </button>
              <button
                type="button"
                onClick={() => setRosterMode("all")}
                className={`rounded px-2 py-0.5 font-semibold transition-colors ${
                  rosterMode === "all"
                    ? "bg-[#C8AA6E]/20 text-[#C8AA6E]"
                    : "text-[#9AA4B2] hover:text-[#ECEFF4]"
                }`}
              >
                All Splits
              </button>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {[c9Team, oppTeam].map((team, idx) =>
            team ? (
              <div key={team.name} className="rounded border border-[#262C36] bg-[#171B22] p-3">
                <div className={`text-xs font-semibold mb-2 ${idx === 0 ? "text-[#388BFD]" : "text-[#E84057]"}`}>
                  {team.name} · {team.wins}W-{team.games - team.wins}L
                </div>
                <div className="space-y-2">
                  {filterRosterPlayersByMode(team.players, rosterMode).map((p) => (
                    <div key={`${p.role}-${p.name}`} className="rounded border border-[#262C36] bg-[#0F1217] p-2 text-xs">
                      <div className="flex items-center justify-between font-semibold text-[#ECEFF4]">
                        <span>
                          {p.role} · {p.name}
                        </span>
                        <span className="flex items-center gap-1.5 text-[11px] text-[#9AA4B2]">
                          {typeof p.avgGD14 === "number" ? (
                            <span
                              title="Average gold difference vs. same-role opponent at 14:00"
                              className={
                                p.avgGD14 >= 0 ? "text-[#34D399]" : "text-[#F87171]"
                              }
                            >
                              {p.avgGD14 >= 0 ? "+" : ""}
                              {p.avgGD14} GD@14
                            </span>
                          ) : null}
                          <span>{p.games}g</span>
                        </span>
                      </div>
                      <div className="mt-1.5 space-y-1">
                        {p.pool.slice(0, 3).map((cp) => {
                          const coreItems = champMap.get(cp.champ)?.coreItems ?? [];
                          return (
                            <div
                              key={cp.champ}
                              className="flex items-center justify-between gap-2 rounded bg-[#171B22] px-1.5 py-1"
                            >
                              <div className="flex items-center gap-1.5 min-w-0">
                                <ChampionAvatar name={cp.champ} size="xs" />
                                <span className="truncate text-[11px] font-medium text-[#ECEFF4]">
                                  {cp.champ}
                                </span>
                                <span
                                  title="Player's wins and games on this champion in GRID"
                                  className="text-[10px] text-[#9AA4B2]"
                                >
                                  ({cp.wins}W/{cp.games}g)
                                </span>
                              </div>
                              {coreItems.length > 0 ? (
                                <div className="flex items-center gap-1 shrink-0" title="Most-bought historical completed items on this champion">
                                  <span className="text-[10px] font-medium text-[#9AA4B2] mr-0.5">Core:</span>
                                  {coreItems.slice(0, 3).map((it) => (
                                    <ItemIcon key={it.id} id={it.id} name={it.name} count={it.count} />
                                  ))}
                                </div>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null
          )}
          </div>
        </div>
      </div>
    </div>
  );
}
