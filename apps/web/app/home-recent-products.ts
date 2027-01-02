import type { HistoryItemView } from "@arilla/core";
import type { SearchComposerRecentProduct } from "@arilla/ui";

/** `listHistory` satırı -> kart verisi. Ürün kimliği ve bağlantı `/hesap` ile aynı (`/urun/{slug}`). */
export function toRecentProducts(items: readonly HistoryItemView[]): SearchComposerRecentProduct[] {
  return items.map((item) => ({
    productId: item.productId,
    href: `/urun/${item.slug}`,
    title: item.title,
    brandName: item.brandName,
    imageUrl: item.primaryImageUrl,
    minPrice: item.minPrice,
    offerCount: item.offerCount,
  }));
}
