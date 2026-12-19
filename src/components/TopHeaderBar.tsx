"use client";

import { useEffect, useRef, useState } from "react";
import type { TeamSide } from "@/engine/grid-invariants";
import { LIVE_MATCH_SERIES_ID, NEW_LIVE_MATCH_OPTION } from "@/engine/presets";
import type { ShowcaseSeries } from "@/engine/types";

export type BridgeStatus = "idle" | "connecting" | "connected" | "offline";

interface TopHeaderBarProps {
  seriesList: readonly ShowcaseSeries[];
  selectedSeriesId: string;
  onSelectSeries: (id: string) => void;
  onOpenNewMatchModal: () => void;
  isLiveMatch: boolean;
  latestLiveGameNumber?: number;
  currentGamePickCount: number;
  onAdvanceLiveGame: () => void;
  gameNumber: number;
  onSelectGame: (g: number) => void;
  burnedCount: number;
  c9Side: TeamSide;
  sideToggleLocked?: boolean;
  onToggleC9Side: (side: TeamSide) => void;
  canUndo?: boolean;
  onUndo?: () => void;
  blueTeamName: string;
  redTeamName: string;
  blueWinPct: number;
  c9WinPct: number;
  activeRank: 1 | 2 | 3;
  activeChamp?: string;
  winDeltaPct: number;
  safeFloorPct: number;
  punishCeilingPct: number;
  solverMs: number;
  streamStep: number | null;
  totalStreamSteps: number;
  streamPlaying: boolean;
  onStreamPlayPause: () => void;
  onStreamStep: () => void;
  onStreamReset: () => void;
  bridgeStatus: BridgeStatus;
  onToggleBridge: () => void;
  onOpenBurnedDrawer: () => void;
  onOpenMathDrawer: () => void;
  onOpenPrintCard: () => void;
}

