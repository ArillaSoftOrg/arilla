"use client";

import type { MouseEvent, ReactNode } from "react";
import { MasonryGrid } from "../lib/masonry/masonry-grid.tsx";
import { trackEvent } from "../lib/track-event.ts";

/**
 * Keşfet ızgarası: ortak `MasonryGrid` (karar 0254) + yalnızca etkileşim türünü
 * gönderen tıklama olayı (karar 0219; hangi ürün olduğu gönderilmez).
 */
export function DiscoverMasonry({
  children,
  labelledBy,
  variant = "page",
  trackClicks = true,
  fill = false,
  balance = false,
}: {
  children: ReactNode;
  labelledBy: string;
  /** `fluid`: sütun sayısı kapsayıcı genişliğinden (dar alanlar: hero, hesap). */
  variant?: "page" | "fluid";
  /** `discover_interaction` yalnız /kesfet ve ana sayfa keşfi için; diğer kullanımlarda kapalı. */
  trackClicks?: boolean;
  /** Karar 0264: gizli havuz kartlarını boşluk doldurmak için aç. */
  fill?: boolean;
  /** Karar 0368: gizli yedek kartları yalnız sütun uçlarını eşitlemek için aç. */
  balance?: boolean;
}) {
  return (
    <MasonryGrid
      labelledBy={labelledBy}
      variant={variant}
      fill={fill}
      balance={balance}
      {...(trackClicks
        ? {
            onClick: (event: MouseEvent<HTMLUListElement>) => {
              if (event.target instanceof Element && event.target.closest("a[href]")) {
                trackEvent("discover_interaction", { interaction_type: "card_click" });
              }
            },
          }
        : {})}
    >
      {children}
    </MasonryGrid>
  );
}
