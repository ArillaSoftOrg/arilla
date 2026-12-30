/**
 * docs/copy.md `product.price_dropped_count*` (karar 0366). `product_price_stats.drop_count_90d`
 * fiyatın KAÇ KEZ DÜŞTÜĞÜdür (bir teklifin serisindeki ardışık düşüşler; birden çok mağazada en
 * çok düşen mağazanınki). Fiyatın bugünkünden daha uygun olduğu dönem sayısı DEĞİLDİR.
 */
export function priceDropLine(dropCount: number | null, offerCount: number): string | null {
  if (dropCount === null || dropCount <= 0) return null;
  return offerCount > 1
    ? `Son 90 günde bir mağazada fiyat ${dropCount} kez düştü`
    : `Son 90 günde fiyat ${dropCount} kez düştü`;
}
