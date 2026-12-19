import type { BanRecommendation, CompProfileSummary, DuoFracture, SolverCandidate } from "@/engine/types";
import type { FirstPickSide, NextDraftTurn, TeamSide } from "@/engine/grid-invariants";
import { ChampionAvatar } from "./ChampionAvatar";

interface ChokepointCallCardProps {
  candidates: readonly SolverCandidate[];
  banRecommendations?: readonly BanRecommendation[];
  selectedRank: 1 | 2 | 3;
  hoveredRank: 1 | 2 | 3 | null;
  duoFractures: readonly DuoFracture[];
  lockedCompProfile: CompProfileSummary;
  draftComplete: boolean;
  nextTurn: NextDraftTurn | null;
  firstPickSide?: FirstPickSide;
  c9Side?: TeamSide;
  blueTeamName?: string;
  redTeamName?: string;
  activeTarget?: { side: TeamSide; kind: "pick" | "ban"; slotIndex: number };
  isFocusedOnEmptyBan?: boolean;
  c9WinPct: number;
  isLiveMatch: boolean;
  latestLiveGameNumber?: number;
  isBlankOpeningBoard?: boolean;
  gameNumber: number;
  currentGamePickCount: number;
  canPreviewBranchBBans: boolean;
  isPreviewingBranchBBans: boolean;
  allBansComplete?: boolean;
  onAdvanceLiveGame: () => void;
  onSelectGame?: (g: number) => void;
  onReopenPhase2: () => void;
  onPreviewBranchBBans: (targets: readonly string[]) => void;
  onExitBranchBBans: () => void;
  onHoverRank: (rank: 1 | 2 | 3 | null) => void;
  onSelectRank: (rank: 1 | 2 | 3) => void;
  onLockCandidate: (cand: SolverCandidate) => void;
  onApplyBan?: (side: TeamSide, slotIndex: number, champ: string) => void;
}

