import type { TeamSide } from "@/engine/grid-invariants";
import type { RiftProjection, SectorKey, TeamAggregate } from "@/engine/types";

const SECTOR_COORDS: Record<SectorKey, { x: number; y: number }> = {
  TOP_LANE: { x: 64, y: 40 },
  TOP_RIVER: { x: 112, y: 78 },
  MID_LANE: { x: 160, y: 120 },
  BOT_RIVER: { x: 208, y: 162 },
  BOT_LANE: { x: 256, y: 200 },
};

const BLUE_BASE = { x: 34, y: 206 };
const RED_BASE = { x: 286, y: 34 };

const BLUE_TURRETS = [
  { x: 28, y: 146 },
  { x: 28, y: 98 },
  { x: 28, y: 58 },
  { x: 66, y: 180 },
  { x: 96, y: 160 },
  { x: 128, y: 138 },
  { x: 94, y: 216 },
  { x: 158, y: 216 },
  { x: 222, y: 216 },
];

const RED_TURRETS = [
  { x: 98, y: 24 },
  { x: 162, y: 24 },
  { x: 226, y: 24 },
  { x: 192, y: 102 },
  { x: 224, y: 80 },
  { x: 254, y: 60 },
  { x: 292, y: 182 },
  { x: 292, y: 142 },
  { x: 292, y: 94 },
];

