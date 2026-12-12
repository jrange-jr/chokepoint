"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import rawData from "@/data/grid-aggregates.json";
import type { TeamRole, TeamSide } from "@/engine/grid-invariants";
import {
  applyBridgeDraftToBoard,
  type BridgeEventPayload,
  type BridgeInGameState,
} from "@/engine/live-bridge";
import {
  advanceLiveMatchToNextGame,
  buildBoardAtDraftStep,
  buildBoardFromSeries,
  createLiveMatchSeries,
  CUSTOM_SCRIM_OPPONENT,
  LIVE_MATCH_SERIES_ID,
} from "@/engine/presets";
import { loadScrimOverrides, saveScrimOverrides } from "@/engine/scrim-overrides";
import {
  applyBranchBBanPreview,
  moveOffRolePickToPrimary,
  runChokepointSolver,
} from "@/engine/solver";
import type {
  ChampionAggregate,
  DraftBoardState,
  GridAggregates,
  ScrimOverride,
  ShowcaseGame,
  ShowcaseSeries,
  SolverCandidate,
} from "@/engine/types";
import { BurnedLedgerDrawer } from "./BurnedLedgerDrawer";
import { ChampionAvatar } from "./ChampionAvatar";
import { ChokepointCallCard } from "./ChokepointCallCard";
import { MathSourcesDrawer } from "./MathSourcesDrawer";
import { PoolsScrimsDrawer } from "./PoolsScrimsDrawer";
import { RiftStagePanel } from "./RiftStagePanel";
import { StageBinderPrint } from "./StageBinderPrint";
import { TeamDraftColumn } from "./TeamDraftColumn";
import { type BridgeStatus, TopHeaderBar } from "./TopHeaderBar";

const data = rawData as unknown as GridAggregates;

