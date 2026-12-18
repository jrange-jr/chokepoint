"use client";

import { useState } from "react";
import type { TeamRole } from "@/engine/grid-invariants";
import { getChampionAvatarUrl, getItemIconUrl } from "@/lib/ddragon";
import { RoleSigil } from "./RoleSigil";

const SIZE_CLASSES = {
  xs: "h-5 w-5 text-[10px]",
  sm: "h-7 w-7 text-[10px]",
  md: "h-9 w-9 text-xs",
  lg: "h-12 w-12 text-sm",
} as const;

export function ChampionAvatar({
  name,
  role,
  size = "md",
  banned = false,
  burned = false,
  className = "",
}: {
  name: string;
  role?: TeamRole | null;
  size?: keyof typeof SIZE_CLASSES;
  banned?: boolean;
  burned?: boolean;
  className?: string;
}) {
  const [failedName, setFailedName] = useState<string | null>(null);
  const hasError = failedName === name;
  const initials = name
    .split(/[\s'.&-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join("")
    .toUpperCase();

  return (
    <div
      className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded border border-[#262C36] bg-[#12161D] ${SIZE_CLASSES[size]} ${className}`}
      title={name}
    >
      {!hasError ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={getChampionAvatarUrl(name)}
          alt={name}
          loading="lazy"
          decoding="async"
          onError={() => setFailedName(name)}
          className={`h-full w-full object-cover ${
            banned
              ? "grayscale brightness-75 opacity-80"
              : burned
              ? "grayscale opacity-70"
              : ""
          }`}
        />
      ) : (
        <span className="flex flex-col items-center justify-center font-bold tracking-tight text-[#9AA4B2]">
          {role && size === "md" ? <RoleSigil role={role} className="h-3.5 w-3.5 mb-0.5" /> : null}
          <span>{initials}</span>
        </span>
      )}

      {banned ? (
        <svg
          viewBox="0 0 24 24"
          className="pointer-events-none absolute inset-0 h-full w-full"
          aria-hidden="true"
        >
          <line x1="3" y1="21" x2="21" y2="3" stroke="#E84057" strokeWidth="2.4" strokeLinecap="round" />
        </svg>
      ) : null}

      {burned && !banned ? (
        <svg
          viewBox="0 0 24 24"
          className="pointer-events-none absolute inset-0 h-full w-full"
          aria-hidden="true"
        >
          <line x1="3" y1="21" x2="21" y2="3" stroke="#C8AA6E" strokeWidth="1.8" strokeOpacity="0.8" />
        </svg>
      ) : null}
    </div>
  );
}

export function ItemIcon({
  id,
  name,
  count,
}: {
  id: string;
  name: string;
  count?: number;
}) {
  const [failedId, setFailedId] = useState<string | null>(null);
  const hasError = failedId === id;

  if (hasError) {
    return (
      <span
        className="inline-flex items-center rounded border border-[#262C36] bg-[#171B22] px-1 py-0.5 text-[10px] font-medium text-[#9AA4B2]"
        title={count ? `${name} (${count}g)` : name}
      >
        {name.split(" ")[0]}
      </span>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={getItemIconUrl(id)}
      alt={name}
      title={count ? `${name} — ${count} pro games (Core Item)` : name}
      loading="lazy"
      decoding="async"
      onError={() => setFailedId(id)}
      className="h-5 w-5 rounded border border-[#262C36] bg-[#0F1217] object-cover"
    />
  );
}