export function ChokepointCallCard({
  candidates,
  banRecommendations = [],
  selectedRank,
  hoveredRank,
  duoFractures,
  lockedCompProfile,
  draftComplete,
  nextTurn,
  firstPickSide = "blue",
  c9Side = "B",
  blueTeamName = "Blue",
  redTeamName = "Red",
  isFocusedOnEmptyBan = false,
  c9WinPct,
  isLiveMatch,
  latestLiveGameNumber,
  isBlankOpeningBoard = false,
  gameNumber,
  currentGamePickCount,
  canPreviewBranchBBans,
  isPreviewingBranchBBans,
  allBansComplete = false,
  onAdvanceLiveGame,
  onSelectGame,
  onReopenPhase2,
  onPreviewBranchBBans,
  onExitBranchBBans,
  onHoverRank,
  onSelectRank,
  onLockCandidate,
  onApplyBan,
}: ChokepointCallCardProps) {
  const activeRank = hoveredRank ?? selectedRank;
  const active = candidates.find((c) => c.rank === activeRank) ?? candidates[0];
  const primaryFracture = duoFractures[0];

  const turnOrderLabel = firstPickSide === "red" ? "Red-First Order" : "Blue-First Order";
  const nextActorTeam = nextTurn
    ? nextTurn.side === "B"
      ? blueTeamName
      : redTeamName
    : null;
  const isOurNextTurn = nextTurn ? nextTurn.side === c9Side : false;
  const turnActorBadge = nextTurn
    ? `Step ${nextTurn.step}/20 · ${isOurNextTurn ? "Our" : nextActorTeam} ${nextTurn.label} ${
        nextTurn.kind === "ban" ? "Ban" : "Pick"
      }${!isOurNextTurn && nextTurn.kind === "pick" ? " — Prep Reply" : ""}`
    : "20/20 Draft Complete";

  if (banRecommendations.length > 0 && (nextTurn?.kind === "ban" || isFocusedOnEmptyBan)) {
    const actingSide = banRecommendations[0].actingSide;
    const actingTeamName = actingSide === "B" ? blueTeamName : redTeamName;
    const targetSideName = actingSide === "B" ? redTeamName : blueTeamName;
    return (
      <section
        aria-label="CHOKEPOINT Ban Recommendations"
        className="flex flex-col justify-between rounded-lg border border-[#262C36] bg-[#171B22] p-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#262C36] pb-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded border border-[#E84057]/40 bg-[#E84057]/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#F87171]">
              BAN TURN · {actingTeamName} ({actingSide === "B" ? "Blue" : "Red"} Ban #{banRecommendations[0].banSlotIndex + 1})
            </span>
            <span className="rounded border border-[#262C36] bg-[#0F1217] px-1.5 py-0.5 text-[10px] font-medium text-[#9AA4B2]">
              {turnOrderLabel} · {turnActorBadge}
            </span>
          </div>
          <span className="text-[11px] text-[#9AA4B2]">
            Targeting {targetSideName} comfort pools
          </span>
        </div>

        <div className="mt-2 space-y-1.5">
          {banRecommendations.map((rec, i) => (
            <div
              key={`${rec.champ}-${rec.role}`}
              className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#262C36] bg-[#0F1217] px-2.5 py-1.5 hover:border-[#E84057]/50 transition-colors"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <ChampionAvatar name={rec.champ} role={rec.role} size="sm" banned />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[#ECEFF4]">
                    #{i + 1} {rec.champ}{" "}
                    <span className="font-medium text-[#9AA4B2]">({rec.role})</span>
                  </div>
                  <div className="text-[11px] text-[#9AA4B2]">{rec.label}</div>
                </div>
              </div>
              {onApplyBan ? (
                <button
                  type="button"
                  aria-label={`Lock ban ${rec.champ}`}
                  onClick={() => onApplyBan(rec.actingSide, rec.banSlotIndex, rec.champ)}
                  className="min-h-[32px] rounded bg-[#E84057] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#DC2626] transition-colors"
                >
                  Lock Ban
                </button>
              ) : null}
            </div>
          ))}
        </div>

        {candidates.length > 0 ? (
          <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-[#262C36] pt-1.5 text-[11px] text-[#9AA4B2]">
            <span className="font-semibold text-[#C8AA6E]">Pick Prep:</span>
            {candidates.slice(0, 3).map((c) => (
              <span key={c.champ} className="rounded border border-[#262C36] bg-[#0F1217] px-1.5 py-0.5 text-[#ECEFF4]">
                #{c.rank} {c.champ} ({c.role})
              </span>
            ))}
          </div>
        ) : null}
      </section>
    );
  }

  if (isBlankOpeningBoard && candidates.length > 0) {
    return (
      <section
        aria-label="CHOKEPOINT Opening Draft Ready"
        className="flex flex-col justify-between rounded-lg border border-[#262C36] bg-[#171B22] p-3"
      >
        <div className="border-b border-[#262C36] pb-2">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <span className="inline-block rounded border border-[#388BFD]/35 bg-[#388BFD]/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#388BFD]">
              OPENING DRAFT READY · PRO META BLIND BASELINE
            </span>
            <span className="rounded border border-[#262C36] bg-[#0F1217] px-1.5 py-0.5 text-[10px] font-medium text-[#9AA4B2]">
              {turnOrderLabel} · {turnActorBadge}
            </span>
          </div>
          <p className="mt-1.5 text-xs text-[#ECEFF4]">
            Click any Ban or Pick slot (yours or the opponent&apos;s) to start drafting live—or open with a top pro blind pick below.
          </p>
        </div>

        <div className="mt-2.5 space-y-1.5">
          {candidates.slice(0, 3).map((cand) => (
            <div
              key={cand.champ}
              onMouseEnter={() => onHoverRank(cand.rank)}
              onMouseLeave={() => onHoverRank(null)}
              className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#262C36] bg-[#0F1217] px-2.5 py-2 hover:border-[#388BFD]/60 transition-colors"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <ChampionAvatar name={cand.champ} role={cand.role} size="sm" />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-bold text-[#ECEFF4]">
                      #{cand.rank} {cand.champ}
                    </span>
                    <span className="text-[11px] text-[#9AA4B2]">
                      {cand.role}
                      {cand.isFlex ? " · FLEX" : ""} · {cand.subtitle}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#9AA4B2]">
                    {cand.winProbPct.toFixed(2)}% projected ·{" "}
                    {cand.sampleN > 0
                      ? `Global GRID ${cand.hits}W-${Math.max(0, cand.sampleN - cand.hits)}L (n=${cand.sampleN})`
                      : "n=0 · No GRID pro games (neutral prior)"}
                    {cand.scrimAdjusted && cand.scrimDeltaPct !== null
                      ? ` · ${cand.scrimMode === "NERF" ? "Patch-Nerf" : "Scrim-Hot"} ${cand.scrimDeltaPct > 0 ? "+" : ""}${cand.scrimDeltaPct.toFixed(2)} pp`
                      : ""}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onLockCandidate(cand)}
                className="min-h-[32px] rounded bg-[#388BFD] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#2F7AE5] transition-colors"
              >
                Apply
              </button>
            </div>
          ))}
        </div>
      </section>
    );
  }

  if (!active) {
    return (
      <section
        aria-label="CHOKEPOINT Draft Call"
        className="rounded-lg border border-[#262C36] bg-[#171B22] p-3 text-xs text-[#9AA4B2]"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#262C36] pb-2">
          <div>
            <span className="rounded bg-[#10B981]/20 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#34D399]">
              {draftComplete ? "DRAFT COMPLETE · BOTH TEAMS 10/10 PICKS" : "OUR PICKS LOCKED · COUNTER PICK REMAINS"}
            </span>
            <h3 className="mt-1 text-base font-bold text-[#ECEFF4]">
              {draftComplete
                ? `All Pick Slots Locked · Projected Win Rate ${c9WinPct.toFixed(1)}%`
                : nextTurn?.kind === "pick"
                  ? `Final ${nextTurn.side === "B" ? "Blue" : "Red"} ${nextTurn.label} Counter Threat`
                  : `Waiting for ${nextTurn?.side === "B" ? "Blue" : "Red"} ${nextTurn?.kind ?? "draft"}`}
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onReopenPhase2}
              disabled={!draftComplete}
              className="rounded border border-[#262C36] bg-[#0F1217] px-2.5 py-1.5 text-xs font-medium text-[#ECEFF4] hover:border-[#388BFD]"
            >
              Reopen Phase-2 Picks (4–5)
            </button>
            {draftComplete && isLiveMatch && latestLiveGameNumber && gameNumber < latestLiveGameNumber && onSelectGame ? (
              <button
                type="button"
                onClick={() => onSelectGame(latestLiveGameNumber)}
                className="rounded bg-[#388BFD] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#2F7AE5]"
              >
                View Latest Game (G{latestLiveGameNumber}) →
              </button>
            ) : draftComplete && isLiveMatch && gameNumber < 5 && currentGamePickCount > 0 ? (
              <button
                type="button"
                onClick={onAdvanceLiveGame}
                className="rounded bg-[#10B981] px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-[#34D399]"
              >
                Next Game (Burn {currentGamePickCount} Picks) →
              </button>
            ) : null}
          </div>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className="rounded border border-[#262C36] bg-[#0F1217] px-2 py-0.5 text-[11px] font-medium text-[#ECEFF4]">
            Comp Profile (Locked {lockedCompProfile.totalPicked}/5): {lockedCompProfile.adCount} AD ·{" "}
            {lockedCompProfile.apCount} AP
            {lockedCompProfile.mixedCount > 0 ? ` · ${lockedCompProfile.mixedCount} Mix` : ""} ·{" "}
            {lockedCompProfile.frontlineCount} Frontline
          </span>
          {lockedCompProfile.warning ? (
            <span className="rounded border border-[#F59E0B]/45 bg-[#F59E0B]/15 px-2 py-0.5 text-[11px] font-semibold text-[#F59E0B]">
              {lockedCompProfile.warning}
            </span>
          ) : null}
          {primaryFracture ? (
            <span className="text-[11px] font-medium text-[#388BFD]">{primaryFracture.note}</span>
          ) : null}
        </div>
      </section>
    );
  }

  const phase2BansComplete =
    allBansComplete || active.branchHold.startsWith("Phase-2 bans are complete");

  const riskBadgeClass =
    active.holdRisk?.kind === "P2_BAN_RISK"
      ? active.holdRisk.tier === "LOW"
        ? "border-[#10B981]/40 bg-[#10B981]/15 text-[#34D399]"
        : active.holdRisk.tier === "MODERATE"
        ? "border-[#C8AA6E]/45 bg-[#C8AA6E]/15 text-[#C8AA6E]"
        : "border-[#F59E0B]/45 bg-[#F59E0B]/15 text-[#F59E0B]"
      : "border-[#F59E0B]/45 bg-[#F59E0B]/15 text-[#F59E0B]";

  return (
    <section
      aria-label="CHOKEPOINT Draft Call"
      className="flex flex-col justify-between rounded-lg border border-[#262C36] bg-[#171B22] p-3"
    >
      <div>
        {/* Primary Call Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#262C36] pb-2">
          <div className="flex items-center gap-2.5">
            <ChampionAvatar name={active.champ} role={active.role} size="lg" />
            <div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="rounded bg-[#C8AA6E]/20 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#C8AA6E]">
                  #{active.rank} CHOKEPOINT CALL
                </span>
                <span
                  className="rounded border border-[#262C36] bg-[#0F1217] px-1.5 py-0.5 text-[10px] font-medium text-[#9AA4B2]"
                  title="Official 20-step pick/ban turn order for this game"
                >
                  {turnOrderLabel} · {turnActorBadge}
                </span>
                <span className="text-xs font-medium text-[#9AA4B2]">
                  {active.role}
                  {active.isFlex ? " · FLEX" : ""} · {active.subtitle}
                </span>
                {active.scrimAdjusted ? (
                  <span className="rounded bg-[#388BFD]/20 px-1.5 py-0.5 text-[10px] font-semibold text-[#388BFD]">
                    {active.scrimMode === "NERF" ? "PATCH-NERF" : "SCRIM-HOT"}
                  </span>
                ) : null}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-2">
                <h3 className="text-lg font-bold text-[#ECEFF4]">Lock {active.champ}</h3>
                <span className="text-sm font-semibold text-[#388BFD]">
                  {active.winProbPct.toFixed(2)}%
                </span>
                <span
                  className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                    active.winDeltaPct >= 0
                      ? "bg-[#10B981]/15 text-[#34D399]"
                      : "bg-[#E84057]/15 text-[#F87171]"
                  }`}
                >
                  {active.winDeltaPct >= 0 ? "+" : ""}
                  {active.winDeltaPct.toFixed(2)}% impact
                </span>
                {active.scrimAdjusted && active.scrimDeltaPct !== null ? (
                  <span className="rounded border border-[#C8AA6E]/40 px-1.5 py-0.5 text-[10px] font-semibold text-[#C8AA6E]">
                    {active.scrimMode === "NERF" ? "Patch-Nerf" : "Scrim-Hot"} {active.scrimDeltaPct > 0 ? "+" : ""}
                    {active.scrimDeltaPct.toFixed(2)} pp actual
                  </span>
                ) : null}
                <span
                  className="text-[11px] text-[#9AA4B2]"
                  title="Floor = worst-case opponent counter scenario; Ceiling = expected outcome weighted by opponent habits"
                >
                  Floor–Ceiling: {active.safeFloorPct.toFixed(1)}%–
                  {active.punishCeilingPct.toFixed(1)}%
                </span>
                {active.holdRisk ? (
                  <span
                    className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${riskBadgeClass}`}
                    title={
                      active.holdRisk.kind === "P2_BAN_RISK"
                        ? "Phase-2 Ban Risk: share of pro games where this champion remained open after 3 picks and was banned in Bans 4–5"
                        : "Enemy Steal Risk: estimated likelihood the opponent takes this champion before our next pick"
                    }
                  >
                    {active.holdRisk.label}
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span
              className="text-[11px] text-[#9AA4B2]"
              title="Champion's overall historical record across all teams and roles in the 745-series GRID corpus"
            >
              {active.sampleN > 0
                ? `Global GRID: ${active.hits}W-${Math.max(0, active.sampleN - active.hits)}L (n=${active.sampleN})`
                : "n=0 · No GRID pro games (neutral prior)"}
              {active.sampleN > 0 && active.isSmallSampleFallback ? " · Low sample" : ""}
            </span>
            <button
              type="button"
              onClick={() => onLockCandidate(active)}
              className="min-h-[32px] rounded bg-[#388BFD] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#2F7AE5] transition-colors"
            >
              Apply to Draft
            </button>
          </div>
        </div>

        {/* 2-Branch Stage Pinch Script */}
        <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div
            className="rounded border border-[#262C36] bg-[#0F1217] p-2"
            title="Plan A: immediate response if the opponent reveals their priority pick early"
          >
            <div className="text-[10px] font-semibold uppercase tracking-wider text-[#388BFD]">
              {phase2BansComplete
                ? "Branch A · If Enemy Picks Open Role"
                : "Branch A · If Enemy Blinds Early"}
            </div>
            <p className="mt-0.5 text-xs leading-snug text-[#ECEFF4]">{active.branchBlind}</p>
          </div>
          <div
            className="rounded border border-[#262C36] bg-[#0F1217] p-2"
            title="Plan B: Phase-2 ban or counter-pick plan if the opponent holds this role"
          >
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#C8AA6E]">
                {active.branchHold.startsWith("Phase-2 bans are complete")
                  ? "Phase-2 Counter / Pick-Order"
                  : "Branch B · If Held to Phase 2"}
              </div>
              {isPreviewingBranchBBans ? (
                <button
                  type="button"
                  onClick={onExitBranchBBans}
                  className="rounded border border-[#C8AA6E]/50 bg-[#C8AA6E]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[#C8AA6E]"
                >
                  Previewing Branch B · Exit Preview
                </button>
              ) : canPreviewBranchBBans ? (
                <button
                  type="button"
                  onClick={() => onPreviewBranchBBans(active.branchBanTargets)}
                  className="rounded border border-[#C8AA6E]/40 bg-[#C8AA6E]/10 px-1.5 py-0.5 text-[10px] font-semibold text-[#C8AA6E] hover:bg-[#C8AA6E]/20"
                >
                  Preview Bans
                </button>
              ) : null}
            </div>
            <p className="mt-0.5 text-xs leading-snug text-[#ECEFF4]">{active.branchHold}</p>
          </div>
        </div>

        {/* Data-Backed How-To-Win Insight + Positive Duo Synergy + Counter Removal */}
        <div className="mt-2 rounded border border-[#262C36] bg-[#0F1217] p-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-[#ECEFF4]">How to Win · Scouting Edge</span>
            {active.duoNote ? (
              <span className="text-[11px] font-medium text-[#388BFD]">{active.duoNote}</span>
            ) : primaryFracture ? (
              <span className="text-[11px] font-medium text-[#F59E0B]">{primaryFracture.note}</span>
            ) : null}
          </div>
          <p className="mt-0.5 text-[#9AA4B2] leading-snug">{active.howToWin}</p>

          {/* Comp Profile Strip (Explicit Projected Scope) + Counter-Removal Chips */}
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 border-t border-[#262C36]/70 pt-1.5 text-[10px]">
            <span
              className="rounded border border-[#262C36] bg-[#171B22] px-1.5 py-0.5 font-medium text-[#ECEFF4]"
              title="Projected team composition after locking this recommendation (Riot Data Dragon 16.24.1 tags)"
            >
              Comp Profile (After #{active.rank} Call · {active.compProfile.totalPicked}/5):{" "}
              {active.compProfile.adCount} AD · {active.compProfile.apCount} AP
              {active.compProfile.mixedCount > 0 ? ` · ${active.compProfile.mixedCount} Mix` : ""} ·{" "}
              {active.compProfile.frontlineCount} Frontline
            </span>
            {active.compProfile.warning ? (
              <span className="rounded border border-[#F59E0B]/45 bg-[#F59E0B]/15 px-1.5 py-0.5 font-semibold text-[#F59E0B]">
                {active.compProfile.warning}
              </span>
            ) : null}
            {active.removedCounters.map((rc) => (
              <span
                key={rc.counter}
                className="rounded border border-[#10B981]/40 bg-[#10B981]/15 px-1.5 py-0.5 font-semibold text-[#34D399]"
              >
                Counter removed: {rc.counter} (n={rc.games}) {rc.reason}
              </span>
            ))}
          </div>
          <p
            className="mt-1 text-[11px] leading-snug text-[#C8AA6E]"
            title="Hard Fearless series projection: each game permanently burns 10 more champions from Games 1–5"
          >
            {active.fearlessRipple}
          </p>
        </div>
      </div>

      {/* Compact #1 / #2 / #3 Pivot Options */}
      <div className="mt-2 flex flex-wrap items-center gap-2 pt-2 border-t border-[#262C36]">
        <span
          className="text-[11px] font-medium text-[#9AA4B2]"
          title="Top 3 ranked pick recommendations for this draft state; click to inspect or hover to preview win-rate impact"
        >
          Pivot Options:
        </span>
        {candidates.map((cand) => {
          const isCurrent = cand.rank === activeRank;
          return (
            <button
              key={cand.champ}
              type="button"
              onMouseEnter={() => onHoverRank(cand.rank)}
              onMouseLeave={() => onHoverRank(null)}
              onClick={() => onSelectRank(cand.rank)}
              className={`inline-flex items-center gap-1.5 rounded border px-2 py-1 text-xs font-medium transition-colors ${
                isCurrent
                  ? "border-[#388BFD] bg-[#388BFD]/15 text-[#ECEFF4]"
                  : "border-[#262C36] bg-[#0F1217] text-[#9AA4B2] hover:border-[#4B5563] hover:text-[#ECEFF4]"
              }`}
            >
              <ChampionAvatar name={cand.champ} size="xs" />
              <span>
                #{cand.rank} {cand.champ} ({cand.role})
              </span>
              <span
                className={`text-[10px] font-semibold ${
                  cand.winDeltaPct >= 0 ? "text-[#34D399]" : "text-[#F87171]"
                }`}
              >
                {cand.winDeltaPct >= 0 ? "+" : ""}
                {cand.winDeltaPct.toFixed(1)}%
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
