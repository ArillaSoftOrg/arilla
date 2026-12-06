"use client";

import type { ReactNode } from "react";
import { MasonryGrid } from "../lib/masonry/masonry-grid.tsx";
import { trackEvent } from "../lib/track-event.ts";

/** Görsel üstündeki bilgi panelinin ürünü örtmemesi için alt pay (ürün yüksekliğinin oranı). */
const INFO_PANEL_RESERVE = 0.16;

/**
 * Keşfet ızgarası: ortak `MasonryGrid` (karar 0254) + yalnızca etkileşim türünü
 * gönderen tıklama olayı (karar 0219; hangi ürün olduğu gönderilmez).
 */
export function DiscoverMasonry({
  children,
  labelledBy,
}: {
  children: ReactNode;
  labelledBy: string;
}) {
  return (
    <MasonryGrid
      labelledBy={labelledBy}
      variant="page"
      reserveBottom={INFO_PANEL_RESERVE}
      onClick={(event) => {
        if (event.target instanceof Element && event.target.closest("a[href]")) {
          trackEvent("discover_interaction", { interaction_type: "card_click" });
        }
      }}
    >
      {children}
    </MasonryGrid>
  );
}
