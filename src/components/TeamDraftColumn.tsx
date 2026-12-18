import type { TeamRole, TeamSide } from "@/engine/grid-invariants";
import { detectOffRolePick, getChampionRoleDistribution } from "@/engine/solver";
import type { ChampionAggregate, DraftSlotAssignment, PinchAlert, TeamPlayerProfile } from "@/engine/types";
import { ChampionAvatar } from "./ChampionAvatar";
import { RoleSigil } from "./RoleSigil";

interface TeamDraftColumnProps {
  side: TeamSide;
  teamName: string;
  isC9: boolean;
  bans: (string | null)[];
  picks: DraftSlotAssignment[];
  activeTarget: { side: TeamSide; kind: "pick" | "ban"; slotIndex: number };
  pinchAlerts: readonly PinchAlert[];
  champMap: Map<string, ChampionAggregate>;
  teamPlayers: readonly TeamPlayerProfile[];
  onSelectSlot: (side: TeamSide, kind: "pick" | "ban", slotIndex: number) => void;
  onClearSlot: (side: TeamSide, kind: "pick" | "ban", slotIndex: number) => void;
  onMoveOffRole: (side: TeamSide, fromSlotIndex: number) => void;
  onAssignOrSwapRole?: (side: TeamSide, fromSlotIndex: number, targetRole: TeamRole) => void;
  onHoldFlex?: (side: TeamSide, slotIndex: number) => void;
  onOpenPoolsDrawer?: () => void;
}

