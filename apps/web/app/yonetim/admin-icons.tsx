/**
 * Yönetim menüsünün grup simgeleri (karar 0419). Satır içi SVG, `currentColor`, dekoratif: adı
 * her zaman yanındaki metin taşır. Üçüncü taraf ikon paketi yok (CLAUDE.md).
 */
import type { ReactNode } from "react";

const PATHS: Record<string, ReactNode> = {
  "Genel bakış": <path d="M4 4h7v9H4zM13 4h7v5h-7zM13 11h7v9h-7zM4 15h7v5H4z" />,
  "Kullanıcı yönetimi": (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M3 20c0-3.3 2.7-5.5 6-5.5s6 2.200 6 5.5M16 4.8a3.5 3.5 0 0 1 0 6.4M17.5 14.8c2.1.7 3.5 2.600 3.5 5.200" />
    </>
  ),
  Analitik: <path d="M4 20h16M7 20v-7M12 20V5M17 20v-10" />,
  Katalog: <path d="m12 3 8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9" />,
  "Veri toplama": (
    <>
      <ellipse cx="12" cy="6" rx="7" ry="3" />
      <path d="M5 6v12c0 1.700 3.1 3 7 3s7-1.3 7-3V6M5 12c0 1.700 3.1 3 7 3s7-1.3 7-3" />
    </>
  ),
  "Yapay zekâ": (
    <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16v5M16.500 18.500h5" />
  ),
  "Arama kalitesi": (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m20 20-4.2-4.2M8.500 11l1.800 1.800 3.200-3.400" />
    </>
  ),
  İçerik: <path d="M6 3h9l4 4v14H6zM15 3v4h4M9 12h7M9 16h7" />,
  "Sistem sağlığı": <path d="M3 12h4l2.500-6 4 13 2.500-7h5" />,
  Güvenlik: (
    <path d="M12 3l7 3v5c0 4.800-2.900 8.200-7 10-4.100-1.800-7-5.200-7-10V6zM9 12l2 2 4-4" />
  ),
};

export function NavIcon({ group, className }: { group: string; className?: string }) {
  const path = PATHS[group];
  if (!path) return null;
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      width={18}
      height={18}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {path}
    </svg>
  );
}
