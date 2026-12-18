import { useEffect, useState } from "react";
import { simulateNextGamePoolSqueeze } from "@/engine/solver";
import type { DraftBoardState, GridAggregates, ShowcaseSeries, TeamAggregate } from "@/engine/types";
import { ChampionAvatar } from "./ChampionAvatar";

interface BurnedLedgerDrawerProps {
  open: boolean;
  onClose: () => void;
  series: ShowcaseSeries;
  gameNumber: number;
  fearlessShift: GridAggregates["fearlessShift"];
  board: DraftBoardState;
  opponentTeam: TeamAggregate | undefined;
  champions: GridAggregates["champions"];
}

export function BurnedLedgerDrawer({
  open,
  onClose,
  series,
  gameNumber,
  fearlessShift,
  board,
  opponentTeam,
  champions,
}: BurnedLedgerDrawerProps) {
  const [poolPreviewOpen, setPoolPreviewOpen] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const priorGames = series.games.filter((g) => g.seq < gameNumber);
  const currentGame = series.games[gameNumber - 1];
  const nextGamePool = simulateNextGamePoolSqueeze(board, opponentTeam, champions);
  const burnedRangeLabel =
    gameNumber <= 2 ? "Game 1" : `Games 1–${gameNumber - 1}`;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/60 print:hidden"
      role="dialog"
      aria-modal="true"
      aria-label="G1-G5 Hard Fearless Burned Ledger"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex h-full w-full max-w-xl flex-col border-l border-[#262C36] bg-[#12161D] p-5 overflow-y-auto">
        <div className="flex items-center justify-between border-b border-[#262C36] pb-3">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#C8AA6E]">
              Hard Fearless Lockout Ledger
            </div>
            <h2 className="text-lg font-bold text-[#ECEFF4]">
              {series.teamsLabel} · Game {gameNumber}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-[#262C36] bg-[#171B22] px-2.5 py-1 text-xs font-medium text-[#9AA4B2] hover:text-[#ECEFF4]"
          >
            Close ✕
          </button>
        </div>

        <p className="mt-3 text-xs text-[#9AA4B2]">
          Every champion picked in {burnedRangeLabel} is permanently burned for the remainder of the series. Bans reset each game.
        </p>

        {/* Prior Burned Picks by Game */}
        <div className="mt-4 space-y-3">
          {priorGames.length === 0 ? (
            <div className="rounded border border-[#262C36] bg-[#171B22] p-3 text-xs text-[#9AA4B2]">
              Game 1 opening draft — zero champions burned yet.
            </div>
          ) : (
            priorGames.map((g) => {
              const blue = g.teams.find((t) => t.side === "B");
              const red = g.teams.find((t) => t.side === "R");
              return (
                <div key={g.seq} className="rounded border border-[#262C36] bg-[#171B22] p-3">
                  <div className="flex items-center justify-between text-xs font-semibold mb-2">
                    <span className="text-[#ECEFF4]">
                      Game {g.seq} · Patch {g.patch}
                    </span>
                    <span className="text-[#9AA4B2]">
                      {blue?.won || red?.won
                        ? `${blue?.name} ${blue?.won ? "W" : "L"} vs ${red?.name} ${red?.won ? "W" : "L"}`
                        : `${blue?.name} vs ${red?.name}`}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <div className="text-[10px] font-semibold text-[#388BFD] mb-1">
                        {blue?.name} (Burned)
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {blue?.players
                          .filter((p) => Boolean(p.char))
                          .map((p, idx) => (
                            <span
                              key={`${p.char}-${idx}`}
                              className="inline-flex items-center gap-1 rounded bg-[#0F1217] border border-[#262C36] px-1.5 py-0.5 text-[11px] text-[#9AA4B2] line-through decoration-[#388BFD]/70"
                            >
                              <ChampionAvatar name={p.char} size="xs" burned />
                              {p.char}
                            </span>
                          ))}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-semibold text-[#E84057] mb-1">
                        {red?.name} (Burned)
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {red?.players
                          .filter((p) => Boolean(p.char))
                          .map((p, idx) => (
                            <span
                              key={`${p.char}-${idx}`}
                              className="inline-flex items-center gap-1 rounded bg-[#0F1217] border border-[#262C36] px-1.5 py-0.5 text-[11px] text-[#9AA4B2] line-through decoration-[#E84057]/70"
                            >
                              <ChampionAvatar name={p.char} size="xs" burned />
                              {p.char}
                            </span>
                          ))}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Game 1-2 vs Game 3-5 Strategy Shift */}
        <div className="mt-5 rounded border border-[#262C36] bg-[#171B22] p-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#388BFD] mb-2">
            GRID Pro Strategy Shift: Games 1–2 vs. Games 3–5 (n={fearlessShift.g12.games + fearlessShift.g35.games})
          </div>
          <div className="grid grid-cols-3 gap-2 text-xs border-b border-[#262C36] pb-1.5 text-[#9AA4B2] font-semibold">
            <span>Metric</span>
            <span>G1–G2 ({fearlessShift.g12.games}g)</span>
            <span>G3–G5 ({fearlessShift.g35.games}g)</span>
          </div>
          <div className="divide-y divide-[#262C36] text-xs">
            <div className="grid grid-cols-3 gap-2 py-1.5">
              <span className="text-[#9AA4B2]">Blue Side Win Rate</span>
              <span className="text-[#ECEFF4] font-medium">
                {(fearlessShift.g12.blueWinRate * 100).toFixed(1)}%
              </span>
              <span className="text-[#C8AA6E] font-semibold">
                {(fearlessShift.g35.blueWinRate * 100).toFixed(1)}%
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2 py-1.5">
              <span className="text-[#9AA4B2]">Unique Champions</span>
              <span className="text-[#ECEFF4] font-medium">{fearlessShift.g12.uniqueChamps}</span>
              <span className="text-[#ECEFF4] font-medium">{fearlessShift.g35.uniqueChamps}</span>
            </div>
            <div className="grid grid-cols-3 gap-2 py-1.5">
              <span className="text-[#9AA4B2]">Avg Early Kills @14</span>
              <span className="text-[#ECEFF4] font-medium">{fearlessShift.g12.avgEarlyKills14}</span>
              <span className="text-[#ECEFF4] font-medium">{fearlessShift.g35.avgEarlyKills14}</span>
            </div>
            <div className="grid grid-cols-3 gap-2 py-1.5">
              <span className="text-[#9AA4B2]">Avg Game Duration</span>
              <span className="text-[#ECEFF4] font-medium">
                {Math.floor(fearlessShift.g12.avgDurationSec / 60)}m {fearlessShift.g12.avgDurationSec % 60}s
              </span>
              <span className="text-[#ECEFF4] font-medium">
                {Math.floor(fearlessShift.g35.avgDurationSec / 60)}m {fearlessShift.g35.avgDurationSec % 60}s
              </span>
            </div>
          </div>
          {currentGame ? (
            <div className="mt-2 text-[11px] text-[#9AA4B2]">
              Active Game {currentGame.seq} has {currentGame.priorBurned.length} burned champions excluded from the Hard Fearless solver pool.
            </div>
          ) : null}
        </div>

        <section className="mt-4 rounded border border-[#262C36] bg-[#171B22] p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-semibold uppercase tracking-wider text-[#C8AA6E]">
              {gameNumber >= 5 ? "Final Game 5 — Series Cap Reached" : "Next-Game Pool-Trap Preview"}
            </div>
            <button
              type="button"
              aria-expanded={poolPreviewOpen}
              onClick={() => setPoolPreviewOpen((value) => !value)}
              className="rounded border border-[#C8AA6E]/40 bg-[#C8AA6E]/10 px-2 py-1 text-[11px] font-semibold text-[#C8AA6E] hover:bg-[#C8AA6E]/20"
            >
              {poolPreviewOpen ? "Hide Preview" : "Show Preview"}
            </button>
          </div>
          {poolPreviewOpen ? (
            <div className="mt-2 space-y-2">
              {nextGamePool ? (
                <>
                  <p className="text-[11px] leading-snug text-[#9AA4B2]">
                    Game {nextGamePool.nextGameNumber} projection burns every current pick plus prior-series picks; bans reset. Counts use up to the 10 most-played champions retained per player. A safe blind means at least one recorded first-pick use, not a guarantee.
                  </p>
                  <div className="space-y-1.5">
                    {nextGamePool.roles.map((pool) => (
                      <div
                        key={pool.role}
                        className="flex flex-wrap items-center justify-between gap-1.5 rounded border border-[#262C36] bg-[#0F1217] px-2 py-1.5 text-[11px]"
                      >
                        <span className="font-semibold text-[#ECEFF4]">
                          {pool.role} · {pool.playerName ?? "Roster unknown"}
                        </span>
                        {pool.safeBlindsLeft === null ? (
                          <span className="text-[#9AA4B2]">No matching player pool in GRID</span>
                        ) : (
                          <span className="text-[#9AA4B2]">
                            {pool.comfortPicksLeft} comfort ·{" "}
                            <span className={pool.safeBlindsLeft <= 2 ? "font-semibold text-[#F59E0B]" : "text-[#ECEFF4]"}>
                              {pool.safeBlindsLeft} safe blinds left
                              {pool.safeBlindsLeft <= 2 ? " · TIGHT" : ""}
                            </span>
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <p className="text-[11px] text-[#9AA4B2]">
                  Game 5 is the final game; there is no next-game pool to project.
                </p>
              )}
            </div>
          ) : null}
        </section>
      </div>
    </div>
  );
}