export function TeamDraftColumn({
  side,
  teamName,
  isC9,
  bans,
  picks,
  activeTarget,
  pinchAlerts,
  champMap,
  teamPlayers,
  onSelectSlot,
  onClearSlot,
  onMoveOffRole,
  onAssignOrSwapRole,
  onHoldFlex,
  onOpenPoolsDrawer,
}: TeamDraftColumnProps) {
  const isBlue = side === "B";
  const accentText = isBlue ? "text-[#388BFD]" : "text-[#E84057]";
  const hoverPickBorder = isBlue ? "hover:border-[#388BFD]/50" : "hover:border-[#E84057]/50";
  const prefix = isBlue ? "B" : "R";

  return (
    <section
      aria-label={`${teamName} Draft`}
      className="flex flex-col justify-between rounded-lg border border-[#262C36] bg-[#171B22] p-2.5"
    >
      <div>
        {/* Team Header */}
        <div className="mb-2 flex items-center justify-between border-b border-[#262C36] pb-1.5">
          <div>
            <span className={`text-[11px] font-semibold uppercase tracking-wider ${accentText}`}>
              {isBlue ? "BLUE SIDE" : "RED SIDE"} {isC9 ? "· OUR DRAFT" : "· OPPONENT"}
            </span>
            <h2 className="text-sm font-semibold text-[#ECEFF4]">{teamName}</h2>
          </div>
          {onOpenPoolsDrawer ? (
            <button
              type="button"
              onClick={onOpenPoolsDrawer}
              className="rounded border border-[#262C36] bg-[#0F1217] px-2 py-1 text-[11px] font-medium text-[#9AA4B2] hover:border-[#388BFD]/60 hover:text-[#ECEFF4]"
            >
              {isC9 ? "Pools & Scrims ▸" : "Enemy Scouting ▸"}
            </button>
          ) : null}
        </div>

        {/* Bans Row with Champion Portraits */}
        <div className="mb-2">
          <div className="mb-1 text-[10px] font-medium uppercase tracking-wider text-[#9AA4B2]">
            Bans (Reset Each Game)
          </div>
          <div className="grid grid-cols-5 gap-1">
            {bans.map((ban, idx) => {
              const isActive =
                activeTarget.side === side &&
                activeTarget.kind === "ban" &&
                activeTarget.slotIndex === idx;
              return (
                <div
                  key={`${prefix}B${idx}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => onSelectSlot(side, "ban", idx)}
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget) return;
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSelectSlot(side, "ban", idx);
                    }
                  }}
                  title={ban ? `${ban} (click to edit)` : `Ban ${idx + 1}`}
                  className={`relative flex cursor-pointer flex-col items-center gap-0.5 rounded border p-1 text-center transition-colors ${
                    isActive
                      ? "border-[#C8AA6E] bg-[#C8AA6E]/15 text-[#C8AA6E]"
                      : ban
                      ? "border-[#262C36] bg-[#0F1217] text-[#9AA4B2] hover:border-[#E84057]/50"
                      : "border-dashed border-[#262C36] bg-[#0F1217]/50 text-[#9AA4B2] hover:border-[#4B5563]"
                  }`}
                >
                  {ban ? (
                    <>
                      <button
                        type="button"
                        aria-label={`Clear ban ${ban}`}
                        title={`Clear ban ${ban}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onClearSlot(side, "ban", idx);
                        }}
                        className="absolute -right-1 -top-1 z-10 flex h-5 w-5 items-center justify-center rounded-full border border-[#262C36] bg-[#171B22] text-[10px] leading-none text-[#ECEFF4] hover:border-[#E84057] hover:bg-[#E84057]/25"
                      >
                        ✕
                      </button>
                      <ChampionAvatar name={ban} size="sm" banned />
                      <span className="w-full truncate text-[10px] font-medium leading-none line-through decoration-[#E84057]/70">
                        {ban}
                      </span>
                    </>
                  ) : (
                    <span className="py-1.5 text-[10px] font-semibold">
                      {prefix}B{idx + 1}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Pick Slots */}
        <div className="space-y-1.5">
          {picks.map((slot, idx) => {
            const isActive =
              activeTarget.side === side &&
              activeTarget.kind === "pick" &&
              activeTarget.slotIndex === idx;
            const champInfo = slot.champ ? champMap.get(slot.champ) : undefined;
            const playerProfile = slot.playerName
              ? teamPlayers.find((player) => player.name === slot.playerName)
              : undefined;
            const playerRecord = champInfo
              ? playerProfile?.pool.find((item) => item.champ === champInfo.name)
              : undefined;
            const pinch = !isC9
              ? pinchAlerts.find((p) => p.role === slot.role || p.slotIndex === idx)
              : undefined;
            const offRole = detectOffRolePick(slot, picks, champInfo);
            const flexDist =
              slot.champ && champInfo && (slot.role === null || champInfo.flexRoles.length > 1)
                ? getChampionRoleDistribution(champInfo)
                : [];
            const isUnassignedFlex = Boolean(slot.champ) && slot.role === null;

            return (
              <div
                key={`${prefix}${idx + 1}`}
                onClick={() => onSelectSlot(side, "pick", idx)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget) return;
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelectSlot(side, "pick", idx);
                  }
                }}
                className={`group flex cursor-pointer items-center justify-between rounded-md border px-2.5 py-1.5 transition-colors ${
                  isActive
                    ? "border-[#C8AA6E] bg-[#C8AA6E]/10"
                    : isUnassignedFlex
                    ? "border-[#388BFD]/60 bg-[#388BFD]/5"
                    : offRole
                    ? "border-[#F59E0B]/55 bg-[#F59E0B]/5"
                    : pinch
                    ? "border-[#C8AA6E]/70 bg-[#C8AA6E]/5"
                    : slot.champ
                    ? `border-[#262C36] bg-[#0F1217] ${hoverPickBorder}`
                    : "border-dashed border-[#262C36] bg-[#0F1217]/50 hover:border-[#4B5563]"
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {slot.champ ? (
                    <div className="relative shrink-0">
                      <ChampionAvatar name={slot.champ} role={slot.role} size="md" />
                      {slot.role ? (
                        <span
                          className={`absolute -bottom-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full border border-[#262C36] bg-[#0F1217] ${accentText}`}
                        >
                          <RoleSigil role={slot.role} className="h-2.5 w-2.5" />
                        </span>
                      ) : null}
                    </div>
                  ) : (
                    <div
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded border border-[#262C36] bg-[#171B22] ${accentText}`}
                    >
                      <RoleSigil role={slot.role} className="w-4 h-4" />
                    </div>
                  )}

                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-semibold text-[#9AA4B2]">
                        {prefix}
                        {idx + 1} · {slot.role ?? "FLEX (Unassigned)"}
                      </span>
                      {slot.flex ? (
                        <span className="rounded bg-[#388BFD]/15 px-1 py-0.5 text-[10px] font-semibold text-[#388BFD]">
                          FLEX
                        </span>
                      ) : null}
                      {slot.playerName ? (
                        <span className="truncate text-[10px] text-[#9AA4B2]">
                          · {slot.playerName}
                        </span>
                      ) : null}
                    </div>
                    <div className="truncate text-sm font-semibold text-[#ECEFF4]">
                      {slot.champ || (isActive ? "Active Pick Slot" : "Open Slot")}
                    </div>
                    <div className="text-[11px] leading-tight text-[#9AA4B2]">
                      {isUnassignedFlex && flexDist.length > 0
                        ? `GRID Flex Split: ${flexDist.map((d) => `${d.sharePct}% ${d.role}`).join(" · ")}`
                        : champInfo
                        ? champInfo.games > 0
                          ? `${champInfo.subtitle} · Global GRID ${champInfo.wins}W-${Math.max(0, champInfo.games - champInfo.wins)}L (n=${champInfo.games}) · ${champInfo.avgGD14 >= 0 ? "+" : ""}${champInfo.avgGD14}g GD@14${playerRecord ? ` · ${slot.playerName} ${playerRecord.wins}W-${Math.max(0, playerRecord.games - playerRecord.wins)}L` : ""}`
                          : `${champInfo.subtitle} · n=0 · No GRID pro games (neutral prior)`
                        : pinch
                        ? `Enemy ${slot.role} exposed`
                        : "Click to target or assign"}
                    </div>
                    {isUnassignedFlex && flexDist.length > 0 && onAssignOrSwapRole ? (
                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        {flexDist.map((d) => {
                          const occupied = picks.some(
                            (p, pIdx) => pIdx !== idx && p.role === d.role && Boolean(p.champ)
                          );
                          return (
                            <button
                              key={d.role}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onAssignOrSwapRole(side, idx, d.role);
                              }}
                              className="min-h-[28px] rounded border border-[#388BFD]/45 bg-[#388BFD]/15 px-2 py-0.5 text-[10px] font-semibold text-[#ECEFF4] hover:bg-[#388BFD]/30"
                            >
                              {occupied ? `Swap ↔ ${d.role}` : `Move → ${d.role}`}
                            </button>
                          );
                        })}
                      </div>
                    ) : offRole ? (
                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        <span className="inline-flex flex-wrap items-center gap-1.5 rounded border border-[#F59E0B]/45 bg-[#F59E0B]/15 px-1.5 py-0.5 text-[10px] font-medium text-[#F59E0B]">
                          <span>{offRole.label}</span>
                          {offRole.moveTargetSlotIndex !== null ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onMoveOffRole(side, idx);
                              }}
                              className="min-h-[28px] rounded bg-[#F59E0B]/25 px-2 py-0.5 text-[10px] font-bold text-[#FEF3C7] hover:bg-[#F59E0B]/40"
                            >
                              Move → {offRole.primaryRole}
                            </button>
                          ) : offRole.swapTargetSlotIndex !== null &&
                            offRole.swapTargetSlotIndex !== undefined &&
                            onAssignOrSwapRole ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onAssignOrSwapRole(side, idx, offRole.primaryRole);
                              }}
                              className="min-h-[28px] rounded bg-[#F59E0B]/25 px-2 py-0.5 text-[10px] font-bold text-[#FEF3C7] hover:bg-[#F59E0B]/40"
                            >
                              Swap ↔ {offRole.primaryRole}
                            </button>
                          ) : null}
                        </span>
                      </div>
                    ) : slot.champ &&
                      champInfo &&
                      champInfo.flexRoles.length > 1 &&
                      onAssignOrSwapRole ? (
                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        {idx < 3 && onHoldFlex ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onHoldFlex(side, idx);
                            }}
                            title="Hold this Phase-1 flex pick unassigned so the solver evaluates multi-role ambiguity"
                            className="min-h-[26px] rounded border border-[#388BFD]/40 bg-[#388BFD]/10 px-1.5 py-0.5 text-[10px] font-semibold text-[#388BFD] hover:bg-[#388BFD]/20"
                          >
                            Hold FLEX
                          </button>
                        ) : null}
                        {champInfo.flexRoles
                          .filter((r) => r !== slot.role)
                          .map((r) => {
                            const occupied = picks.some(
                              (p, pIdx) => pIdx !== idx && p.role === r && Boolean(p.champ)
                            );
                            return (
                              <button
                                key={r}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onAssignOrSwapRole(side, idx, r);
                                }}
                                className="min-h-[26px] rounded border border-[#262C36] bg-[#171B22] px-1.5 py-0.5 text-[10px] font-medium text-[#9AA4B2] hover:border-[#388BFD]/50 hover:text-[#ECEFF4]"
                              >
                                {occupied ? `Swap ↔ ${r}` : `Move → ${r}`}
                              </button>
                            );
                          })}
                      </div>
                    ) : null}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {pinch && !slot.champ ? (
                    <span
                      title="Open comfort picks left for this player in the 10-champion tracked GRID pool"
                      className="rounded border border-[#E84057]/50 bg-[#E84057]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[#F59E0B]"
                    >
                      {pinch.label}
                    </span>
                  ) : null}
                  {slot.champ ? (
                    <button
                      type="button"
                      aria-label={`Clear ${slot.champ}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onClearSlot(side, "pick", idx);
                      }}
                      className="flex min-h-[32px] min-w-[32px] items-center justify-center rounded px-1.5 py-0.5 text-xs text-[#9AA4B2] opacity-85 hover:bg-[#1F2530] hover:text-[#ECEFF4] hover:opacity-100"
                    >
                      ✕
                    </button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
