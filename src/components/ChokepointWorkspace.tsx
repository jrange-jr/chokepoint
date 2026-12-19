"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import rawData from "@/data/grid-aggregates.json";
import type { FirstPickSide, TeamRole, TeamSide } from "@/engine/grid-invariants";
import {
  applyBridgeDraftToBoard,
  type BridgeEventPayload,
  type BridgeInGameState,
} from "@/engine/live-bridge";
import {
  advanceLiveBo5Game,
  clearDraftBoardSlot,
  createLiveBo5Session,
  filterPickerChampions,
  flipLiveBo5Side,
  loadLiveBo5Session,
  popUndoSnapshot,
  pushUndoSnapshot,
  resolveAutoAdvanceTarget,
  saveLiveBo5Session,
  selectLiveBo5Game,
  shouldIgnoreUndoShortcut,
  updateLiveBo5GameBoard,
  type DraftUndoSnapshot,
  type LiveBo5Session,
} from "@/engine/live-session";
import {
  buildBoardAtDraftStep,
  buildBoardFromSeries,
  CUSTOM_SCRIM_OPPONENT,
  LIVE_MATCH_SERIES_ID,
} from "@/engine/presets";
import { loadScrimOverrides, saveScrimOverrides } from "@/engine/scrim-overrides";
import {
  applyBranchBBanPreview,
  assignOrSwapPickRole,
  holdPickAsUnassignedFlex,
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
  const [liveSession, setLiveSession] = useState<LiveBo5Session | null>(null);
  const [undoStack, setUndoStack] = useState<DraftUndoSnapshot[]>([]);
  const hydratedRef = useRef(false);
  const liveSeries = liveSession?.series ?? null;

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
  const [poolsFocusTeam, setPoolsFocusTeam] = useState<"c9" | "opp">("opp");
  const [mathDrawerOpen, setMathDrawerOpen] = useState(false);
  const [printModalOpen, setPrintModalOpen] = useState(false);
  const [pickerSearch, setPickerSearch] = useState("");
  const [pickerRoleFilter, setPickerRoleFilter] = useState<"ALL" | TeamRole>("ALL");
  const [showPicker, setShowPicker] = useState(false);
  const [autoAdvanceTurn, setAutoAdvanceTurn] = useState(false);
  const [lockAsFlex, setLockAsFlex] = useState(false);
  const pickerInputRef = useRef<HTMLInputElement | null>(null);
  const pickerContainerRef = useRef<HTMLDivElement | null>(null);

  // New Live Match / Custom Scrim Modal State
  const [newMatchModalOpen, setNewMatchModalOpen] = useState(false);
  const [newMatchOpponentSelect, setNewMatchOpponentSelect] = useState<string>(CUSTOM_SCRIM_OPPONENT);
  const [newMatchCustomName, setNewMatchCustomName] = useState<string>("");
  const [newMatchSide, setNewMatchSide] = useState<TeamSide>("B");
  const [newMatchFirstPickSide, setNewMatchFirstPickSide] = useState<FirstPickSide>("blue");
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
    const savedLive = loadLiveBo5Session(data);
    if (savedLive) {
      setLiveSession(savedLive);
      if (savedLive.activeSeriesSelected) {
        setSelectedSeriesId(LIVE_MATCH_SERIES_ID);
        setBoard(
          savedLive.boardsByGame[savedLive.viewingGameNumber] ?? savedLive.boardsByGame[1]
        );
      }
    }
    hydratedRef.current = true;
    return () => {
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!hydratedRef.current) return;
    saveLiveBo5Session(liveSession, data);
  }, [liveSession]);

  useEffect(() => {
    if (!showPicker) return undefined;
    const raf = window.requestAnimationFrame(() => {
      pickerInputRef.current?.focus();
      if (window.innerWidth < 1280) {
        pickerContainerRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [showPicker]);

  useEffect(() => {
    if (!newMatchModalOpen) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setNewMatchModalOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [newMatchModalOpen]);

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
  const sideToggleLocked =
    !isLiveMatch &&
    (board.blueTeamName.includes("Cloud9") || board.redTeamName.includes("Cloud9"));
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

  const resetCandidateSelection = () => {
    setSelectedRank(1);
    setHoveredRank(null);
  };

  const commitDraftEdit = (nextBoard: DraftBoardState) => {
    setUndoStack((prev) => pushUndoSnapshot(prev, { board, liveSession }));
    setBoard(nextBoard);
    if (nextBoard.seriesId === LIVE_MATCH_SERIES_ID && liveSession) {
      setLiveSession(updateLiveBo5GameBoard(liveSession, nextBoard, data));
    }
    resetCandidateSelection();
  };

  const handleUndo = () => {
    const { snapshot, nextStack } = popUndoSnapshot(undoStack);
    if (!snapshot) return;
    setUndoStack(nextStack);
    setStreamPlaying(false);
    setStreamStep(null);
    setBranchBPreview(null);
    setShowPicker(false);
    setBoard(snapshot.board);
    setLiveSession(snapshot.liveSession);
    setSelectedSeriesId(snapshot.board.seriesId);
    resetCandidateSelection();
  };

  const handleUndoRef = useRef(handleUndo);
  handleUndoRef.current = handleUndo;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        shouldIgnoreUndoShortcut({
          key: e.key,
          metaKey: e.metaKey,
          ctrlKey: e.ctrlKey,
          shiftKey: e.shiftKey,
          altKey: e.altKey,
          defaultPrevented: e.defaultPrevented,
          targetTagName: target?.tagName ?? null,
          targetIsContentEditable: Boolean(target?.isContentEditable),
        })
      ) {
        return;
      }
      e.preventDefault();
      handleUndoRef.current();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!streamPlaying || totalStreamSteps <= 0) return undefined;
    const timer = window.setInterval(() => {
      setStreamStep((prev) => {
        const next = (prev ?? 0) + 1;
        if (next >= totalStreamSteps) {
          setStreamPlaying(false);
          setBoard(buildBoardAtDraftStep(activeSeries, board.gameNumber, totalStreamSteps, data, board.c9Side));
          resetCandidateSelection();
          return totalStreamSteps;
        }
        setBoard(buildBoardAtDraftStep(activeSeries, board.gameNumber, next, data, board.c9Side));
        resetCandidateSelection();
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
      resetCandidateSelection();
    }
    setStreamPlaying(true);
  };

  const handleStreamStep = () => {
    if (totalStreamSteps <= 0) return;
    setStreamPlaying(false);
    const next = streamStep === null ? 1 : Math.min(totalStreamSteps, streamStep + 1);
    setStreamStep(next);
    setBoard(buildBoardAtDraftStep(activeSeries, board.gameNumber, next, data, board.c9Side));
    resetCandidateSelection();
  };

  const handleStreamReset = () => {
    setStreamPlaying(false);
    setStreamStep(null);
    setBoard(buildBoardFromSeries(activeSeries, board.gameNumber, data));
    resetCandidateSelection();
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
          resetCandidateSelection();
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
  const c9TeamName = board.c9Side === "B" ? board.blueTeamName : board.redTeamName;
  const oppTeamName = board.c9Side === "B" ? board.redTeamName : board.blueTeamName;
  const isCoachingCloud9 = c9TeamName.includes("Cloud9");
  const solver = useMemo(
    () => runChokepointSolver(boardForSolver, data, isCoachingCloud9 ? scrimOverrides : []),
    [boardForSolver, isCoachingCloud9, scrimOverrides]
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
    setBranchBPreview(null);
    if (target.seriesId === LIVE_MATCH_SERIES_ID && liveSession) {
      const nextSession: LiveBo5Session = { ...liveSession, activeSeriesSelected: true };
      setLiveSession(nextSession);
      setSelectedSeriesId(LIVE_MATCH_SERIES_ID);
      setBoard(
        nextSession.boardsByGame[nextSession.viewingGameNumber] ?? nextSession.boardsByGame[1]
      );
    } else {
      if (liveSession?.activeSeriesSelected) {
        setLiveSession({ ...liveSession, activeSeriesSelected: false });
      }
      setSelectedSeriesId(target.seriesId);
      const defaultG = Math.min(4, target.games.length);
      setBoard(buildBoardFromSeries(target, defaultG, data));
    }
    resetCandidateSelection();
  };

  const handleStartNewLiveMatch = () => {
    const resolvedOpponent =
      newMatchOpponentSelect === CUSTOM_SCRIM_OPPONENT
        ? newMatchCustomName.trim() || CUSTOM_SCRIM_OPPONENT
        : newMatchOpponentSelect;
    const nextSession = createLiveBo5Session(
      {
        opponentName: resolvedOpponent,
        c9Side: newMatchSide,
        firstPickSide: newMatchFirstPickSide,
        patch: newMatchPatch,
      },
      data
    );
    setStreamPlaying(false);
    setStreamStep(null);
    setLiveSession(nextSession);
    setUndoStack([]);
    setBranchBPreview(null);
    setSelectedSeriesId(LIVE_MATCH_SERIES_ID);
    setBoard(nextSession.boardsByGame[1]);
    resetCandidateSelection();
    setNewMatchModalOpen(false);
  };

  const handleAdvanceLiveGame = () => {
    if (!isLiveMatch || !liveSession) return;
    const next = advanceLiveBo5Game(liveSession, board, data);
    setStreamPlaying(false);
    setStreamStep(null);
    setLiveSession(next.session);
    setBranchBPreview(null);
    setBoard(next.board);
    resetCandidateSelection();
  };

  const handleReopenPhase2 = () => {
    setStreamPlaying(false);
    setStreamStep(null);
    const nextBoard: DraftBoardState = {
      ...board,
      bluePicks: board.bluePicks.map((s, i) => (i >= 3 ? { ...s, champ: null } : s)),
      redPicks: board.redPicks.map((s, i) => (i >= 3 ? { ...s, champ: null } : s)),
      activeTarget: { side: board.c9Side, kind: "pick", slotIndex: 3 },
    };
    commitDraftEdit(nextBoard);
  };

  const handleSelectGame = (g: number) => {
    setStreamPlaying(false);
    setStreamStep(null);
    setBranchBPreview(null);
    if (isLiveMatch && liveSession) {
      const synced = updateLiveBo5GameBoard(liveSession, board, data);
      const selected = selectLiveBo5Game(synced, g, data);
      setLiveSession(selected.session);
      setBoard(selected.board);
    } else {
      setBoard(buildBoardFromSeries(activeSeries, g, data));
    }
    resetCandidateSelection();
  };

  const handleToggleC9Side = (side: TeamSide) => {
    if (board.c9Side === side) return;
    setBranchBPreview(null);
    if (isLiveMatch && liveSession) {
      setUndoStack((prev) => pushUndoSnapshot(prev, { board, liveSession }));
      const flipped = flipLiveBo5Side(liveSession, board, side, data);
      setLiveSession(flipped.session);
      setBoard(flipped.board);
      resetCandidateSelection();
      return;
    }
    if (sideToggleLocked) {
      return;
    }
    commitDraftEdit({
      ...board,
      c9Side: side,
      activeTarget: {
        ...board.activeTarget,
        side,
      },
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
    setLockAsFlex(false);
    setShowPicker(true);
  };

  const handleClearSlot = (side: TeamSide, kind: "pick" | "ban", slotIndex: number) => {
    const nextBoard = clearDraftBoardSlot(board, side, kind, slotIndex);
    commitDraftEdit(nextBoard);
  };

  const handleMoveOffRole = (side: TeamSide, fromSlotIndex: number) => {
    const list = side === "B" ? board.bluePicks : board.redPicks;
    const champName = list[fromSlotIndex]?.champ;
    if (!champName) return;
    const champInfo = champMap.get(champName);
    const nextList = moveOffRolePickToPrimary(list, fromSlotIndex, champInfo);
    const nextBoard: DraftBoardState =
      side === "B"
        ? { ...board, bluePicks: nextList, activeTarget: { side, kind: "pick", slotIndex: fromSlotIndex } }
        : { ...board, redPicks: nextList, activeTarget: { side, kind: "pick", slotIndex: fromSlotIndex } };
    commitDraftEdit(nextBoard);
  };

  const handleAssignOrSwapRole = (
    side: TeamSide,
    fromSlotIndex: number,
    targetRole: TeamRole
  ) => {
    const list = side === "B" ? board.bluePicks : board.redPicks;
    const teamName = side === "B" ? board.blueTeamName : board.redTeamName;
    const teamPlayers = data.teams.find((t) => t.name === teamName)?.players ?? [];
    const nextList = assignOrSwapPickRole(list, fromSlotIndex, targetRole, teamPlayers);
    const nextBoard: DraftBoardState =
      side === "B"
        ? { ...board, bluePicks: nextList, activeTarget: { side, kind: "pick", slotIndex: fromSlotIndex } }
        : { ...board, redPicks: nextList, activeTarget: { side, kind: "pick", slotIndex: fromSlotIndex } };
    commitDraftEdit(nextBoard);
  };

  const handleHoldFlex = (side: TeamSide, slotIndex: number) => {
    const list = side === "B" ? board.bluePicks : board.redPicks;
    const champName = list[slotIndex]?.champ;
    if (!champName) return;
    const nextList = holdPickAsUnassignedFlex(list, slotIndex, champMap.get(champName));
    const nextBoard: DraftBoardState =
      side === "B"
        ? { ...board, bluePicks: nextList, activeTarget: { side, kind: "pick", slotIndex } }
        : { ...board, redPicks: nextList, activeTarget: { side, kind: "pick", slotIndex } };
    commitDraftEdit(nextBoard);
  };

  const handleApplyBan = (side: TeamSide, slotIndex: number, champName: string) => {
    const nextBans = [...(side === "B" ? board.blueBans : board.redBans)];
    nextBans[slotIndex] = champName;
    const nextBoardBase: DraftBoardState =
      side === "B" ? { ...board, blueBans: nextBans } : { ...board, redBans: nextBans };
    const nextTurn = resolveAutoAdvanceTarget(nextBoardBase);
    const nextBoard: DraftBoardState = nextTurn
      ? {
          ...nextBoardBase,
          activeTarget: { side: nextTurn.side, kind: nextTurn.kind, slotIndex: nextTurn.slotIndex },
        }
      : nextBoardBase;
    commitDraftEdit(nextBoard);
  };

  const assignChampionToTarget = (champName: string, roleOverride?: TeamRole) => {
    const cInfo = champMap.get(champName);
    const { side, kind, slotIndex } = board.activeTarget;
    let nextBoard: DraftBoardState;
    if (kind === "ban") {
      const nextBans = [...(side === "B" ? board.blueBans : board.redBans)];
      nextBans[slotIndex] = champName;
      nextBoard = side === "B" ? { ...board, blueBans: nextBans } : { ...board, redBans: nextBans };
    } else {
      const list = [...(side === "B" ? board.bluePicks : board.redPicks)];
      const existingRole = list[slotIndex]?.role;
      const isFlexPick = (cInfo?.flexRoles.length ?? 0) > 1;
      const shouldHoldFlex = lockAsFlex && slotIndex < 3 && isFlexPick && !roleOverride;
      const role = shouldHoldFlex ? null : roleOverride ?? existingRole ?? cInfo?.primaryRole ?? "MID";
      list[slotIndex] = {
        ...list[slotIndex],
        champ: champName,
        role,
        flex: isFlexPick,
        ...(shouldHoldFlex ? { playerName: undefined } : {}),
      };
      const nextOpen = list.findIndex((s) => !s.champ);
      nextBoard = {
        ...board,
        ...(side === "B" ? { bluePicks: list } : { redPicks: list }),
        activeTarget: {
          side,
          kind: "pick",
          slotIndex: nextOpen >= 0 ? nextOpen : slotIndex,
        },
      };
    }

    if (autoAdvanceTurn) {
      const nextTurn = resolveAutoAdvanceTarget(nextBoard);
      if (nextTurn) {
        nextBoard = {
          ...nextBoard,
          activeTarget: { side: nextTurn.side, kind: nextTurn.kind, slotIndex: nextTurn.slotIndex },
        };
        const nextRole =
          nextTurn.kind === "pick"
            ? (nextTurn.side === "B" ? nextBoard.bluePicks : nextBoard.redPicks)[nextTurn.slotIndex]?.role ?? "ALL"
            : "ALL";
        setPickerRoleFilter(nextRole);
        setPickerSearch("");
        setLockAsFlex(false);
        commitDraftEdit(nextBoard);
        return;
      }
    }

    commitDraftEdit(nextBoard);
    setShowPicker(false);
    setPickerSearch("");
    setLockAsFlex(false);
  };

  const handleLockCandidate = (cand: SolverCandidate) => {
    const side = board.c9Side;
    const list = [...(side === "B" ? board.bluePicks : board.redPicks)];
    const roleSlot = list.findIndex((s) => !s.champ && s.role === cand.role);
    const slotIdx =
      roleSlot >= 0
        ? roleSlot
        : board.activeTarget.side === side &&
          board.activeTarget.kind === "pick" &&
          !list[board.activeTarget.slotIndex]?.champ
        ? board.activeTarget.slotIndex
        : list.findIndex((s) => !s.champ);
    if (slotIdx < 0) return;
    const cInfo = champMap.get(cand.champ);
    list[slotIdx] = {
      ...list[slotIdx],
      champ: cand.champ,
      role: cand.role,
      flex: (cInfo?.flexRoles.length ?? 0) > 1,
    };
    const nextOpen = list.findIndex((s) => !s.champ);
    const nextBoard: DraftBoardState = {
      ...board,
      ...(side === "B" ? { bluePicks: list } : { redPicks: list }),
      activeTarget: {
        side,
        kind: "pick",
        slotIndex: nextOpen >= 0 ? nextOpen : slotIdx,
      },
    };
    commitDraftEdit(nextBoard);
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
    if (liveSession?.activeSeriesSelected) {
      setLiveSession({ ...liveSession, activeSeriesSelected: false });
    }
    setCustomSeries(imported);
    setSelectedSeriesId("local-import");
    setBranchBPreview(null);
    setBoard(buildBoardFromSeries(imported, games.length, data));
    resetCandidateSelection();
  };

  const handleResetSafePreset = () => {
    setCustomSeries(null);
    setLiveSession(null);
    setUndoStack([]);
    setSelectedSeriesId(initialSeries.seriesId);
    setBranchBPreview(null);
    setBoard(buildBoardFromSeries(initialSeries, Math.min(4, initialSeries.games.length), data));
    resetCandidateSelection();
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

  const pickerFiltered = useMemo(
    () => filterPickerChampions(data.champions, board, pickerRoleFilter, pickerSearch),
    [board, pickerRoleFilter, pickerSearch]
  );
  const filteredPickerChamps = pickerFiltered.openMatches;
  const unavailablePickerMatches = pickerFiltered.unavailableMatches;

  const isFocusedOnEmptyBan =
    board.activeTarget.kind === "ban" &&
    !(board.activeTarget.side === "B" ? board.blueBans : board.redBans)[
      board.activeTarget.slotIndex
    ];

  const c9TeamProfile = data.teams.find((t) => t.name === c9TeamName);
  const oppTeamProfile = data.teams.find((t) => t.name === oppTeamName);
  const activeTargetChamp =
    board.activeTarget.kind === "ban"
      ? (board.activeTarget.side === "B" ? board.blueBans : board.redBans)[board.activeTarget.slotIndex]
      : (board.activeTarget.side === "B" ? board.bluePicks : board.redPicks)[board.activeTarget.slotIndex]?.champ ?? null;

  return (
    <div className="min-h-screen bg-[#0F1217] text-[#ECEFF4] flex flex-col print:min-h-0 print:block print:bg-white print:text-black">
      {/* Block 1: Top Header Bar */}
      <TopHeaderBar
        seriesList={seriesList}
        selectedSeriesId={selectedSeriesId}
        onSelectSeries={handleSelectSeries}
        onOpenNewMatchModal={() => setNewMatchModalOpen(true)}
        isLiveMatch={isLiveMatch}
        latestLiveGameNumber={liveSession?.series.games.length}
        currentGamePickCount={currentGamePickCount}
        onAdvanceLiveGame={handleAdvanceLiveGame}
        gameNumber={board.gameNumber}
        onSelectGame={handleSelectGame}
        burnedCount={board.burnedChamps.length}
        c9Side={board.c9Side}
        sideToggleLocked={sideToggleLocked}
        onToggleC9Side={handleToggleC9Side}
        canUndo={undoStack.length > 0}
        onUndo={handleUndo}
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
        <div className="grid grid-cols-1 gap-2 lg:grid-cols-12 lg:gap-2.5">
          {/* Block 2: Left Blue Side */}
          <div className="lg:col-span-3">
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
              onAssignOrSwapRole={handleAssignOrSwapRole}
              onHoldFlex={handleHoldFlex}
              onOpenPoolsDrawer={() => {
                setPoolsFocusTeam(board.c9Side === "B" ? "c9" : "opp");
                setPoolsDrawerOpen(true);
              }}
            />
          </div>

          {/* Block 4: Center Rift Stage + CHOKEPOINT Call */}
          <div className="lg:col-span-6 flex flex-col gap-2.5">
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
              banRecommendations={solver.banRecommendations}
              selectedRank={selectedRank}
              hoveredRank={hoveredRank}
              duoFractures={solver.duoFractures}
              lockedCompProfile={solver.lockedCompProfile}
              draftComplete={solver.draftComplete}
              nextTurn={solver.nextTurn}
              firstPickSide={board.firstPickSide}
              c9Side={board.c9Side}
              blueTeamName={board.blueTeamName}
              redTeamName={board.redTeamName}
              activeTarget={board.activeTarget}
              isFocusedOnEmptyBan={isFocusedOnEmptyBan}
              c9WinPct={solver.liveWinProb.c9WinPct}
              isLiveMatch={isLiveMatch}
              latestLiveGameNumber={liveSession?.series.games.length}
              isBlankOpeningBoard={isBlankOpeningBoard}
              gameNumber={board.gameNumber}
              currentGamePickCount={currentGamePickCount}
              canPreviewBranchBBans={canPreviewBranchBBans}
              isPreviewingBranchBBans={previewTargets !== null}
              allBansComplete={
                boardForSolver.blueBans.filter(Boolean).length +
                  boardForSolver.redBans.filter(Boolean).length >=
                10
              }
              onAdvanceLiveGame={handleAdvanceLiveGame}
              onSelectGame={handleSelectGame}
              onReopenPhase2={handleReopenPhase2}
              onPreviewBranchBBans={handlePreviewBranchBBans}
              onExitBranchBBans={handleExitBranchBBans}
              onHoverRank={setHoveredRank}
              onSelectRank={setSelectedRank}
              onLockCandidate={handleLockCandidate}
              onApplyBan={handleApplyBan}
            />

            {/* Optional Quick Champion Assign Bar when a slot is clicked */}
            {showPicker ? (
              <div
                ref={pickerContainerRef}
                className="rounded-lg border border-[#C8AA6E]/50 bg-[#171B22] p-2.5"
              >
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
                            return r ? ` (${r})` : " (FLEX)";
                          })()
                        : ""}
                    </span>
                    <span className="rounded border border-[#262C36] bg-[#0F1217] px-2 py-0.5 text-[10px] font-medium text-[#9AA4B2]">
                      {totalOpenCount} open · {board.burnedChamps.length} burned · {data.champions.length} total champions
                    </span>
                    <button
                      type="button"
                      onClick={() => setAutoAdvanceTurn((v) => !v)}
                      title="Automatically advance along the official 20-step pick/ban snake order after each selection"
                      className={`rounded border px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                        autoAdvanceTurn
                          ? "border-[#10B981]/50 bg-[#10B981]/15 text-[#34D399]"
                          : "border-[#262C36] bg-[#0F1217] text-[#9AA4B2] hover:text-[#ECEFF4]"
                      }`}
                    >
                      Auto-Advance: {autoAdvanceTurn ? "ON" : "OFF"}
                    </button>
                    {board.activeTarget.kind === "pick" && board.activeTarget.slotIndex < 3 ? (
                      <button
                        type="button"
                        onClick={() => setLockAsFlex((v) => !v)}
                        title="Hold multi-role picks unassigned in B1–B3 / R1–R3 before committing a lane in Phase 2"
                        className={`rounded border px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                          lockAsFlex
                            ? "border-[#388BFD]/50 bg-[#388BFD]/20 text-[#388BFD]"
                            : "border-[#262C36] bg-[#0F1217] text-[#9AA4B2] hover:text-[#ECEFF4]"
                        }`}
                      >
                        Hold Flex: {lockAsFlex ? "ON" : "OFF"}
                      </button>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-2">
                    {activeTargetChamp ? (
                      <button
                        type="button"
                        onClick={() => {
                          handleClearSlot(
                            board.activeTarget.side,
                            board.activeTarget.kind,
                            board.activeTarget.slotIndex
                          );
                          setShowPicker(false);
                        }}
                        className="rounded border border-[#E84057]/50 bg-[#E84057]/15 px-2 py-1 text-[11px] font-semibold text-[#F87171] hover:bg-[#E84057]/25"
                      >
                        Clear Slot ({activeTargetChamp})
                      </button>
                    ) : null}
                    <input
                      ref={pickerInputRef}
                      type="text"
                      value={pickerSearch}
                      onChange={(e) => setPickerSearch(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Escape") {
                          e.preventDefault();
                          setShowPicker(false);
                          return;
                        }
                        if (e.key === "Enter" && filteredPickerChamps.length > 0) {
                          e.preventDefault();
                          assignChampionToTarget(filteredPickerChamps[0].name);
                        }
                      }}
                      placeholder="Search all 173 champions (Enter locks top)..."
                      className="rounded border border-[#262C36] bg-[#0F1217] px-2 py-1 text-xs text-[#ECEFF4] focus:border-[#388BFD] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPicker(false)}
                      className="min-h-[28px] min-w-[28px] text-xs text-[#9AA4B2] hover:text-[#ECEFF4]"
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
                        className={`min-h-[28px] rounded border px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                          isActive
                            ? "border-[#388BFD] bg-[#388BFD]/20 text-[#ECEFF4]"
                            : "border-[#262C36] bg-[#0F1217] text-[#9AA4B2] hover:border-[#4B5563] hover:text-[#ECEFF4]"
                        }`}
                      >
                        {roleOpt} ({count})
                      </button>
                    );
                  })}
                  {pickerSearch.trim().length > 0 && pickerRoleFilter !== "ALL" ? (
                    <span className="ml-1 text-[10px] font-medium text-[#388BFD]">
                      Searching all {data.champions.length} champions
                    </span>
                  ) : null}
                </div>

                {/* Scrollable Full Pro Roster Portrait Grid */}
                {filteredPickerChamps.length > 0 ? (
                  <div className="max-h-[190px] overflow-y-auto pr-1 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-1.5">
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
                          <div className="truncate text-[10px] text-[#9AA4B2] leading-tight">
                            {c.games === 0
                              ? "n=0 · No GRID pro games"
                              : `${c.primaryRole}${c.flexRoles.length > 1 ? " · FLEX" : ""} · n=${c.games}`}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="flex items-center justify-between rounded border border-[#262C36] bg-[#0F1217] px-3 py-2 text-xs text-[#9AA4B2]">
                    <span>No open champions match &ldquo;{pickerSearch}&rdquo;.</span>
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

                {unavailablePickerMatches.length > 0 ? (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-[#262C36] pt-1.5 text-[10px] text-[#9AA4B2]">
                    <span className="font-semibold text-[#9AA4B2]">Unavailable:</span>
                    {unavailablePickerMatches.map(({ champion, reason }) => (
                      <span
                        key={champion.name}
                        className="inline-flex items-center gap-1 rounded border border-[#262C36] bg-[#0F1217]/60 px-1.5 py-0.5 text-[#9AA4B2] opacity-75"
                      >
                        <span className="line-through">{champion.name}</span>
                        <span
                          className={`font-semibold ${
                            reason === "BURNED"
                              ? "text-[#C8AA6E]"
                              : reason === "BANNED"
                              ? "text-[#F87171]"
                              : "text-[#388BFD]"
                          }`}
                        >
                          {reason}
                        </span>
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>

          {/* Block 3: Right Red Side */}
          <div className="lg:col-span-3">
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
              onAssignOrSwapRole={handleAssignOrSwapRole}
              onHoldFlex={handleHoldFlex}
              onOpenPoolsDrawer={() => {
                setPoolsFocusTeam(board.c9Side === "R" ? "c9" : "opp");
                setPoolsDrawerOpen(true);
              }}
            />
          </div>
        </div>
      </main>

      <footer className="mx-auto w-full max-w-[1600px] px-4 pb-2.5 text-center text-[11px] text-[#9AA4B2] print:hidden">
        JR // CHOKEPOINT isn&apos;t endorsed by Riot Games and doesn&apos;t reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.
      </footer>

      {/* New Live Match / Custom Scrim Setup Modal */}
      {newMatchModalOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 print:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Start New Live Match or Custom Scrim"
          onClick={(e) => {
            if (e.target === e.currentTarget) setNewMatchModalOpen(false);
          }}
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
              {liveSession ? (
                <div className="rounded border border-[#F59E0B]/45 bg-[#F59E0B]/10 px-2.5 py-2 text-[11px] text-[#FEF3C7]">
                  Starting a new match will replace your active Live Bo5 ({liveSession.series.teamsLabel} · Game {liveSession.viewingGameNumber}).
                </div>
              ) : null}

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
                    Blue Side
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
                    Red Side
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#9AA4B2] mb-1">
                  First Pick Order (2026 Draft Selection)
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setNewMatchFirstPickSide("blue")}
                    className={`rounded border px-3 py-2 font-semibold transition-colors ${
                      newMatchFirstPickSide === "blue"
                        ? "border-[#388BFD] bg-[#388BFD]/20 text-[#388BFD]"
                        : "border-[#262C36] bg-[#171B22] text-[#9AA4B2] hover:text-[#ECEFF4]"
                    }`}
                  >
                    Blue Picks First
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewMatchFirstPickSide("red")}
                    className={`rounded border px-3 py-2 font-semibold transition-colors ${
                      newMatchFirstPickSide === "red"
                        ? "border-[#E84057] bg-[#E84057]/20 text-[#E84057]"
                        : "border-[#262C36] bg-[#171B22] text-[#9AA4B2] hover:text-[#ECEFF4]"
                    }`}
                  >
                    Red Picks First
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
        board={board}
        data={data}
        c9Team={c9TeamProfile}
        oppTeam={oppTeamProfile}
        champMap={champMap}
        fearlessShift={data.fearlessShift}
        scrimOverrides={scrimOverrides}
        onChangeOverrides={handleOverridesChange}
        onImportSeries={handleImportSeries}
        onResetSafePreset={handleResetSafePreset}
        hasActiveLiveDraft={Boolean(liveSession)}
        initialFocusTeam={poolsFocusTeam}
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