export function ChokepointWorkspace() {
  const [customSeries, setCustomSeries] = useState<ShowcaseSeries | null>(null);
  const [liveSeries, setLiveSeries] = useState<ShowcaseSeries | null>(null);

  const seriesList = useMemo(() => {
    const extras: ShowcaseSeries[] = [];
    if (liveSeries) extras.push(liveSeries);
    if (customSeries) extras.push(customSeries);
    return [...extras, ...data.showcaseSeries];
  }, [liveSeries, customSeries]);

  // Boot directly into Cloud9 Kia vs LYON (3000378) Game 4 Match Point (30 Burned)
  const initialSeries = data.showcaseSeries[0];
  const [selectedSeriesId, setSelectedSeriesId] = useState<string>(initialSeries.seriesId);
  const [board, setBoard] = useState<DraftBoardState>(() =>
    buildBoardFromSeries(initialSeries, Math.min(4, initialSeries.games.length), data)
  );
  const [scrimOverrides, setScrimOverrides] = useState<ScrimOverride[]>([]);
  const [selectedRank, setSelectedRank] = useState<1 | 2 | 3>(1);
  const [hoveredRank, setHoveredRank] = useState<1 | 2 | 3 | null>(null);
  const [branchBPreview, setBranchBPreview] = useState<{
    seriesId: string;
    gameNumber: number;
    c9Side: TeamSide;
    targets: string[];
  } | null>(null);

  const [burnedDrawerOpen, setBurnedDrawerOpen] = useState(false);
  const [poolsDrawerOpen, setPoolsDrawerOpen] = useState(false);
  const [mathDrawerOpen, setMathDrawerOpen] = useState(false);
  const [printModalOpen, setPrintModalOpen] = useState(false);
  const [pickerSearch, setPickerSearch] = useState("");
  const [pickerRoleFilter, setPickerRoleFilter] = useState<"ALL" | TeamRole>("ALL");
  const [showPicker, setShowPicker] = useState(false);

  // New Live Match / Custom Scrim Modal State
  const [newMatchModalOpen, setNewMatchModalOpen] = useState(false);
  const [newMatchOpponentSelect, setNewMatchOpponentSelect] = useState<string>(CUSTOM_SCRIM_OPPONENT);
  const [newMatchCustomName, setNewMatchCustomName] = useState<string>("");
  const [newMatchSide, setNewMatchSide] = useState<TeamSide>("B");
  const [newMatchPatch, setNewMatchPatch] = useState<string>(data.meta.latestPatch ?? "16.17");

  const [mounted, setMounted] = useState(false);

  // In-browser Live Draft Feed (Play / Pause / Step / Reset)
  const [streamStep, setStreamStep] = useState<number | null>(null);
  const [streamPlaying, setStreamPlaying] = useState(false);

  // Opt-in Local Riot Companion Bridge (zero auto-poll on boot)
  const [bridgeStatus, setBridgeStatus] = useState<BridgeStatus>("idle");
  const [bridgeInGame, setBridgeInGame] = useState<BridgeInGameState | null>(null);
  const [bridgeNoticeDismissed, setBridgeNoticeDismissed] = useState(false);
  const eventSourceRef = useRef<EventSource | null>(null);

  useEffect(() => {
    setMounted(true);
    setScrimOverrides(loadScrimOverrides(data.champions));
    return () => {
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
    };
  }, []);

  const champMap = useMemo(() => {
    const m = new Map<string, ChampionAggregate>();
    for (const c of data.champions) m.set(c.name, c);
    return m;
  }, []);

  const gridOpponentTeams = useMemo(
    () => data.teams.filter((t) => t.name !== "Cloud9 Kia").map((t) => t.name),
    []
  );

  const activeSeries = useMemo(
    () => seriesList.find((s) => s.seriesId === selectedSeriesId) ?? seriesList[0],
    [seriesList, selectedSeriesId]
  );

  const isLiveMatch = selectedSeriesId === LIVE_MATCH_SERIES_ID;
  const activeGame = activeSeries.games[board.gameNumber - 1];
  const totalStreamSteps = activeGame?.draftActions.length ?? 0;
  const latestGridPatch = data.meta.latestPatch ?? board.patch;
  const earliestGridPatch = data.meta.patchRange.split("–")[0] || latestGridPatch;
  const patchProfileOptions = [...new Set([latestGridPatch, earliestGridPatch])];

  const currentGamePickCount = useMemo(
    () =>
      board.bluePicks.filter((s) => Boolean(s.champ)).length +
      board.redPicks.filter((s) => Boolean(s.champ)).length,
    [board.bluePicks, board.redPicks]
  );

  const currentGameBanCount = useMemo(
    () =>
      board.blueBans.filter((b) => Boolean(b)).length +
      board.redBans.filter((b) => Boolean(b)).length,
    [board.blueBans, board.redBans]
  );

  const isBlankOpeningBoard = currentGamePickCount === 0 && currentGameBanCount === 0;

  useEffect(() => {
    if (!streamPlaying || totalStreamSteps <= 0) return undefined;
    const timer = window.setInterval(() => {
      setStreamStep((prev) => {
        const next = (prev ?? 0) + 1;
        if (next >= totalStreamSteps) {
          setStreamPlaying(false);
          setBoard(buildBoardAtDraftStep(activeSeries, board.gameNumber, totalStreamSteps, data, board.c9Side));
          return totalStreamSteps;
        }
        setBoard(buildBoardAtDraftStep(activeSeries, board.gameNumber, next, data, board.c9Side));
        return next;
      });
    }, 750);
    return () => window.clearInterval(timer);
  }, [streamPlaying, totalStreamSteps, activeSeries, board.gameNumber, board.c9Side]);

  const handleStreamPlayPause = () => {
    if (totalStreamSteps <= 0) return;
    if (streamPlaying) {
      setStreamPlaying(false);
      return;
    }
    if (streamStep === null || streamStep >= totalStreamSteps) {
      setStreamStep(0);
      setBoard(buildBoardAtDraftStep(activeSeries, board.gameNumber, 0, data, board.c9Side));
    }
    setStreamPlaying(true);
  };

  const handleStreamStep = () => {
    if (totalStreamSteps <= 0) return;
    setStreamPlaying(false);
    const next = streamStep === null ? 1 : Math.min(totalStreamSteps, streamStep + 1);
    setStreamStep(next);
    setBoard(buildBoardAtDraftStep(activeSeries, board.gameNumber, next, data, board.c9Side));
  };

  const handleStreamReset = () => {
    setStreamPlaying(false);
    setStreamStep(null);
    setBoard(buildBoardFromSeries(activeSeries, board.gameNumber, data));
  };

  const handleToggleBridge = () => {
    if (bridgeStatus === "connected" || bridgeStatus === "connecting") {
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
      setBridgeStatus("idle");
      setBridgeInGame(null);
      return;
    }

    setBridgeNoticeDismissed(false);
    setBridgeStatus("connecting");
    const es = new EventSource("http://127.0.0.1:4141/events");
    eventSourceRef.current = es;

    es.onopen = () => {
      setBridgeStatus("connected");
    };

    es.addEventListener("sync", (ev) => {
      try {
        const payload = JSON.parse((ev as MessageEvent).data) as BridgeEventPayload;
        setBridgeStatus("connected");
        if (payload.draft) {
          setStreamPlaying(false);
          setStreamStep(null);
          setBranchBPreview(null);
          setBoard((prev) => applyBridgeDraftToBoard(prev, payload.draft!, data));
        }
        setBridgeInGame(payload.inGame ?? null);
      } catch {
        // Ignore malformed bridge packet
      }
    });

    es.onerror = () => {
      es.close();
      if (eventSourceRef.current === es) {
        eventSourceRef.current = null;
      }
      setBridgeStatus("offline");
    };
  };

  const previewTargets =
    branchBPreview?.seriesId === board.seriesId &&
    branchBPreview.gameNumber === board.gameNumber &&
    branchBPreview.c9Side === board.c9Side
      ? branchBPreview.targets
      : null;
  const boardForSolver = useMemo(
    () => applyBranchBBanPreview(board, previewTargets),
    [board, previewTargets]
  );
  const solver = useMemo(
    () => runChokepointSolver(boardForSolver, data, scrimOverrides),
    [boardForSolver, scrimOverrides]
  );

  const activeRank = hoveredRank ?? selectedRank;
  const activeCandidate =
    solver.candidates.find((c) => c.rank === activeRank) ?? solver.candidates[0];
  const enemyPhase2Bans = board.c9Side === "B" ? board.redBans : board.blueBans;
  const hasEmptyEnemyPhase2Ban = enemyPhase2Bans.slice(3, 5).some((ban) => !ban);
  const canPreviewBranchBBans =
    !isBlankOpeningBoard &&
    hasEmptyEnemyPhase2Ban &&
    Boolean(activeCandidate?.branchBanTargets.length);

  const handlePreviewBranchBBans = (targets: readonly string[]) => {
    setBranchBPreview({
      seriesId: board.seriesId,
      gameNumber: board.gameNumber,
      c9Side: board.c9Side,
      targets: [...targets],
    });
  };

  const handleExitBranchBBans = () => setBranchBPreview(null);

  const handleSelectSeries = (id: string) => {
    const target = seriesList.find((s) => s.seriesId === id) ?? seriesList[0];
    setStreamPlaying(false);
    setStreamStep(null);
    setSelectedSeriesId(target.seriesId);
    setBranchBPreview(null);
    const defaultG =
      target.seriesId === LIVE_MATCH_SERIES_ID
        ? target.games.length
        : Math.min(4, target.games.length);
    setBoard(buildBoardFromSeries(target, defaultG, data));
    setSelectedRank(1);
    setHoveredRank(null);
  };

  const handleStartNewLiveMatch = () => {
    const resolvedOpponent =
      newMatchOpponentSelect === CUSTOM_SCRIM_OPPONENT
        ? newMatchCustomName.trim() || CUSTOM_SCRIM_OPPONENT
        : newMatchOpponentSelect;
    const created = createLiveMatchSeries(
      {
        opponentName: resolvedOpponent,
        c9Side: newMatchSide,
        patch: newMatchPatch,
      },
      data
    );
    setStreamPlaying(false);
    setStreamStep(null);
    setLiveSeries(created.series);
    setBranchBPreview(null);
    setSelectedSeriesId(LIVE_MATCH_SERIES_ID);
    setBoard(created.board);
    setSelectedRank(1);
    setHoveredRank(null);
    setNewMatchModalOpen(false);
  };

  const handleAdvanceLiveGame = () => {
    if (!isLiveMatch || board.gameNumber >= 5) return;
    const next = advanceLiveMatchToNextGame(activeSeries, board, data);
    setStreamPlaying(false);
    setStreamStep(null);
    setLiveSeries(next.series);
    setBranchBPreview(null);
    setBoard(next.board);
    setSelectedRank(1);
    setHoveredRank(null);
  };

  const handleReopenPhase2 = () => {
    setStreamPlaying(false);
    setStreamStep(null);
    setBoard((prev) => ({
      ...prev,
      bluePicks: prev.bluePicks.map((s, i) => (i >= 3 ? { ...s, champ: null } : s)),
      redPicks: prev.redPicks.map((s, i) => (i >= 3 ? { ...s, champ: null } : s)),
      activeTarget: { side: prev.c9Side, kind: "pick", slotIndex: 3 },
    }));
    setSelectedRank(1);
    setHoveredRank(null);
  };

  const handleSelectGame = (g: number) => {
    setStreamPlaying(false);
    setStreamStep(null);
    setBoard(buildBoardFromSeries(activeSeries, g, data));
    setBranchBPreview(null);
    setSelectedRank(1);
    setHoveredRank(null);
  };

  const handleToggleC9Side = (side: TeamSide) => {
    setBranchBPreview(null);
    setBoard((prev) => {
      if (prev.seriesId === LIVE_MATCH_SERIES_ID && prev.c9Side !== side) {
        return {
          ...prev,
          c9Side: side,
          blueTeamName: prev.redTeamName,
          redTeamName: prev.blueTeamName,
          bluePicks: prev.redPicks,
          redPicks: prev.bluePicks,
          blueBans: prev.redBans,
          redBans: prev.blueBans,
          activeTarget: { side, kind: "pick", slotIndex: prev.activeTarget.slotIndex },
        };
      }
      return {
        ...prev,
        c9Side: side,
        activeTarget: { side, kind: "pick", slotIndex: prev.activeTarget.slotIndex },
      };
    });
  };

  const handleSelectSlot = (side: TeamSide, kind: "pick" | "ban", slotIndex: number) => {
    const slotRole =
      kind === "pick"
        ? (side === "B" ? board.bluePicks : board.redPicks)[slotIndex]?.role ?? null
        : null;
    setBoard((prev) => ({
      ...prev,
      activeTarget: { side, kind, slotIndex },
    }));
    setPickerRoleFilter(slotRole ?? "ALL");
    setPickerSearch("");
    setShowPicker(true);
  };

  const handleClearSlot = (side: TeamSide, kind: "pick" | "ban", slotIndex: number) => {
    setBoard((prev) => {
      if (kind === "ban") {
        const nextBans = [...(side === "B" ? prev.blueBans : prev.redBans)];
        nextBans[slotIndex] = null;
        return side === "B"
          ? { ...prev, blueBans: nextBans }
          : { ...prev, redBans: nextBans };
      }
      const nextPicks = [...(side === "B" ? prev.bluePicks : prev.redPicks)];
      nextPicks[slotIndex] = { ...nextPicks[slotIndex], champ: null };
      return side === "B"
        ? { ...prev, bluePicks: nextPicks, activeTarget: { side, kind, slotIndex } }
        : { ...prev, redPicks: nextPicks, activeTarget: { side, kind, slotIndex } };
    });
  };

  const handleMoveOffRole = (side: TeamSide, fromSlotIndex: number) => {
    setBoard((prev) => {
      const list = side === "B" ? prev.bluePicks : prev.redPicks;
      const champName = list[fromSlotIndex]?.champ;
      if (!champName) return prev;
      const champInfo = champMap.get(champName);
      const nextList = moveOffRolePickToPrimary(list, fromSlotIndex, champInfo);
      return side === "B"
        ? { ...prev, bluePicks: nextList, activeTarget: { side, kind: "pick", slotIndex: fromSlotIndex } }
        : { ...prev, redPicks: nextList, activeTarget: { side, kind: "pick", slotIndex: fromSlotIndex } };
    });
  };

  const assignChampionToTarget = (champName: string, roleOverride?: TeamRole) => {
    const cInfo = champMap.get(champName);
    setBoard((prev) => {
      const { side, kind, slotIndex } = prev.activeTarget;
      if (kind === "ban") {
        const nextBans = [...(side === "B" ? prev.blueBans : prev.redBans)];
        nextBans[slotIndex] = champName;
        return side === "B" ? { ...prev, blueBans: nextBans } : { ...prev, redBans: nextBans };
      }
      const list = [...(side === "B" ? prev.bluePicks : prev.redPicks)];
      const existingRole = list[slotIndex]?.role;
      const role = roleOverride ?? existingRole ?? cInfo?.primaryRole ?? "MID";
      list[slotIndex] = {
        ...list[slotIndex],
        champ: champName,
        role,
        flex: (cInfo?.flexRoles.length ?? 0) > 1,
      };
      const nextOpen = list.findIndex((s) => !s.champ);
      return {
        ...prev,
        ...(side === "B" ? { bluePicks: list } : { redPicks: list }),
        activeTarget: {
          side,
          kind: "pick",
          slotIndex: nextOpen >= 0 ? nextOpen : slotIndex,
        },
      };
    });
    setShowPicker(false);
    setPickerSearch("");
  };

  const handleLockCandidate = (cand: SolverCandidate) => {
    setBoard((prev) => {
      const side = prev.c9Side;
      const list = [...(side === "B" ? prev.bluePicks : prev.redPicks)];
      const roleSlot = list.findIndex((s) => !s.champ && s.role === cand.role);
      const slotIdx =
        roleSlot >= 0
          ? roleSlot
          : prev.activeTarget.side === side &&
            prev.activeTarget.kind === "pick" &&
            !list[prev.activeTarget.slotIndex]?.champ
          ? prev.activeTarget.slotIndex
          : list.findIndex((s) => !s.champ);
      if (slotIdx < 0) return prev;
      const cInfo = champMap.get(cand.champ);
      list[slotIdx] = {
        ...list[slotIdx],
        champ: cand.champ,
        role: cand.role,
        flex: (cInfo?.flexRoles.length ?? 0) > 1,
      };
      const nextOpen = list.findIndex((s) => !s.champ);
      return {
        ...prev,
        ...(side === "B" ? { bluePicks: list } : { redPicks: list }),
        activeTarget: {
          side,
          kind: "pick",
          slotIndex: nextOpen >= 0 ? nextOpen : slotIdx,
        },
      };
    });
    setSelectedRank(1);
    setHoveredRank(null);
  };

  const handleOverridesChange = (next: ScrimOverride[]) => {
    setScrimOverrides(next);
    saveScrimOverrides(next, data.champions);
  };

  const handleImportSeries = (label: string, games: ShowcaseGame[]) => {
    const imported: ShowcaseSeries = {
      seriesId: "local-import",
      event: "Local GRID Upload",
      stage: "Browser-Local",
      scheduledStart: new Date().toISOString(),
      teamsLabel: label,
      games,
    };
    setCustomSeries(imported);
    setSelectedSeriesId("local-import");
    setBranchBPreview(null);
    setBoard(buildBoardFromSeries(imported, games.length, data));
  };

  const handleResetSafePreset = () => {
    setCustomSeries(null);
    setSelectedSeriesId(initialSeries.seriesId);
    setBranchBPreview(null);
    setBoard(buildBoardFromSeries(initialSeries, Math.min(4, initialSeries.games.length), data));
  };

  const blueWinPct = useMemo(() => {
    if (hoveredRank !== null && activeCandidate) {
      return board.c9Side === "B"
        ? activeCandidate.winProbPct
        : Math.round((100 - activeCandidate.winProbPct) * 10) / 10;
    }
    return solver.liveWinProb.blueWinPct;
  }, [hoveredRank, activeCandidate, solver.liveWinProb.blueWinPct, board.c9Side]);

  const unavailableSet = useMemo(() => {
    const s = new Set<string>(board.burnedChamps);
    board.blueBans.forEach((b) => b && s.add(b));
    board.redBans.forEach((b) => b && s.add(b));
    board.bluePicks.forEach((p) => p.champ && s.add(p.champ));
    board.redPicks.forEach((p) => p.champ && s.add(p.champ));
    return s;
  }, [board]);

  const allOpenChamps = useMemo(
    () => data.champions.filter((c) => !unavailableSet.has(c.name)),
    [unavailableSet]
  );

  const totalOpenCount = allOpenChamps.length;

  const filteredPickerChamps = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    const list = allOpenChamps.filter((c) => {
      if (
        pickerRoleFilter !== "ALL" &&
        c.primaryRole !== pickerRoleFilter &&
        !c.flexRoles.includes(pickerRoleFilter)
      ) {
        return false;
      }
      if (q && !c.name.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });

    if (pickerRoleFilter !== "ALL") {
      list.sort((a, b) => {
        const aPrimary = a.primaryRole === pickerRoleFilter ? 0 : 1;
        const bPrimary = b.primaryRole === pickerRoleFilter ? 0 : 1;
        if (aPrimary !== bPrimary) return aPrimary - bPrimary;
        return a.idx - b.idx;
      });
    } else {
      list.sort((a, b) => a.idx - b.idx);
    }

    return list;
  }, [allOpenChamps, pickerRoleFilter, pickerSearch]);

  const c9TeamName = board.c9Side === "B" ? board.blueTeamName : board.redTeamName;
  const oppTeamName = board.c9Side === "B" ? board.redTeamName : board.blueTeamName;
  const c9TeamProfile = data.teams.find((t) => t.name === c9TeamName);
  const oppTeamProfile = data.teams.find((t) => t.name === oppTeamName);

  return (
    <div className="min-h-screen bg-[#0F1217] text-[#ECEFF4] flex flex-col print:min-h-0 print:block print:bg-white print:text-black">
      {/* Block 1: Top Header Bar */}
      <TopHeaderBar
        seriesList={seriesList}
        selectedSeriesId={selectedSeriesId}
        onSelectSeries={handleSelectSeries}
        onOpenNewMatchModal={() => setNewMatchModalOpen(true)}
        isLiveMatch={isLiveMatch}
        currentGamePickCount={currentGamePickCount}
        onAdvanceLiveGame={handleAdvanceLiveGame}
        gameNumber={board.gameNumber}
        onSelectGame={handleSelectGame}
        burnedCount={board.burnedChamps.length}
        c9Side={board.c9Side}
        onToggleC9Side={handleToggleC9Side}
        blueTeamName={board.blueTeamName}
        redTeamName={board.redTeamName}
        blueWinPct={blueWinPct}
        c9WinPct={solver.liveWinProb.c9WinPct}
        activeRank={activeCandidate?.rank ?? 1}
        activeChamp={activeCandidate?.champ}
        winDeltaPct={activeCandidate?.winDeltaPct ?? 0}
        safeFloorPct={activeCandidate?.safeFloorPct ?? solver.safeFloorPct}
        punishCeilingPct={activeCandidate?.punishCeilingPct ?? solver.punishCeilingPct}
        solverMs={mounted ? solver.elapsedMs : 1.0}
        streamStep={streamStep}
        totalStreamSteps={totalStreamSteps}
        streamPlaying={streamPlaying}
        onStreamPlayPause={handleStreamPlayPause}
        onStreamStep={handleStreamStep}
        onStreamReset={handleStreamReset}
        bridgeStatus={bridgeStatus}
        onToggleBridge={handleToggleBridge}
        onOpenBurnedDrawer={() => setBurnedDrawerOpen(true)}
        onOpenMathDrawer={() => setMathDrawerOpen(true)}
        onOpenPrintCard={() => {
          setBranchBPreview(null);
          setPrintModalOpen(true);
        }}
      />

      {previewTargets && solver.candidates.length === 0 ? (
        <div className="mx-auto mt-1.5 flex w-full max-w-[1600px] items-center justify-between gap-2 px-3.5 print:hidden">
          <span className="rounded border border-[#C8AA6E]/50 bg-[#C8AA6E]/10 px-2 py-1 text-[11px] font-semibold text-[#C8AA6E]">
            Previewing Branch B · Exit Preview
          </span>
          <button
            type="button"
            onClick={handleExitBranchBBans}
            className="rounded border border-[#C8AA6E]/50 bg-[#C8AA6E]/15 px-2 py-1 text-[11px] font-semibold text-[#C8AA6E]"
          >
            Exit Preview
          </button>
        </div>
      ) : null}

      {/* Opt-In Local Riot Bridge Status Banner (only shown after user clicks Connect) */}
      {bridgeStatus === "offline" && !bridgeNoticeDismissed ? (
        <div className="mx-auto mt-1.5 w-full max-w-[1600px] px-3.5 print:hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#E84057]/40 bg-[#E84057]/10 px-3 py-1.5 text-xs text-[#ECEFF4]">
            <span>
              Local Riot bridge not detected on <code>127.0.0.1:4141</code>. Run{" "}
              <code>npm run live-bridge</code> locally to stream Riot LCU Champ Select &amp; Live Client Data (<code>127.0.0.1:2999</code>).
            </span>
            <button
              type="button"
              onClick={() => setBridgeNoticeDismissed(true)}
              className="text-[#9AA4B2] hover:text-[#ECEFF4]"
            >
              Dismiss ✕
            </button>
          </div>
        </div>
      ) : null}

      {bridgeInGame ? (
        <div className="mx-auto mt-1.5 w-full max-w-[1600px] px-3.5 print:hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#10B981]/40 bg-[#10B981]/10 px-3 py-1.5 text-xs text-[#ECEFF4]">
            <span className="font-semibold text-[#34D399]">
              Live Client 2999 · {Math.floor(bridgeInGame.gameTimeSec / 60)}:
              {String(bridgeInGame.gameTimeSec % 60).padStart(2, "0")}
            </span>
            <span className="text-[#9AA4B2]">
              Dragons {bridgeInGame.objectives.dragons} · Grubs {bridgeInGame.objectives.voidgrubs} · Herald{" "}
              {bridgeInGame.objectives.heralds} · Baron {bridgeInGame.objectives.barons} · Turrets{" "}
              {bridgeInGame.objectives.turrets}
            </span>
          </div>
        </div>
      ) : null}

      {/* Main 3-Column Broadcast War Room (Blocks 2, 4, 3) */}
      <main className="mx-auto w-full max-w-[1600px] flex-1 px-3.5 py-2 print:hidden">
        <div className="grid grid-cols-1 gap-2.5 xl:grid-cols-12">
          {/* Block 2: Left Blue Side */}
          <div className="xl:col-span-3">
            <TeamDraftColumn
              side="B"
              teamName={board.blueTeamName}
              isC9={board.c9Side === "B"}
              bans={boardForSolver.blueBans}
              picks={board.bluePicks}
              teamPlayers={data.teams.find((team) => team.name === board.blueTeamName)?.players ?? []}
              activeTarget={board.activeTarget}
              pinchAlerts={solver.pinchAlerts}
              champMap={champMap}
              onSelectSlot={handleSelectSlot}
              onClearSlot={handleClearSlot}
              onMoveOffRole={handleMoveOffRole}
              onOpenPoolsDrawer={() => setPoolsDrawerOpen(true)}
            />
          </div>

          {/* Block 4: Center Rift Stage + CHOKEPOINT Call */}
          <div className="xl:col-span-6 flex flex-col gap-2.5">
            <RiftStagePanel
              rift={activeCandidate?.rift ?? solver.lockedRift}
              activeChamp={activeCandidate?.champ}
              isPreviewing={hoveredRank !== null}
              c9Side={board.c9Side}
              c9TeamName={c9TeamName}
              oppTeamName={oppTeamName}
              oppEarlyObjectives={oppTeamProfile?.earlyObjectives}
            />
            <ChokepointCallCard
              candidates={solver.candidates}
              selectedRank={selectedRank}
              hoveredRank={hoveredRank}
              duoFractures={solver.duoFractures}
              lockedCompProfile={solver.lockedCompProfile}
              draftComplete={solver.draftComplete}
              nextTurn={solver.nextTurn}
              c9WinPct={solver.liveWinProb.c9WinPct}
              isLiveMatch={isLiveMatch}
              isBlankOpeningBoard={isBlankOpeningBoard}
              gameNumber={board.gameNumber}
              currentGamePickCount={currentGamePickCount}
              canPreviewBranchBBans={canPreviewBranchBBans}
              isPreviewingBranchBBans={previewTargets !== null}
              onAdvanceLiveGame={handleAdvanceLiveGame}
              onReopenPhase2={handleReopenPhase2}
              onPreviewBranchBBans={handlePreviewBranchBBans}
              onExitBranchBBans={handleExitBranchBBans}
              onHoverRank={setHoveredRank}
              onSelectRank={setSelectedRank}
              onLockCandidate={handleLockCandidate}
            />

            {/* Optional Quick Champion Assign Bar when a slot is clicked */}
            {showPicker ? (
              <div className="rounded-lg border border-[#C8AA6E]/50 bg-[#171B22] p-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-[#C8AA6E]">
                      Assign {board.activeTarget.side === "B" ? "Blue" : "Red"}{" "}
                      {board.activeTarget.kind.toUpperCase()} #{board.activeTarget.slotIndex + 1}
                      {board.activeTarget.kind === "pick"
                        ? (() => {
                            const r = (
                              board.activeTarget.side === "B" ? board.bluePicks : board.redPicks
                            )[board.activeTarget.slotIndex]?.role;
                            return r ? ` (${r})` : "";
                          })()
                        : ""}
                    </span>
                    <span className="rounded border border-[#262C36] bg-[#0F1217] px-2 py-0.5 text-[10px] font-medium text-[#9AA4B2]">
                      {totalOpenCount} open · {board.burnedChamps.length} burned · {data.meta.seriesCount} GRID pro series
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={pickerSearch}
                      onChange={(e) => setPickerSearch(e.target.value)}
                      placeholder="Filter open pro champions..."
                      className="rounded border border-[#262C36] bg-[#0F1217] px-2 py-1 text-xs text-[#ECEFF4] focus:border-[#388BFD] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPicker(false)}
                      className="text-xs text-[#9AA4B2] hover:text-[#ECEFF4]"
                      aria-label="Close champion picker"
                    >
                      ✕
                    </button>
                  </div>
                </div>

                {/* Role Filter Pills */}
                <div className="mb-2 flex flex-wrap items-center gap-1">
                  {(["ALL", "TOP", "JGL", "MID", "BOT", "SUP"] as const).map((roleOpt) => {
                    const isActive = pickerRoleFilter === roleOpt;
                    const count =
                      roleOpt === "ALL"
                        ? totalOpenCount
                        : allOpenChamps.filter(
                            (c) => c.primaryRole === roleOpt || c.flexRoles.includes(roleOpt)
                          ).length;
                    return (
                      <button
                        key={roleOpt}
                        type="button"
                        onClick={() => setPickerRoleFilter(roleOpt)}
                        className={`rounded border px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                          isActive
                            ? "border-[#388BFD] bg-[#388BFD]/20 text-[#ECEFF4]"
                            : "border-[#262C36] bg-[#0F1217] text-[#9AA4B2] hover:border-[#4B5563] hover:text-[#ECEFF4]"
                        }`}
                      >
                        {roleOpt} ({count})
                      </button>
                    );
                  })}
                </div>

                {/* Scrollable Full Pro Roster Portrait Grid */}
                {filteredPickerChamps.length > 0 ? (
                  <div className="max-h-56 overflow-y-auto pr-1 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-1.5">
                    {filteredPickerChamps.map((c) => (
                      <button
                        key={c.name}
                        type="button"
                        onClick={() => assignChampionToTarget(c.name)}
                        className="flex items-center gap-2 rounded border border-[#262C36] bg-[#0F1217] px-2 py-1.5 text-left text-xs text-[#ECEFF4] hover:border-[#388BFD] transition-colors"
                      >
                        <ChampionAvatar name={c.name} size="sm" />
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-medium leading-tight">{c.name}</div>
                          <div className="text-[10px] text-[#9AA4B2] leading-tight">
                            {c.primaryRole}
                            {c.flexRoles.length > 1 ? " · FLEX" : ""}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="flex items-center justify-between rounded border border-[#262C36] bg-[#0F1217] px-3 py-2 text-xs text-[#9AA4B2]">
                    <span>No open pro champions match &ldquo;{pickerSearch}&rdquo; in {pickerRoleFilter}.</span>
                    <button
                      type="button"
                      onClick={() => {
                        setPickerRoleFilter("ALL");
                        setPickerSearch("");
                      }}
                      className="rounded border border-[#388BFD]/50 bg-[#388BFD]/15 px-2 py-0.5 text-[11px] font-semibold text-[#388BFD] hover:bg-[#388BFD]/25"
                    >
                      Show ALL ({totalOpenCount})
                    </button>
                  </div>
                )}
              </div>
            ) : null}
          </div>

          {/* Block 3: Right Red Side */}
          <div className="xl:col-span-3">
            <TeamDraftColumn
              side="R"
              teamName={board.redTeamName}
              isC9={board.c9Side === "R"}
              bans={boardForSolver.redBans}
              picks={board.redPicks}
              teamPlayers={data.teams.find((team) => team.name === board.redTeamName)?.players ?? []}
              activeTarget={board.activeTarget}
              pinchAlerts={solver.pinchAlerts}
              champMap={champMap}
              onSelectSlot={handleSelectSlot}
              onClearSlot={handleClearSlot}
              onMoveOffRole={handleMoveOffRole}
              onOpenPoolsDrawer={() => setPoolsDrawerOpen(true)}
            />
          </div>
        </div>
      </main>

      <footer className="mx-auto w-full max-w-[1600px] px-4 pb-2.5 text-center text-[10px] text-[#64748B] print:hidden">
        JR // CHOKEPOINT isn&apos;t endorsed by Riot Games and doesn&apos;t reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.
      </footer>

      {/* New Live Match / Custom Scrim Setup Modal */}
      {newMatchModalOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 print:hidden"
          role="dialog"
          aria-label="Start New Live Match or Custom Scrim"
        >
          <div className="w-full max-w-md rounded-lg border border-[#262C36] bg-[#12161D] p-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#262C36] pb-3">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#388BFD]">
                  Live Hard Fearless Series (Games 1–5)
                </div>
                <h2 className="text-base font-bold text-[#ECEFF4]">
                  New Live Match / Custom Scrim
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setNewMatchModalOpen(false)}
                className="rounded border border-[#262C36] bg-[#171B22] px-2 py-1 text-xs text-[#9AA4B2] hover:text-[#ECEFF4]"
              >
                ✕
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs">
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#9AA4B2] mb-1">
                  Cloud9 Kia Side (Game 1)
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setNewMatchSide("B")}
                    className={`rounded border px-3 py-2 font-semibold transition-colors ${
                      newMatchSide === "B"
                        ? "border-[#388BFD] bg-[#388BFD]/20 text-[#388BFD]"
                        : "border-[#262C36] bg-[#171B22] text-[#9AA4B2] hover:text-[#ECEFF4]"
                    }`}
                  >
                    Blue Side (First Pick)
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewMatchSide("R")}
                    className={`rounded border px-3 py-2 font-semibold transition-colors ${
                      newMatchSide === "R"
                        ? "border-[#E84057] bg-[#E84057]/20 text-[#E84057]"
                        : "border-[#262C36] bg-[#171B22] text-[#9AA4B2] hover:text-[#ECEFF4]"
                    }`}
                  >
                    Red Side (Counter Pick)
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="live-match-opponent"
                  className="block text-[11px] font-semibold uppercase tracking-wider text-[#9AA4B2] mb-1"
                >
                  Opponent Team
                </label>
                <select
                  id="live-match-opponent"
                  value={newMatchOpponentSelect}
                  onChange={(e) => setNewMatchOpponentSelect(e.target.value)}
                  className="w-full rounded border border-[#262C36] bg-[#171B22] px-2.5 py-2 text-xs text-[#ECEFF4] focus:border-[#388BFD] focus:outline-none"
                >
                  <option value={CUSTOM_SCRIM_OPPONENT}>Custom Scrim Opponent (Any Team)</option>
                  {gridOpponentTeams.map((tName) => (
                    <option key={tName} value={tName}>
                      {tName} (GRID Scouting Loaded)
                    </option>
                  ))}
                </select>
              </div>

              {newMatchOpponentSelect === CUSTOM_SCRIM_OPPONENT ? (
                <div>
                  <label
                    htmlFor="live-match-custom-name"
                    className="block text-[11px] font-semibold uppercase tracking-wider text-[#9AA4B2] mb-1"
                  >
                    Custom Scrim Team Name (Optional)
                  </label>
                  <input
                    id="live-match-custom-name"
                    type="text"
                    value={newMatchCustomName}
                    onChange={(e) => setNewMatchCustomName(e.target.value)}
                    placeholder="Custom Scrim Opponent"
                    className="w-full rounded border border-[#262C36] bg-[#171B22] px-2.5 py-1.5 text-xs text-[#ECEFF4] placeholder-[#4B5563] focus:border-[#388BFD] focus:outline-none"
                  />
                </div>
              ) : null}

              <div>
                <label
                  htmlFor="live-match-patch"
                  className="block text-[11px] font-semibold uppercase tracking-wider text-[#9AA4B2] mb-1"
                >
                  Patch Profile
                </label>
                <select
                  id="live-match-patch"
                  value={newMatchPatch}
                  onChange={(e) => setNewMatchPatch(e.target.value)}
                  className="w-full rounded border border-[#262C36] bg-[#171B22] px-2.5 py-1.5 text-xs text-[#ECEFF4] focus:border-[#388BFD] focus:outline-none"
                >
                  {patchProfileOptions.map((patch) => (
                    <option key={patch} value={patch}>
                      Patch {patch}{patch === latestGridPatch ? " · Latest in GRID" : " · Earliest in GRID"}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="mt-5 flex items-center justify-end gap-2 border-t border-[#262C36] pt-3">
              <button
                type="button"
                onClick={() => setNewMatchModalOpen(false)}
                className="rounded border border-[#262C36] bg-[#171B22] px-3 py-1.5 text-xs font-medium text-[#9AA4B2] hover:text-[#ECEFF4]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleStartNewLiveMatch}
                className="rounded bg-[#388BFD] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#2F7AE5]"
              >
                Start Game 1 Live Draft
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Slide-Over Drawers */}
      <BurnedLedgerDrawer
        open={burnedDrawerOpen}
        onClose={() => setBurnedDrawerOpen(false)}
        series={activeSeries}
        gameNumber={board.gameNumber}
        fearlessShift={data.fearlessShift}
        board={board}
        opponentTeam={oppTeamProfile}
        champions={data.champions}
      />

      <PoolsScrimsDrawer
        open={poolsDrawerOpen}
        onClose={() => setPoolsDrawerOpen(false)}
        c9Team={c9TeamProfile}
        oppTeam={oppTeamProfile}
        champMap={champMap}
        fearlessShift={data.fearlessShift}
        scrimOverrides={scrimOverrides}
        onChangeOverrides={handleOverridesChange}
        onImportSeries={handleImportSeries}
        onResetSafePreset={handleResetSafePreset}
      />

      <MathSourcesDrawer
        open={mathDrawerOpen}
        onClose={() => setMathDrawerOpen(false)}
        solver={solver}
        meta={data.meta}
      />

      <StageBinderPrint
        open={printModalOpen}
        onClose={() => setPrintModalOpen(false)}
        board={board}
        series={activeSeries}
        solver={solver}
        patchObjectives={data.patchObjectives}
        c9Team={c9TeamProfile}
        oppTeam={oppTeamProfile}
        champMap={champMap}
      />
    </div>
  );
}
