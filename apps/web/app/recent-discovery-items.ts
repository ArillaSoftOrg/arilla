import {
  cardBrand,
  type DiscoveryItem,
  formatTRY,
  type SearchComposerRecentProduct,
} from "@arilla/ui";

/**
 * "Alışverişe devam et" (ana sayfa) ve "Son baktıkların" (/hesap): son görüntülenen
 * ürünler, Keşfet kartıyla (`DiscoverGrid`, karar 0254) aynı stilde gösterilir.
 * Yalnızca sunum: veri `listHistory`'den (`toRecentProducts`) aynen gelir; fiyat
 * yoksa `fallbackPriceLabel`, mağaza sayısı yoksa meta satırı çizilmez.
 */
export function recentToDiscoveryItems(
  items: readonly SearchComposerRecentProduct[],
  fallbackPriceLabel: string,
): DiscoveryItem[] {
  return items.map((item) => ({
    id: String(item.productId),
    productId: item.productId,
    title: item.title,
    brand: cardBrand(item.brandName) ?? undefined,
    imageUrl: item.imageUrl ?? "",
    imageAlt: item.title,
    href: item.href,
    priceLabel: item.minPrice === null ? fallbackPriceLabel : formatTRY(item.minPrice),
    ...(item.offerCount > 0 ? { metaLabel: `${item.offerCount} mağaza` } : {}),
  }));
}
