import type { DiscoveryItem } from "@arilla/ui";
import { DiscoverCard } from "./discover-card.tsx";
import { DiscoverMasonry } from "./discover-masonry.tsx";

/**
 * Keşfet masonry ızgarası (karar 0254): `/kesfet` ve ana sayfa `#kesfet` aynı
 * ızgara + aynı kartı kullanır. `priorityCount`: ilk ekranda görünen kart sayısı
 * (LCP için eager); ana sayfada bölüm ekranın altında olduğundan 0.
 */
export function DiscoverGrid({
  items,
  labelledBy,
  priorityCount = 4,
}: {
  items: readonly DiscoveryItem[];
  labelledBy: string;
  priorityCount?: number;
}) {
  return (
    <DiscoverMasonry labelledBy={labelledBy}>
      {items.map((item, index) => (
        <DiscoverCard key={item.id} item={item} priority={index < priorityCount} />
      ))}
    </DiscoverMasonry>
  );
}
