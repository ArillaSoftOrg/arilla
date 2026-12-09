import type { DiscoveryItem } from "@arilla/ui";
import { ProductCarousel } from "../lib/masonry/product-carousel.tsx";
import { DiscoverCard } from "./discover-card.tsx";
import { DiscoverMasonry } from "./discover-masonry.tsx";

/**
 * Keşfet masonry ızgarası (karar 0254): `/kesfet` ve ana sayfa `#kesfet` aynı
 * ızgara + aynı kartı kullanır. `priorityCount`: ilk ekranda görünen kart sayısı
 * (LCP için eager); ana sayfada bölüm ekranın altında olduğundan 0.
 * `layout="carousel"` (karar 0262): masonry yerine tek satırlı yatay şerit ("Alışverişe devam et").
 */
export function DiscoverGrid({
  items,
  labelledBy,
  priorityCount = 4,
  variant = "page",
  trackClicks = true,
  layout = "masonry",
}: {
  items: readonly DiscoveryItem[];
  labelledBy: string;
  priorityCount?: number;
  variant?: "page" | "fluid";
  trackClicks?: boolean;
  layout?: "masonry" | "carousel";
}) {
  if (layout === "carousel") {
    return (
      <ProductCarousel labelledBy={labelledBy}>
        {items.map((item, index) => (
          <DiscoverCard
            key={item.id}
            item={item}
            priority={index < priorityCount}
            layout="carousel"
          />
        ))}
      </ProductCarousel>
    );
  }
  return (
    <DiscoverMasonry labelledBy={labelledBy} variant={variant} trackClicks={trackClicks}>
      {items.map((item, index) => (
        <DiscoverCard key={item.id} item={item} priority={index < priorityCount} />
      ))}
    </DiscoverMasonry>
  );
}
