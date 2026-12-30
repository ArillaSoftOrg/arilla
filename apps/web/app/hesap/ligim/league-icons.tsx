/** Lig simgeleri: tek renk, satir ici SVG (`currentColor`), dekoratif. */
import type { ReactNode } from "react";

const PATHS: Record<string, ReactNode> = {
  "ilk-adim": (
    <>
      <path d="M12 21v-9" />
      <path d="M12 12C12 8 9 5 4 5c0 4 3 7 8 7Z" />
      <path d="M12 14c0-3 2.5-6 8-6 0 4-3 6-8 6Z" />
    </>
  ),
  merakli: (
    <>
      <circle cx="11" cy="11" r="6" />
      <path d="m20 20-4.5-4.5" />
    </>
  ),
  arastirmaci: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m15.5 8.5-2 5-5 2 2-5 5-2Z" />
    </>
  ),
  kasif: (
    <>
      <path d="m3 6 6-2 6 2 6-2v14l-6 2-6-2-6 2V6Z" />
      <path d="M9 4v14M15 6v14" />
    </>
  ),
  uzman: (
    <path d="m12 3 2.7 5.6 6.1.8-4.5 4.3 1.1 6.1L12 16.9 6.6 19.8l1.1-6.1-4.5-4.3 6.1-.8L12 3Z" />
  ),
  "usta-kasif": (
    <>
      <path d="M7 4h10l4 6-9 11L3 10l4-6Z" />
      <path d="M3 10h18M12 21 8 10l4-6 4 6-4 11" />
    </>
  ),
  efsane: <path d="M4 18h16M4 18 3 7l5 4 4-6 4 6 5-4-1 11" />,
};

export function LeagueIcon({ league, size = 24 }: { league: string; size?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[league]}
    </svg>
  );
}
