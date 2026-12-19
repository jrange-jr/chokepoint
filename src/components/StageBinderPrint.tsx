"use client";

import { useEffect, useMemo, useState } from "react";
import {
  countEnabledStageBinderSections,
  createDefaultStageBinderConfig,
  isDefaultStageBinderConfig,
  loadStageBinderConfig,
  resolveStageBinderCoreItemRows,
  saveStageBinderConfig,
  STAGE_BINDER_SECTIONS,
  toggleStageBinderSection,
  type StageBinderConfig,
  type StageBinderSectionKey,
} from "@/engine/stage-binder";
import type {
  ChampionAggregate,
  DraftBoardState,
  GridAggregates,
  ShowcaseSeries,
  SolverResult,
  TeamAggregate,
} from "@/engine/types";

interface StageBinderPrintProps {
  open: boolean;
  onClose: () => void;
  board: DraftBoardState;
  series: ShowcaseSeries;
  solver: SolverResult;
  patchObjectives: GridAggregates["patchObjectives"];
  c9Team: TeamAggregate | undefined;
  oppTeam: TeamAggregate | undefined;
  champMap: Map<string, ChampionAggregate>;
}

function fmtSec(sec: number): string {
  if (!sec) return "—";
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
}

export function StageBinderPrint({
  open,
  onClose,
  board,
  series,
  solver,
  patchObjectives,
  c9Team,
  oppTeam,
  champMap,
}: StageBinderPrintProps) {
  const [config, setConfig] = useState<StageBinderConfig>(() =>
    createDefaultStageBinderConfig()
  );
  const [showWinPct, setShowWinPct] = useState(true);

  useEffect(() => {
    setConfig(loadStageBinderConfig());
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const handleToggleSection = (key: StageBinderSectionKey) => {
    setConfig((prev) => {
      const next = toggleStageBinderSection(prev, key);
      saveStageBinderConfig(next);
      return next;
    });
  };

  const handleResetDefault = () => {
    const defaults = createDefaultStageBinderConfig();
    setConfig(defaults);
    saveStageBinderConfig(defaults);
  };

  const patchMajor: "15.x" | "16.x" = board.patch.startsWith("15") ? "15.x" : "16.x";
  const obj = patchObjectives[patchMajor];
  const topCall = solver.candidates[0];
  const enabledCount = countEnabledStageBinderSections(config);
  const isDefault = isDefaultStageBinderConfig(config);

  return (
    <>
      {/* Broadcast-Calm Stage Binder Customizer & Live Preview Modal (Hidden on @media print) */}
      {open ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 print:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Stage Binder Customizer and Live Preview"
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-lg border border-[#262C36] bg-[#12161D] shadow-2xl">
            {/* Dark Broadcast Customizer Header */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#262C36] px-5 py-3">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#C8AA6E]">
                  1-Page LAN Stage Binder (Paper Stage Notes · Electronics Stay Backstage)
                </div>
                <h2 className="text-base font-bold text-[#ECEFF4]">
                  {series.teamsLabel} · Game {board.gameNumber} (Patch {board.patch})
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex cursor-pointer items-center gap-1.5 rounded border border-[#262C36] bg-[#171B22] px-2.5 py-1.5 text-xs font-medium text-[#ECEFF4]">
                  <input
                    type="checkbox"
                    checked={showWinPct}
                    onChange={() => setShowWinPct((v) => !v)}
                    className="h-3.5 w-3.5 accent-[#388BFD]"
                  />
                  <span>Show Edge %</span>
                </label>
                <button
                  type="button"
                  onClick={handleResetDefault}
                  disabled={isDefault}
                  className={`rounded border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                    isDefault
                      ? "border-[#262C36] bg-[#171B22] text-[#4B5563] cursor-not-allowed"
                      : "border-[#262C36] bg-[#171B22] text-[#9AA4B2] hover:border-[#C8AA6E]/60 hover:text-[#ECEFF4]"
                  }`}
                >
                  Reset Default
                </button>
                <button
                  type="button"
                  disabled={enabledCount === 0}
                  onClick={() => window.print()}
                  className={`whitespace-nowrap rounded px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                    enabledCount > 0
                      ? "bg-[#388BFD] text-white hover:bg-[#2F7AE5]"
                      : "bg-[#1F2530] text-[#4B5563] cursor-not-allowed"
                  }`}
                >
                  Print / Save 1-Page PDF
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded border border-[#262C36] bg-[#171B22] px-2.5 py-1.5 text-xs font-medium text-[#9AA4B2] hover:text-[#ECEFF4]"
                >
                  Close ✕
                </button>
              </div>
            </div>

            {/* Section Toggle Checklist (Hidden on @media print) */}
            <div className="border-b border-[#262C36] bg-[#0F1217] px-5 py-3">
              <div className="mb-2 flex items-center justify-between text-[11px]">
                <span className="font-semibold uppercase tracking-wider text-[#9AA4B2]">
                  Select Sections to Print ({enabledCount}/{STAGE_BINDER_SECTIONS.length} Included)
                </span>
                <span className="text-[#64748B]">
                  Saved automatically in local browser storage · Controls hidden on print
                </span>
              </div>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                {STAGE_BINDER_SECTIONS.map((sec) => {
                  const checked = config[sec.key];
                  return (
                    <label
                      key={sec.key}
                      className={`flex cursor-pointer items-start gap-2 rounded border px-2.5 py-1.5 text-xs transition-colors ${
                        checked
                          ? "border-[#388BFD]/50 bg-[#388BFD]/10 text-[#ECEFF4]"
                          : "border-[#262C36] bg-[#171B22] text-[#9AA4B2] hover:border-[#4B5563]"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => handleToggleSection(sec.key)}
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-[#388BFD]"
                      />
                      <span className="leading-snug font-medium">{sec.label}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            {/* Crisp White 1-Page Paper Live Preview */}
            <div className="flex-1 overflow-y-auto bg-[#0B0E13] p-4">
              <div className="mx-auto max-w-3xl rounded border border-slate-300 bg-white p-5 text-slate-900 shadow-lg">
                <BinderHeader board={board} series={series} solver={solver} showWinPct={showWinPct} />
                <BinderSheetContent
                  config={config}
                  board={board}
                  solver={solver}
                  obj={obj}
                  patchMajor={patchMajor}
                  topCall={topCall}
                  c9Team={c9Team}
                  oppTeam={oppTeam}
                  champMap={champMap}
                />
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* Dedicated @media print Single-Page Sheet (Only this renders on paper / PDF) */}
      <div className="hidden print:block bg-white text-black p-1">
        <BinderHeader board={board} series={series} solver={solver} showWinPct={showWinPct} />
        <BinderSheetContent
          config={config}
          board={board}
          solver={solver}
          obj={obj}
          patchMajor={patchMajor}
          topCall={topCall}
          c9Team={c9Team}
          oppTeam={oppTeam}
          champMap={champMap}
        />
      </div>
    </>
  );
}

function BinderHeader({
  board,
  series,
  solver,
  showWinPct,
}: {
  board: DraftBoardState;
  series: ShowcaseSeries;
  solver: SolverResult;
  showWinPct: boolean;
}) {
  const coachedTeamName = board.c9Side === "B" ? board.blueTeamName : board.redTeamName;
  const coachedTeamShort = coachedTeamName.includes("Cloud9") ? "C9" : coachedTeamName;
  return (
    <div className="mb-2.5 flex items-center justify-between border-b-2 border-slate-900 pb-2 print:mb-1.5 print:pb-1">
      <div>
        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-600">
          JR // CHOKEPOINT · 1-PAGE LAN STAGE BINDER (PAPER NOTES · ELECTRONICS STAY BACKSTAGE)
        </div>
        <h1 className="text-sm font-bold text-slate-950">
          {series.teamsLabel} — Game {board.gameNumber} (Patch {board.patch})
        </h1>
      </div>
      <div className="text-right text-[11px] text-slate-800">
        <div className="font-semibold">
          {coachedTeamShort} ({board.c9Side === "B" ? "Blue" : "Red"})
          {showWinPct ? `: ${solver.liveWinProb.c9WinPct.toFixed(1)}%` : ""} ·{" "}
          {board.burnedChamps.length} Burned
        </div>
        <div className="text-[10px] text-slate-600">
          {series.event} ({series.stage}) · GRID Data: 2025-01-15..2026-10-12
        </div>
      </div>
    </div>
  );
}

function BinderSheetContent({
  config,
  board,
  solver,
  obj,
  patchMajor,
  topCall,
  c9Team,
  oppTeam,
  champMap,
}: {
  config: StageBinderConfig;
  board: DraftBoardState;
  solver: SolverResult;
  obj: GridAggregates["patchObjectives"]["16.x"];
  patchMajor: "15.x" | "16.x";
  topCall: SolverResult["candidates"][0] | undefined;
  c9Team: TeamAggregate | undefined;
  oppTeam: TeamAggregate | undefined;
  champMap: Map<string, ChampionAggregate>;
}) {
  const oppCombinedBans = useMemo(() => {
    if (!oppTeam) return [];
    const m = new Map<string, number>();
    for (const b of oppTeam.phase1Bans) m.set(b.champ, (m.get(b.champ) || 0) + b.count);
    for (const b of oppTeam.phase2Bans) m.set(b.champ, (m.get(b.champ) || 0) + b.count);
    return [...m.entries()]
      .map(([champ, count]) => ({ champ, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);
  }, [oppTeam]);

  const enabledCount = countEnabledStageBinderSections(config);
  if (enabledCount === 0) {
    return (
      <div className="rounded border border-dashed border-slate-300 p-4 text-center text-xs text-slate-600">
        No Stage Binder sections selected. Check at least one section above or click{" "}
        <strong>Reset Default</strong>.
      </div>
    );
  }

  const activeRift = topCall?.rift ?? solver.lockedRift;
  const activeComp = topCall?.compProfile ?? solver.lockedCompProfile;
  const oppTeamName = board.c9Side === "B" ? board.redTeamName : board.blueTeamName;
  const c9TeamName = board.c9Side === "B" ? board.blueTeamName : board.redTeamName;
  const coachedTeamShort = c9TeamName.includes("Cloud9") ? "C9" : c9TeamName;
  const pivots = solver.candidates.slice(1);

  return (
    <div className="space-y-2.5 text-[11px] leading-snug text-slate-900 print:space-y-1.5 print:leading-tight">
      {/* 1. Draft Board & Live Win-Rate */}
      {config.draftBoard ? (
        <div className="break-inside-avoid rounded border border-slate-300 p-2.5 print:p-2">
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-700">
              Draft Board &amp; Empirical Draft Edge (GRID hold-out tested prior)
            </span>
            <span className="font-semibold text-slate-900">
              Blue {board.blueTeamName} {solver.liveWinProb.blueWinPct.toFixed(1)}% vs Red{" "}
              {board.redTeamName} {solver.liveWinProb.redWinPct.toFixed(1)}%
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            {/* Blue Side */}
            <div>
              <div className="font-bold text-blue-800">
                BLUE · {board.blueTeamName} {board.c9Side === "B" ? "(OURS)" : "(OPP)"}
              </div>
              <div className="text-[10px] text-slate-600">
                Bans: {board.blueBans.map((b, i) => b ?? `BB${i + 1}`).join(" · ")}
              </div>
              <div className="mt-1 grid grid-cols-1 gap-0.5">
                {board.bluePicks.map((s, idx) => (
                  <div key={`bp-${idx}`} className="flex items-center justify-between border-b border-slate-100 py-px">
                    <span className="text-slate-600">
                      B{idx + 1} {s.role ?? "FLEX"}
                      {s.playerName ? ` · ${s.playerName}` : ""}
                    </span>
                    <span className={s.champ ? "font-semibold text-slate-950" : "italic text-slate-600"}>
                      {s.champ ?? "OPEN"}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Red Side */}
            <div>
              <div className="font-bold text-rose-800">
                RED · {board.redTeamName} {board.c9Side === "R" ? "(OURS)" : "(OPP)"}
              </div>
              <div className="text-[10px] text-slate-600">
                Bans: {board.redBans.map((b, i) => b ?? `RB${i + 1}`).join(" · ")}
              </div>
              <div className="mt-1 grid grid-cols-1 gap-0.5">
                {board.redPicks.map((s, idx) => (
                  <div key={`rp-${idx}`} className="flex items-center justify-between border-b border-slate-100 py-px">
                    <span className="text-slate-600">
                      R{idx + 1} {s.role ?? "FLEX"}
                      {s.playerName ? ` · ${s.playerName}` : ""}
                    </span>
                    <span className={s.champ ? "font-semibold text-slate-950" : "italic text-slate-600"}>
                      {s.champ ?? "OPEN"}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1 pt-1 text-[10px] text-slate-700 print:mt-1 print:pt-0.5">
            <span>
              <strong>
                {coachedTeamShort} Comp Profile ({topCall ? `After #1 Call · ${activeComp.totalPicked}/5` : `Locked ${activeComp.totalPicked}/5`}):
              </strong>{" "}
              {activeComp.adCount} AD · {activeComp.apCount} AP
              {activeComp.mixedCount > 0 ? ` · ${activeComp.mixedCount} Mix` : ""} ·{" "}
              {activeComp.frontlineCount} Frontline
              {activeComp.warning ? ` (${activeComp.warning})` : ""}
            </span>
          </div>
        </div>
      ) : null}

      {/* 2. #1 CHOKEPOINT Call + Branch A/B + Ban/Steal Risk */}
      {config.primaryCall ? (
        <div className="break-inside-avoid rounded border border-slate-300 p-2.5 print:p-2">
          {topCall ? (
            <>
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5">
                <div className="font-bold uppercase tracking-wider text-slate-950">
                  #1 CHOKEPOINT CALL: Lock {topCall.champ} ({topCall.role}) —{" "}
                  {topCall.winProbPct.toFixed(1)}% ({topCall.winDeltaPct >= 0 ? "+" : ""}
                  {topCall.winDeltaPct.toFixed(1)}% · After #1 Call:{" "}
                  {topCall.safeFloorPct.toFixed(1)}%–{topCall.punishCeilingPct.toFixed(1)}%)
                </div>
                {topCall.holdRisk ? (
                  <span className="rounded border border-amber-400 bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                    {topCall.holdRisk.label}
                  </span>
                ) : null}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="rounded border border-slate-200 bg-slate-50 p-1.5">
                  <div className="font-bold text-blue-900">
                    {topCall.branchHold.startsWith("Phase-2 bans are complete")
                      ? "Branch A · If Enemy Picks Open Role"
                      : "Branch A · If Enemy Blinds Early"}
                  </div>
                  <p className="mt-0.5 text-slate-800">{topCall.branchBlind}</p>
                </div>
                <div className="rounded border border-slate-200 bg-slate-50 p-1.5">
                  <div className="font-bold text-amber-900">
                    {topCall.branchHold.startsWith("Phase-2 bans are complete")
                      ? "Phase-2 Counter / Pick-Order"
                      : "Branch B · If Held to Phase 2"}
                  </div>
                  <p className="mt-0.5 text-slate-800">{topCall.branchHold}</p>
                </div>
              </div>

              <p className="mt-1.5 text-slate-800">
                <strong>How to Win:</strong> {topCall.howToWin}
              </p>

              <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-700">
                {pivots.length > 0 ? (
                  <span>
                    <strong>Backup Pivots:</strong>{" "}
                    {pivots
                      .map(
                        (p) =>
                          `#${p.rank} ${p.champ} (${p.role}, ${p.winProbPct.toFixed(1)}%, ${
                            p.winDeltaPct >= 0 ? "+" : ""
                          }${p.winDeltaPct.toFixed(1)}%)`
                      )
                      .join(" · ")}
                  </span>
                ) : null}
                {topCall.duoNote ? (
                  <span className="font-semibold text-blue-900">{topCall.duoNote}</span>
                ) : null}
              </div>
            </>
          ) : (
            <div>
              <div className="font-bold uppercase tracking-wider text-slate-950">
                Draft Complete (5/5 Locked) — Projected {coachedTeamShort} Win Rate{" "}
                {solver.liveWinProb.c9WinPct.toFixed(1)}%
              </div>
              <p className="mt-0.5 text-slate-700">
                All pick slots locked. Execute early opening vector ({activeRift.c9VectorLabel}) and contest{" "}
                {activeRift.objectiveClockText}.
              </p>
            </div>
          )}
        </div>
      ) : null}

      {/* 3 & 4. Early Rift Macro + Enemy Repeat Tendencies (Side-by-side when both active, full-width otherwise) */}
      {config.earlyRiftMacro || config.enemyTendencies ? (
        <div
          className={`grid gap-2.5 ${
            config.earlyRiftMacro && config.enemyTendencies ? "grid-cols-2" : "grid-cols-1"
          }`}
        >
          {config.earlyRiftMacro ? (
            <div className="break-inside-avoid rounded border border-slate-300 p-2.5 print:p-2">
              <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-700">
                Early Rift Macro &amp; Patch {patchMajor} Clocks
              </div>
              <div className="space-y-0.5 text-slate-800">
                <div>
                  <strong>{c9TeamName} Vector:</strong> {activeRift.c9VectorLabel} —{" "}
                  {activeRift.supportScope === "GLOBAL_CHAMPION"
                    ? `global champion record ${activeRift.supportWins}W-${Math.max(0, activeRift.supportEvidenceN - activeRift.supportWins)}L (n=${activeRift.supportEvidenceN}, all sides/roles)`
                    : "no draft-specific Rift result sample"}
                </div>
                <div>
                  <strong>Severed:</strong> {activeRift.enemySeveredLabel}
                </div>
                {oppTeam?.earlyObjectives && oppTeam.earlyObjectives.firstVoidgrubsN > 0 ? (
                  <div>
                    <strong>{oppTeamName} Macro:</strong> 1ST GRUBS{" "}
                    {oppTeam.earlyObjectives.firstVoidgrubsPct.toFixed(1)}% (N=
                    {oppTeam.earlyObjectives.firstVoidgrubsN}) · 1ST DRAG{" "}
                    {oppTeam.earlyObjectives.firstDragonPct.toFixed(1)}% (N=
                    {oppTeam.earlyObjectives.firstDragonN})
                  </div>
                ) : (
                  <div>
                    <strong>{oppTeamName} Macro:</strong> Universal 745-series GRID priors active
                  </div>
                )}
              </div>
              <div className="mt-1.5 grid grid-cols-3 gap-1 border-t border-slate-200 pt-1 text-[10px] text-slate-700">
                <span>1st Grubs: {fmtSec(obj.voidgrubs.medianClockSec)}</span>
                <span>1st Drag: {fmtSec(obj.dragons.medianClockSec)}</span>
                <span>Herald: {fmtSec(obj.riftHerald.medianClockSec)}</span>
                <span>1st Tower: {fmtSec(obj.firstTower.medianClockSec)}</span>
                <span>Baron: {fmtSec(obj.baron.medianClockSec)}</span>
                <span>
                  {obj.atakhan.count > 0
                    ? `Atakhan: ${fmtSec(obj.atakhan.medianClockSec)}`
                    : "Atakhan: N/A (16.x)"}
                </span>
              </div>
            </div>
          ) : null}

          {config.enemyTendencies ? (
            <div className="break-inside-avoid rounded border border-slate-300 p-2.5 print:p-2">
              <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-700">
                {oppTeamName} Repeat Tendencies &amp; Open Role Threats
              </div>
              <div className="space-y-1 text-slate-800">
                <div>
                  <strong>Pinch Alerts:</strong>{" "}
                  {solver.pinchAlerts.length === 0
                    ? "No critical role pinches (3+ safe blinds available)."
                    : solver.pinchAlerts
                        .map(
                          (pa) =>
                            `${pa.role} ${pa.label} (${pa.topBlindOptions.join(", ") || "0 left"})`
                        )
                        .join(" · ")}
                </div>
                {oppTeam ? (
                  <>
                    <div>
                      <strong>Top Picks ({oppTeam.games}g):</strong>{" "}
                      {(oppTeam.topRepeatedPicks ?? [])
                        .slice(0, 5)
                        .map(
                          (pk) =>
                            `${pk.champ} (${pk.count}/${oppTeam.games}, ${Math.round(
                              (pk.count / Math.max(1, oppTeam.games)) * 100
                            )}%)`
                        )
                        .join(" · ")}
                    </div>
                    <div>
                      <strong>Top Bans:</strong>{" "}
                      {oppCombinedBans
                        .map(
                          (bn) =>
                            `${bn.champ} (${bn.count}/${oppTeam.games}, ${Math.round(
                              (bn.count / Math.max(1, oppTeam.games)) * 100
                            )}%)`
                        )
                        .join(" · ")}
                    </div>
                  </>
                ) : (
                  <div className="text-slate-600">
                    Custom scrim opponent — scout live picks against 745-series pro role pools.
                  </div>
                )}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* 5. Burned Fearless Ledger */}
      {config.burnedLedger ? (
        <div className="break-inside-avoid rounded border border-slate-300 p-2.5 print:p-2">
          <div className="mb-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-700">
            Hard Fearless Burned Ledger ({board.burnedChamps.length} Locked Out from{" "}
            {board.gameNumber <= 2 ? "Game 1" : `Games 1–${board.gameNumber - 1}`} · Bans Reset Each Game)
          </div>
          <div className="text-slate-800">
            {board.burnedChamps.length > 0
              ? (["TOP", "JGL", "MID", "BOT", "SUP"] as const)
                  .map((role) => {
                    const list = board.burnedChamps.filter(
                      (ch) => (champMap.get(ch)?.primaryRole ?? "MID") === role
                    );
                    return list.length > 0 ? `${role}: ${list.join(", ")}` : null;
                  })
                  .filter(Boolean)
                  .join(" · ")
              : "None — Game 1 opening draft (0 champions burned)."}
          </div>
        </div>
      ) : null}

      {/* 6. Core Items & Player GD@14 (Optional Deeper Macro Toggle) */}
      {config.coreItemsGd14 ? (
        <div className="break-inside-avoid rounded border border-slate-300 p-2.5 print:p-2">
          <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-700">
            Historical GRID Core Items &amp; Player GD@14
          </div>
          <div className="grid grid-cols-2 gap-2.5 print:gap-2">
            {[
              {
                label: c9TeamName,
                team: c9Team,
                slots: board.c9Side === "B" ? board.bluePicks : board.redPicks,
              },
              {
                label: oppTeamName,
                team: oppTeam,
                slots: board.c9Side === "B" ? board.redPicks : board.bluePicks,
              },
            ].map((sideInfo) => {
              const rows = resolveStageBinderCoreItemRows(
                board,
                sideInfo.team,
                sideInfo.slots,
                champMap
              );
              return (
                <div key={sideInfo.label}>
                  <div className="font-bold text-slate-900">{sideInfo.label}</div>
                  <div className="mt-0.5 space-y-0.5 text-[10px] text-slate-800 print:space-y-0">
                    {rows.map((row, idx) => {
                      const gdText =
                        row.avgGD14 !== null
                          ? `${row.avgGD14 >= 0 ? "+" : ""}${row.avgGD14} GD@14`
                          : "—";
                      const itemsText = row.items.join(", ");
                      return (
                        <div key={`${sideInfo.label}-${idx}`} className="border-b border-slate-100 py-px">
                          <span className="font-semibold">
                            {row.role ?? "FLEX"} {row.playerName}:
                          </span>{" "}
                          <span>{gdText}</span>
                          {row.isLocked && row.refChamp ? (
                            <span className="text-slate-600">
                              {" "}
                              · {row.refChamp}
                              {itemsText ? ` [${itemsText}]` : ""}
                            </span>
                          ) : row.refChamp ? (
                            <span className="text-slate-600">
                              {" "}
                              · Open (Top Avail: {row.refChamp}
                              {itemsText ? ` [${itemsText}]` : ""})
                            </span>
                          ) : (
                            <span className="italic text-slate-400"> · Open</span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