export function TopHeaderBar({
  seriesList,
  selectedSeriesId,
  onSelectSeries,
  onOpenNewMatchModal,
  isLiveMatch,
  latestLiveGameNumber,
  currentGamePickCount,
  onAdvanceLiveGame,
  gameNumber,
  onSelectGame,
  burnedCount,
  c9Side,
  sideToggleLocked = false,
  onToggleC9Side,
  canUndo = false,
  onUndo,
  blueTeamName,
  redTeamName,
  blueWinPct,
  c9WinPct,
  activeRank,
  activeChamp,
  winDeltaPct,
  safeFloorPct,
  punishCeilingPct,
  solverMs,
  streamStep,
  totalStreamSteps,
  streamPlaying,
  onStreamPlayPause,
  onStreamStep,
  onStreamReset,
  bridgeStatus,
  onToggleBridge,
  onOpenBurnedDrawer,
  onOpenMathDrawer,
  onOpenPrintCard,
}: TopHeaderBarProps) {
  const [syncOpen, setSyncOpen] = useState(false);
  const [popoverShiftX, setPopoverShiftX] = useState(0);
  const syncRef = useRef<HTMLDivElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!syncOpen) {
      setPopoverShiftX(0);
      return undefined;
    }
    const onDocClick = (e: MouseEvent) => {
      if (syncRef.current && !syncRef.current.contains(e.target as Node)) {
        setSyncOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSyncOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [syncOpen]);

  useEffect(() => {
    if (!syncOpen) return undefined;
    const clampToViewport = () => {
      const el = popoverRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const rawLeft = rect.left - popoverShiftX;
      const rawRight = rect.right - popoverShiftX;
      const margin = 12;
      const vw = window.innerWidth;
      let nextShift = 0;
      if (rawRight > vw - margin) {
        nextShift = vw - margin - rawRight;
      }
      if (rawLeft + nextShift < margin) {
        nextShift = margin - rawLeft;
      }
      const rounded = Math.round(nextShift);
      if (rounded !== popoverShiftX) {
        setPopoverShiftX(rounded);
      }
    };
    clampToViewport();
    window.addEventListener("resize", clampToViewport);
    return () => window.removeEventListener("resize", clampToViewport);
  }, [syncOpen, popoverShiftX]);

  const activeSeries = seriesList.find((s) => s.seriesId === selectedSeriesId) ?? seriesList[0];
  const redWinPct = Math.round((100 - blueWinPct) * 10) / 10;
  const deltaStr = `${winDeltaPct >= 0 ? "+" : ""}${winDeltaPct.toFixed(1)}%`;
  const hasCloud9Team = blueTeamName.includes("Cloud9") || redTeamName.includes("Cloud9");
  const coachedTeamName = c9Side === "B" ? blueTeamName : redTeamName;
  const coachedTeamShort = coachedTeamName.includes("Cloud9") ? "C9" : coachedTeamName;
  const effectiveLatestLiveGame = latestLiveGameNumber ?? activeSeries?.games.length ?? gameNumber;

  const syncBadge =
    bridgeStatus === "connected"
      ? "Bridge Live"
      : streamPlaying
      ? `Streaming ${streamStep ?? 0}/${totalStreamSteps}`
      : streamStep !== null
      ? `${streamStep}/${totalStreamSteps}`
      : null;

  return (
    <header className="w-full border-b border-[#262C36] bg-[#12161D] px-2.5 2xl:px-4 py-2 print:hidden">
      <div className="mx-auto flex max-w-[1640px] flex-wrap xl:flex-nowrap items-center justify-between gap-1.5">
        {/* Brand + Series Selector + Live Match + Game Pills */}
        <div className="flex flex-wrap xl:flex-nowrap items-center gap-1.5">
          <div className="flex items-center gap-1.5">
            <span
              title="CHOKEPOINT"
              className="inline-flex h-6 w-6 items-center justify-center rounded bg-[#388BFD]/15 text-xs font-bold text-[#388BFD] border border-[#388BFD]/40"
            >
              CP
            </span>
            <div className="leading-none">
              <span className="block text-sm font-semibold tracking-wider text-[#ECEFF4]">
                JR // CHOKEPOINT
              </span>
              <span className="hidden sm:block text-[10px] text-[#9AA4B2]">
                Hard Fearless · 745 GRID (2025–Oct 2026)
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1">
            <select
              aria-label="Select Cloud9 Series"
              value={selectedSeriesId}
              onChange={(e) => {
                if (e.target.value === NEW_LIVE_MATCH_OPTION) {
                  onOpenNewMatchModal();
                  return;
                }
                onSelectSeries(e.target.value);
              }}
              className="max-w-[148px] 2xl:max-w-[168px] truncate rounded border border-[#262C36] bg-[#171B22] px-1.5 py-1 text-xs font-medium text-[#ECEFF4] focus:border-[#388BFD] focus:outline-none"
            >
              {seriesList.map((s) => (
                <option key={s.seriesId} value={s.seriesId}>
                  {s.seriesId === LIVE_MATCH_SERIES_ID ? `LIVE · ${s.teamsLabel}` : `${s.teamsLabel} · ${s.event}`}
                </option>
              ))}
              <option value={NEW_LIVE_MATCH_OPTION}>+ New Live Match (Any Opponent)…</option>
            </select>

            <button
              type="button"
              onClick={onOpenNewMatchModal}
              className="whitespace-nowrap rounded border border-[#388BFD]/45 bg-[#388BFD]/12 px-1.5 2xl:px-2 py-1 text-xs font-semibold text-[#388BFD] hover:bg-[#388BFD]/20 transition-colors"
            >
              + New Live Match
            </button>
          </div>

          {/* Game 1-5 Pills + Burned Ledger Drawer Trigger + Live Next Game Action */}
          <div className="flex flex-wrap xl:flex-nowrap items-center gap-0.5 rounded border border-[#262C36] bg-[#0F1217] p-0.5">
            {[1, 2, 3, 4, 5].map((g) => {
              const gameData = activeSeries?.games[g - 1];
              const isSelected = g === gameNumber;
              const isAvailable = Boolean(gameData);
              const anyTeamWon = Boolean(gameData?.teams.some((t) => t.won));
              const hasOutcome = !isLiveMatch && anyTeamWon;
              const perspectiveTeam =
                gameData?.teams.find((t) => t.name.includes("Cloud9")) ??
                gameData?.teams.find((t) => t.side === c9Side);
              const c9Won = perspectiveTeam?.won;
              return (
                <button
                  key={g}
                  type="button"
                  disabled={!isAvailable}
                  onClick={() => isAvailable && onSelectGame(g)}
                  className={`rounded px-1.5 2xl:px-2 py-0.5 text-xs font-medium transition-colors ${
                    isSelected
                      ? "bg-[#C8AA6E]/20 text-[#C8AA6E] border border-[#C8AA6E]/50"
                      : isAvailable
                      ? "text-[#9AA4B2] hover:bg-[#171B22] hover:text-[#ECEFF4]"
                      : "text-[#9AA4B2]/60 cursor-not-allowed"
                  }`}
                >
                  G{g}
                  {hasOutcome ? (
                    <span className={`ml-0.5 ${c9Won ? "text-[#388BFD]" : "text-[#E84057]"}`}>
                      {c9Won ? "✓" : "✕"}
                    </span>
                  ) : null}
                </button>
              );
            })}
            <button
              type="button"
              onClick={onOpenBurnedDrawer}
              className="ml-0.5 whitespace-nowrap rounded bg-[#171B22] px-1.5 2xl:px-2 py-0.5 text-xs font-semibold text-[#C8AA6E] border border-[#C8AA6E]/35 hover:bg-[#1F2530]"
            >
              G{gameNumber} · {burnedCount} Burned ▾
            </button>
            {isLiveMatch && gameNumber < effectiveLatestLiveGame ? (
              <button
                type="button"
                onClick={() => onSelectGame(effectiveLatestLiveGame)}
                title={`Jump back to latest live Game ${effectiveLatestLiveGame} without altering earlier games`}
                className="ml-0.5 whitespace-nowrap rounded border border-[#388BFD]/45 bg-[#388BFD]/15 px-1.5 2xl:px-2 py-0.5 text-xs font-semibold text-[#388BFD] hover:bg-[#388BFD]/25 transition-colors"
              >
                View Latest Game (G{effectiveLatestLiveGame}) →
              </button>
            ) : isLiveMatch && gameNumber < 5 ? (
              <button
                type="button"
                disabled={currentGamePickCount === 0}
                onClick={onAdvanceLiveGame}
                title={
                  currentGamePickCount === 0
                    ? "Lock at least 1 pick in this game before advancing"
                    : `Burn ${currentGamePickCount} picks from Game ${gameNumber} and advance to Game ${gameNumber + 1}`
                }
                className={`ml-0.5 whitespace-nowrap rounded px-1.5 2xl:px-2 py-0.5 text-xs font-semibold transition-colors ${
                  currentGamePickCount > 0
                    ? "bg-[#10B981]/20 text-[#34D399] border border-[#10B981]/45 hover:bg-[#10B981]/30"
                    : "bg-[#171B22] text-[#9AA4B2]/60 border border-[#262C36] cursor-not-allowed"
                }`}
              >
                Next Game (Burn {currentGamePickCount > 0 ? `${currentGamePickCount} ` : ""}Picks) →
              </button>
            ) : null}
          </div>
        </div>

        {/* Calm Consolidated Actions: Live Sync Popover + Side Toggle + Print + Math */}
        <div className="flex flex-wrap xl:flex-nowrap items-center gap-1.5">
          <div className="relative" ref={syncRef}>
            <button
              type="button"
              onClick={() => setSyncOpen((v) => !v)}
              aria-expanded={syncOpen}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded border px-2 py-1 text-xs font-medium transition-colors ${
                bridgeStatus === "connected" || streamPlaying
                  ? "border-[#10B981]/50 bg-[#10B981]/15 text-[#34D399]"
                  : "border-[#262C36] bg-[#171B22] text-[#ECEFF4] hover:border-[#388BFD]/60"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  bridgeStatus === "connected" || streamPlaying
                    ? "bg-[#10B981] animate-pulse"
                    : streamStep !== null
                    ? "bg-[#C8AA6E]"
                    : "bg-[#64748B]"
                }`}
              />
              <span>Live Sync{syncBadge ? ` · ${syncBadge}` : ""} ▾</span>
            </button>

            {syncOpen ? (
              <div
                ref={popoverRef}
                style={
                  popoverShiftX !== 0
                    ? { transform: `translateX(${popoverShiftX}px)` }
                    : undefined
                }
                className="absolute left-0 z-40 mt-1.5 w-72 max-w-[calc(100vw-24px)] rounded-lg border border-[#262C36] bg-[#12161D] p-3 shadow-2xl"
                role="dialog"
                aria-label="Live Sync Controls"
              >
                <div className="flex items-center justify-between border-b border-[#262C36] pb-2 mb-2.5">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#ECEFF4]">
                    Live Draft Feed (GRID Replay)
                  </span>
                  {streamStep !== null ? (
                    <span className="text-[11px] font-semibold text-[#C8AA6E]">
                      Step {streamStep}/{totalStreamSteps}
                    </span>
                  ) : null}
                </div>

                {totalStreamSteps > 0 ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={onStreamPlayPause}
                      className={`flex-1 rounded px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                        streamPlaying
                          ? "bg-[#C8AA6E]/20 text-[#C8AA6E] border border-[#C8AA6E]/40"
                          : "bg-[#388BFD] text-white hover:bg-[#2F7AE5]"
                      }`}
                    >
                      {streamPlaying ? "Pause" : "Play"}
                    </button>
                    <button
                      type="button"
                      onClick={onStreamStep}
                      className="rounded border border-[#262C36] bg-[#171B22] px-2.5 py-1.5 text-xs font-medium text-[#ECEFF4] hover:border-[#388BFD]"
                    >
                      Step
                    </button>
                    <button
                      type="button"
                      onClick={onStreamReset}
                      className="rounded border border-[#262C36] bg-[#171B22] px-2.5 py-1.5 text-xs font-medium text-[#9AA4B2] hover:text-[#ECEFF4]"
                    >
                      Reset
                    </button>
                  </div>
                ) : (
                  <div className="rounded border border-[#262C36] bg-[#171B22] px-2.5 py-1.5 text-[11px] text-[#9AA4B2]">
                    Manual / Live Scrim board active — click any slot to draft or connect Local Riot Bridge below.
                  </div>
                )}

                <div className="mt-3 border-t border-[#262C36] pt-2.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[#9AA4B2] mb-1.5">
                    Local Bridge
                  </div>
                  <p className="mb-1.5 text-[10px] leading-snug text-[#9AA4B2]">
                    Optional, off by default, read-only, practice/scrim use only · never reads game memory · never unmasks ranked lobbies · Riot Developer Portal registration required before public player distribution.
                  </p>
                  <button
                    type="button"
                    onClick={onToggleBridge}
                    className={`w-full rounded border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                      bridgeStatus === "connected"
                        ? "border-[#10B981]/50 bg-[#10B981]/15 text-[#34D399]"
                        : bridgeStatus === "offline"
                        ? "border-[#E84057]/50 bg-[#E84057]/10 text-[#F87171]"
                        : "border-[#262C36] bg-[#171B22] text-[#ECEFF4] hover:border-[#388BFD]/60"
                    }`}
                  >
                    {bridgeStatus === "connected"
                      ? "Bridge Live (LCU/2999) · Disconnect"
                      : bridgeStatus === "connecting"
                      ? "Connecting Bridge…"
                      : bridgeStatus === "offline"
                      ? "Bridge Offline · Retry"
                      : "Connect Local LoL Bridge"}
                  </button>
                  <p className="mt-1 text-[10px] text-[#9AA4B2]">
                    Zero background polling. Run <code>npm run live-bridge</code> locally to stream Riot LCU &amp; <code>127.0.0.1:2999</code>.
                  </p>
                </div>
              </div>
            ) : null}
          </div>

          {onUndo ? (
            <button
              type="button"
              disabled={!canUndo}
              onClick={onUndo}
              title={canUndo ? "Undo last draft edit (Cmd/Ctrl+Z)" : "Nothing to undo"}
              className={`whitespace-nowrap rounded border px-2 py-1 text-xs font-medium transition-colors ${
                canUndo
                  ? "border-[#262C36] bg-[#171B22] text-[#ECEFF4] hover:border-[#388BFD]/60"
                  : "border-[#262C36] bg-[#171B22]/60 text-[#9AA4B2]/60 cursor-not-allowed"
              }`}
            >
              ↺ Undo
            </button>
          ) : null}

          <div className="flex items-center rounded border border-[#262C36] bg-[#0F1217] p-0.5 text-xs">
            <button
              type="button"
              disabled={sideToggleLocked && c9Side !== "B"}
              onClick={() => onToggleC9Side("B")}
              title={
                sideToggleLocked && c9Side !== "B"
                  ? "Historical match: Cloud9 Kia played Red Side in this game. Use + New Live Match to swap sides."
                  : "Coach Blue Side"
              }
              className={`whitespace-nowrap rounded px-1.5 2xl:px-2 py-0.5 font-medium ${
                c9Side === "B"
                  ? "bg-[#388BFD]/20 text-[#388BFD]"
                  : sideToggleLocked
                  ? "text-[#4B5563] opacity-45 cursor-not-allowed"
                  : "text-[#9AA4B2] hover:text-[#ECEFF4]"
              }`}
            >
              {hasCloud9Team || isLiveMatch ? "C9 Blue" : `Blue (${blueTeamName})`}
            </button>
            <button
              type="button"
              disabled={sideToggleLocked && c9Side !== "R"}
              onClick={() => onToggleC9Side("R")}
              title={
                sideToggleLocked && c9Side !== "R"
                  ? "Historical match: Cloud9 Kia played Blue Side in this game. Use + New Live Match to swap sides."
                  : "Coach Red Side"
              }
              className={`whitespace-nowrap rounded px-1.5 2xl:px-2 py-0.5 font-medium ${
                c9Side === "R"
                  ? "bg-[#E84057]/20 text-[#E84057]"
                  : sideToggleLocked
                  ? "text-[#4B5563] opacity-45 cursor-not-allowed"
                  : "text-[#9AA4B2] hover:text-[#ECEFF4]"
              }`}
            >
              {hasCloud9Team || isLiveMatch ? "C9 Red" : `Red (${redTeamName})`}
            </button>
          </div>

          <button
            type="button"
            onClick={onOpenPrintCard}
            className="whitespace-nowrap rounded border border-[#262C36] bg-[#171B22] px-2 py-1 text-xs font-medium text-[#ECEFF4] hover:border-[#C8AA6E]/60 hover:text-[#C8AA6E]"
          >
            Print Stage Card
          </button>

          <button
            type="button"
            onClick={onOpenMathDrawer}
            className="whitespace-nowrap rounded border border-[#262C36] bg-[#171B22] px-2 py-1 text-xs font-medium text-[#9AA4B2] hover:text-[#ECEFF4]"
          >
            Math &amp; Sources · {solverMs.toFixed(1)}ms
          </button>
        </div>
      </div>

      {/* Broadcast Live Draft Win-Rate Bar (BLUE left vs RED right) */}
      <div className="mx-auto mt-1.5 max-w-[1600px]">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs mb-1">
          <div className="flex items-center gap-2 font-semibold">
            <span className="text-[#388BFD]">
              BLUE · {blueTeamName} {blueWinPct.toFixed(1)}%
            </span>
            {c9Side === "B" ? (
              <span className="rounded bg-[#388BFD]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#388BFD]">
                OUR DRAFT
              </span>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#9AA4B2]">
            <span
              className="font-medium text-[#ECEFF4]"
              title="Logistic draft estimate from 745 historical GRID pro series (2025–Oct 2026); hold-out check showed no score lift over side-only baseline"
            >
              Empirical Draft Edge
            </span>
            <span>·</span>
            {activeChamp ? (
              <>
                <span title="Floor = worst-case opponent counter scenario; Ceiling = expected outcome weighted by opponent habits">
                  Floor–Ceiling (#{activeRank} {activeChamp}):{" "}
                  <strong className="font-semibold text-[#ECEFF4]">
                    {safeFloorPct.toFixed(1)}%–{punishCeilingPct.toFixed(1)}%
                  </strong>
                </span>
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-semibold border ${
                    winDeltaPct >= 0
                      ? "border-[#388BFD]/40 bg-[#388BFD]/15 text-[#388BFD]"
                      : "border-[#E84057]/40 bg-[#E84057]/15 text-[#E84057]"
                  }`}
                >
                  {deltaStr}
                </span>
              </>
            ) : (
              <span>
                Locked Draft · {coachedTeamShort}{" "}
                <strong className="font-semibold text-[#ECEFF4]">{c9WinPct.toFixed(1)}%</strong>
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 font-semibold">
            {c9Side === "R" ? (
              <span className="rounded bg-[#E84057]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#E84057]">
                OUR DRAFT
              </span>
            ) : null}
            <span className="text-[#E84057]">
              {redWinPct.toFixed(1)}% {redTeamName} · RED
            </span>
          </div>
        </div>
        <div
          className="relative flex h-2 w-full overflow-hidden rounded-full bg-[#1F2530]"
          role="meter"
          aria-label="Live Draft Win-Rate Bar"
          aria-valuenow={blueWinPct}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className="h-full transition-all duration-150 bg-[#388BFD]"
            style={{ width: `${blueWinPct}%` }}
          />
          <div
            className="h-full transition-all duration-150 bg-[#E84057]"
            style={{ width: `${redWinPct}%` }}
          />
          <div className="pointer-events-none absolute left-1/2 top-0 h-full w-0.5 -translate-x-1/2 bg-[#ECEFF4]/50" />
        </div>
      </div>
    </header>
  );
}
