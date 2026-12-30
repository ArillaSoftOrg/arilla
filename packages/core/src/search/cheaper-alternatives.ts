/**
 * Ürün sayfasının "Daha uygun fiyatlı alternatifler" şeridi (karar 0366).
 *
 * `findAlternatives()` benzerlik sırasını verir, fiyata bakmaz; sohbet ve mobil onu olduğu gibi
 * kullanır. Bu modül yalnızca başlığın iddiasını doğrular:
 * - iki tarafta da doğrulanmış TRY teklifi vardır (yurt dışı fiyat çevrilip karşılaştırılmaz);
 * - alternatif, stokta olmadığı bilinmeyen bir teklifle sunulur;
 * - hem ürün fiyatı hem kargo dahil toplam, mevcut ürünün sayfada görünebilecek en düşük
 *   değerinden KESİN olarak azdır;
 * - hacim/ağırlık/paket aynıdır ve iki üründe de fiyat bedene/boyuta göre değişmez.
 * Uygun aday yoksa liste boştur; sayfa bölümü gizler.
 */
import type { Database } from "@arilla/db";
import { sql } from "drizzle-orm";
import { getComparablePrices } from "../product/get-price-comparison.ts";
import { packagingKey } from "../product/variant-price.ts";
import { findAlternatives } from "./find-alternatives.ts";
import type { AlternativeProduct } from "./result-types.ts";

/** Süzgeçten önce okunan benzer ürün sayısı. */
const CANDIDATE_LIMIT = 48;

export async function findCheaperAlternatives(
  db: Database,
  anchorProductId: number,
  options: { limit?: number } = {},
): Promise<AlternativeProduct[]> {
  const candidates = await findAlternatives(db, anchorProductId, { limit: CANDIDATE_LIMIT });
  if (candidates.length === 0) return [];

  const prices = await getComparablePrices(db, [
    anchorProductId,
    ...candidates.map((item) => item.productId),
  ]);
  const anchor = prices.get(anchorProductId);
  if (!anchor || anchor.variantPriced) return [];

  const titleRow = await db.execute<{ title: string }>(
    sql`SELECT title FROM product WHERE id = ${anchorProductId}`,
  );
  const anchorPackaging = packagingKey(titleRow.rows[0]?.title ?? "");

  const cheaper: AlternativeProduct[] = [];
  for (const candidate of candidates) {
    const price = prices.get(candidate.productId);
    if (!price || price.variantPriced || !price.purchasable) continue;
    if (price.purchasable.priceKurus >= anchor.lowestPriceKurus) continue;
    if (price.purchasable.totalKurus >= anchor.lowestTotalKurus) continue;
    if (packagingKey(candidate.title) !== anchorPackaging) continue;

    const { foreignPrice: _foreign, ...item } = candidate;
    cheaper.push({
      ...item,
      // Kart, karşılaştırılan fiyatı gösterir.
      minPrice: price.purchasable.priceKurus,
      merchantName: price.purchasable.merchantName,
      priceFromVariants: false,
    });
    if (cheaper.length === (options.limit ?? 6)) break;
  }
  return cheaper;
}
