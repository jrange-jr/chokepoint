import type { TeamRole } from "@/engine/grid-invariants";

export function RoleSigil({
  role,
  className = "w-4 h-4",
}: {
  role: TeamRole | null;
  className?: string;
}) {
  switch (role) {
    case "TOP":
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-label="TOP">
          <path d="M4 18V4H18" stroke="currentColor" strokeWidth="2.2" strokeLinecap="square" />
          <path d="M10 14H20V20H14V14" fill="currentColor" fillOpacity="0.35" />
          <rect x="14" y="14" width="6" height="6" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      );
    case "JGL":
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-label="JGL">
          <path d="M12 3L16 11L12 21L8 11L12 3Z" stroke="currentColor" strokeWidth="1.8" fill="currentColor" fillOpacity="0.25" />
          <path d="M4 9L8.5 14.5M20 9L15.5 14.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );
    case "MID":
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-label="MID">
          <path d="M4 20L20 4" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
          <path d="M5 5H11V11" stroke="currentColor" strokeWidth="1.4" strokeOpacity="0.45" />
          <path d="M19 19H13V13" stroke="currentColor" strokeWidth="1.4" strokeOpacity="0.45" />
        </svg>
      );
    case "BOT":
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-label="BOT">
          <path d="M20 6V20H6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="square" />
          <rect x="4" y="4" width="6" height="6" fill="currentColor" fillOpacity="0.35" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      );
    case "SUP":
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-label="SUP">
          <path d="M12 3L19 6.5V12.5C19 16.8 15.8 19.9 12 21C8.2 19.9 5 16.8 5 12.5V6.5L12 3Z" stroke="currentColor" strokeWidth="1.8" fill="currentColor" fillOpacity="0.25" />
          <path d="M12 8V16M8 12H16" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-label="FLEX">
          <circle cx="12" cy="12" r="7" stroke="currentColor" strokeWidth="1.8" />
        </svg>
      );
  }
}