export function RiftStagePanel({
  rift,
  activeChamp,
  isPreviewing,
  c9Side,
  c9TeamName,
  oppTeamName,
  oppEarlyObjectives,
}: {
  rift: RiftProjection | undefined;
  activeChamp: string | undefined;
  isPreviewing: boolean;
  c9Side: TeamSide;
  c9TeamName: string;
  oppTeamName: string;
  oppEarlyObjectives?: TeamAggregate["earlyObjectives"];
}) {
  const c9Pt = rift ? SECTOR_COORDS[rift.c9OpeningSector] : SECTOR_COORDS.TOP_RIVER;
  const oppPt = rift ? SECTOR_COORDS[rift.enemySeveredSector] : SECTOR_COORDS.BOT_RIVER;

  const c9Base = c9Side === "B" ? BLUE_BASE : RED_BASE;
  const oppBase = c9Side === "B" ? RED_BASE : BLUE_BASE;
  const c9Color = c9Side === "B" ? "#388BFD" : "#E84057";
  const oppColor = c9Side === "B" ? "#E84057" : "#388BFD";

  // Slight curve control point toward mid-river for readable broadcast arc
  const c9CtrlX = Math.round((c9Base.x + c9Pt.x) / 2 + (c9Side === "B" ? -12 : 12));
  const c9CtrlY = Math.round((c9Base.y + c9Pt.y) / 2 + (c9Side === "B" ? -10 : 10));

  const evidenceN = rift?.supportEvidenceN ?? 0;
  const evidenceWins = rift?.supportWins ?? 0;
  const evidenceLosses = Math.max(0, evidenceN - evidenceWins);

  return (
    <section
      aria-label="Summoner's Rift Counterfactual Stage"
      className="rounded-lg border border-[#262C36] bg-[#171B22] p-2.5"
    >
      <div className="mb-1.5 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-[#ECEFF4]">
            Early-Map Consequence
          </span>
          {isPreviewing && activeChamp ? (
            <span className="rounded bg-[#C8AA6E]/20 px-1.5 py-0.5 text-[10px] font-semibold text-[#C8AA6E]">
              PREVIEWING {activeChamp}
            </span>
          ) : null}
        </div>
        <span className="text-[11px] font-medium text-[#9AA4B2]">
          {rift ? `${rift.patchMajor} · ${rift.objectiveClockText}` : "GRID Patch Tempo"}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-12 items-center">
        {/* Broadcast-Grade Dark Summoner's Rift Vector Map */}
        <div className="md:col-span-7">
          <svg
            viewBox="0 0 320 240"
            className="w-full h-40 rounded border border-[#262C36] bg-[#0B0F15]"
            role="img"
            aria-label="Counterfactual Summoner's Rift Map"
          >
            <defs>
              <marker
                id="c9-arrow"
                viewBox="0 0 10 10"
                refX="7"
                refY="5"
                markerWidth="5"
                markerHeight="5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 8 5 L 0 9 z" fill={c9Color} />
              </marker>
            </defs>

            {/* Outer Map Frame */}
            <rect x="8" y="8" width="304" height="224" rx="8" fill="#0D1219" stroke="#1E2530" strokeWidth="1" />

            {/* Matte Carved Jungle Quadrants */}
            <polygon points="44,50 132,50 96,94 44,142" fill="#131922" stroke="#1E2736" strokeWidth="1" />
            <polygon points="74,198 158,150 202,198" fill="#131922" stroke="#1E2736" strokeWidth="1" />
            <polygon points="118,42 246,42 162,90" fill="#131922" stroke="#1E2736" strokeWidth="1" />
            <polygon points="188,146 276,98 276,190 224,190" fill="#131922" stroke="#1E2736" strokeWidth="1" />

            {/* Subtle Buff Camp Rings */}
            <circle cx="78" cy="108" r="5" fill="none" stroke="#283244" strokeWidth="1" />
            <circle cx="152" cy="178" r="5" fill="none" stroke="#283244" strokeWidth="1" />
            <circle cx="168" cy="62" r="5" fill="none" stroke="#283244" strokeWidth="1" />
            <circle cx="242" cy="132" r="5" fill="none" stroke="#283244" strokeWidth="1" />

            {/* River Diagonal Channel */}
            <path
              d="M 72 42 Q 160 120 248 198"
              fill="none"
              stroke="#0F2136"
              strokeWidth="22"
              strokeLinecap="round"
            />
            <path
              d="M 76 46 Q 160 120 244 194"
              fill="none"
              stroke="#173252"
              strokeWidth="10"
              strokeLinecap="round"
              strokeOpacity="0.65"
            />

            {/* Winding Top, Bot, and Diagonal Mid Lanes */}
            <path
              d="M 28 188 L 28 40 Q 28 24 46 24 L 266 24"
              fill="none"
              stroke="#222936"
              strokeWidth="7"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M 54 216 L 274 216 Q 292 216 292 198 L 292 52"
              fill="none"
              stroke="#222936"
              strokeWidth="7"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <line x1="48" y1="192" x2="272" y2="48" stroke="#222936" strokeWidth="6.5" strokeLinecap="round" />

            {/* Baron / Voidgrubs Pit Alcove */}
            <circle cx="104" cy="70" r="10.5" fill="#0B0F15" stroke="#64748B" strokeWidth="1.2" />
            <circle cx="104" cy="70" r="3.5" fill="#A855F7" fillOpacity="0.7" />
            <text x="104" y="54" textAnchor="middle" fill="#9AA4B2" fontSize="8.5" fontWeight="600">
              GRUBS / BARON
            </text>

            {/* Dragon Pit Alcove */}
            <circle cx="216" cy="170" r="10.5" fill="#0B0F15" stroke="#64748B" strokeWidth="1.2" />
            <circle cx="216" cy="170" r="3.5" fill="#F59E0B" fillOpacity="0.75" />
            <text x="216" y="191" textAnchor="middle" fill="#9AA4B2" fontSize="8.5" fontWeight="600">
              DRAGON
            </text>

            {rift?.hasAtakhan ? (
              <g>
                <rect x="234" y="148" width="54" height="13" rx="3" fill="#C8AA6E" fillOpacity="0.16" stroke="#C8AA6E" strokeOpacity="0.55" />
                <text x="261" y="157" textAnchor="middle" fill="#C8AA6E" fontSize="8" fontWeight="700">
                  ATAKHAN 15.x
                </text>
              </g>
            ) : null}

            {/* Subtle Lane Turret Dots */}
            {BLUE_TURRETS.map((t, i) => (
              <circle key={`bt-${i}`} cx={t.x} cy={t.y} r="2" fill="#388BFD" fillOpacity="0.65" />
            ))}
            {RED_TURRETS.map((t, i) => (
              <circle key={`rt-${i}`} cx={t.x} cy={t.y} r="2" fill="#E84057" fillOpacity="0.65" />
            ))}

            {/* Blue (Bottom-Left) & Red (Top-Right) Nexus Bases */}
            <polygon points="10,230 56,230 10,184" fill="#388BFD" fillOpacity="0.22" stroke="#388BFD" strokeOpacity="0.6" />
            <rect x="19" y="209" width="12" height="12" rx="2" transform="rotate(45 25 215)" fill="#388BFD" fillOpacity="0.85" />
            <text x="42" y="226" fill="#388BFD" fontSize="8" fontWeight="700">
              {c9Side === "B" ? "BLUE · OURS" : "BLUE"}
            </text>

            <polygon points="310,10 264,10 310,56" fill="#E84057" fillOpacity="0.22" stroke="#E84057" strokeOpacity="0.6" />
            <rect x="289" y="19" width="12" height="12" rx="2" transform="rotate(45 295 25)" fill="#E84057" fillOpacity="0.85" />
            <text x="278" y="19" textAnchor="end" fill="#E84057" fontSize="8" fontWeight="700">
              {c9Side === "R" ? "RED · OURS" : "RED"}
            </text>

            {/* Opponent Severed Vector (from Opponent's Actual Base) */}
            <line
              x1={oppBase.x}
              y1={oppBase.y}
              x2={oppPt.x}
              y2={oppPt.y}
              stroke={oppColor}
              strokeWidth="2"
              strokeDasharray="4 4"
              strokeOpacity="0.8"
            />
            <circle cx={oppPt.x} cy={oppPt.y} r="7.5" fill="#0B0F15" stroke={oppColor} strokeWidth="2" />
            <text x={oppPt.x} y={oppPt.y + 3} textAnchor="middle" fill={oppColor} fontSize="9" fontWeight="700">
              ✕
            </text>

            {/* Our Opening Vector (from Our Actual Base) */}
            <path
              d={`M ${c9Base.x} ${c9Base.y} Q ${c9CtrlX} ${c9CtrlY} ${c9Pt.x} ${c9Pt.y}`}
              fill="none"
              stroke={c9Color}
              strokeWidth="2.8"
              strokeLinecap="round"
              markerEnd="url(#c9-arrow)"
            />
            <circle cx={c9Pt.x} cy={c9Pt.y} r="7" fill={c9Color} fillOpacity="0.25" stroke={c9Color} strokeWidth="2" />
          </svg>
        </div>

        {/* Concise Spatial Legend & Factual GRID Receipt */}
        <div className="md:col-span-5 space-y-1.5 text-xs">
          <div
            title="Primary early-game map sector where this champion's early kills and pressure cluster in GRID"
            className={`rounded border px-2 py-1.5 ${
              c9Side === "B"
                ? "border-[#388BFD]/35 bg-[#388BFD]/10"
                : "border-[#E84057]/35 bg-[#E84057]/10"
            }`}
          >
            <div
              className={`text-[10px] font-semibold uppercase tracking-wider ${
                c9Side === "B" ? "text-[#388BFD]" : "text-[#E84057]"
              }`}
            >
              {c9TeamName} ({c9Side === "B" ? "Blue" : "Red"}) Opening Vector
            </div>
            <div className="font-semibold text-[#ECEFF4] truncate">
              {rift?.c9VectorLabel ?? "Mid Wave Control"}
            </div>
          </div>

          <div
            title="Opponent early-map quadrant pressured or severed by this draft path"
            className={`rounded border px-2 py-1.5 ${
              c9Side === "B"
                ? "border-[#E84057]/35 bg-[#E84057]/10"
                : "border-[#388BFD]/35 bg-[#388BFD]/10"
            }`}
          >
            <div
              className={`text-[10px] font-semibold uppercase tracking-wider ${
                c9Side === "B" ? "text-[#E84057]" : "text-[#388BFD]"
              }`}
            >
              ✕ {oppTeamName} Setup Severed
            </div>
            <div className="font-semibold text-[#ECEFF4] truncate">
              {rift?.enemySeveredLabel ?? "Opponent blind setup severed"}
            </div>
          </div>

          <div
            className="flex items-center justify-between rounded border border-[#262C36] bg-[#0F1217] px-2 py-1 text-[11px] text-[#9AA4B2]"
            title={
              rift?.supportScope === "GLOBAL_CHAMPION"
                ? "Global champion picks across the 745-series GRID corpus (not Rift/side-specific)"
                : undefined
            }
          >
            {rift?.supportScope === "GLOBAL_CHAMPION" ? (
              <span>
                Global GRID:{" "}
                <strong className="font-semibold text-[#ECEFF4]">
                  {evidenceWins}W-{evidenceLosses}L
                </strong>{" "}
                <span className="font-semibold text-[#C8AA6E]">(n={evidenceN})</span>
              </span>
            ) : (
              <span>No draft-specific Rift result sample</span>
            )}
          </div>

          {oppEarlyObjectives && oppEarlyObjectives.firstVoidgrubsN > 0 ? (
            <div className="rounded border border-[#262C36] bg-[#0F1217] px-2 py-1.5">
              <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] font-semibold uppercase tracking-wider text-[#9AA4B2]">
                <span>{oppTeamName} Macro</span>
                <span className="text-[#ECEFF4]">
                  1ST GRUBS {oppEarlyObjectives.firstVoidgrubsPct.toFixed(1)}% (N={oppEarlyObjectives.firstVoidgrubsN}) · 1ST DRAG {oppEarlyObjectives.firstDragonPct.toFixed(1)}% (N={oppEarlyObjectives.firstDragonN})
                </span>
              </div>
              <div className="mt-0.5 text-[11px] leading-snug text-[#9AA4B2]">
                {oppEarlyObjectives.firstVoidgrubsPct >= oppEarlyObjectives.firstDragonPct + 5
                  ? "Contest Top/Mid wave priority to deny their First Voidgrubs setup."
                  : oppEarlyObjectives.firstDragonPct >= oppEarlyObjectives.firstVoidgrubsPct + 5
                  ? "Secure Bot lane priority to contest their First Dragon tempo."
                  : "Balanced objective split — hold flex priority for Mid/River control."}
              </div>
            </div>
          ) : (
            <div className="rounded border border-[#262C36] bg-[#0F1217] px-2 py-1.5 text-[11px] text-[#9AA4B2]">
              <span className="font-semibold text-[#ECEFF4]">{oppTeamName}:</span> Custom scrim opponent — universal 745-series GRID priors active.
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
