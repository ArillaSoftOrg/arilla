import type { DiscoveryItem } from "@arilla/ui";
import { ProductCarousel } from "../lib/masonry/product-carousel.tsx";
import { DiscoverCard } from "./discover-card.tsx";
import { DiscoverMasonry } from "./discover-masonry.tsx";

/** Havuzda sunucunun görünür bıraktığı kart sayısı (JS yokken de makul bir ızgara). */
const INITIAL_VISIBLE = 12;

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
  fill = false,
  reserve = [],
}: {
  items: readonly DiscoveryItem[];
  labelledBy: string;
  priorityCount?: number;
  variant?: "page" | "fluid";
  trackClicks?: boolean;
  layout?: "masonry" | "carousel";
  /**
   * Karar 0264: `items` bir HAVUZDUR; ilk `INITIAL_VISIBLE` kart görünür, kalanı gizli gelir ve
   * masonry ızgarası kapsayıcı genişliğine/sütun yüksekliklerine göre gerektiği kadarını açar
   * (sabit limit yok, havuz sınırı aşılmaz).
   */
  fill?: boolean;
  /**
   * Karar 0368: bölümün gerçek ürün listesinin ARKASINA gizli (görseli indirilmez) yedek kartlar eklenir;
   * ızgara bunlardan yalnız sütun uçlarını eşitlemek için gerektiği kadarını açar. Yedekler `items` ile
   * aynı kaynaktan ve aynı uygunluk kurallarıyla gelir, `items` ile tekrar etmez (`KesfetView`).
   */
  reserve?: readonly DiscoveryItem[];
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
    <DiscoverMasonry
      labelledBy={labelledBy}
      variant={variant}
      trackClicks={trackClicks}
      fill={fill}
      balance={reserve.length > 0}
    >
      {items.map((item, index) => (
        <DiscoverCard
          key={item.id}
          item={item}
          priority={index < priorityCount}
          pooled={fill && index >= INITIAL_VISIBLE}
        />
      ))}
      {reserve.map((item) => (
        <DiscoverCard key={item.id} item={item} priority={false} pooled />
      ))}
    </DiscoverMasonry>
  );
}
