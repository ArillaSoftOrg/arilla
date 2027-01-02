/**
 * `/` (ilk 20) ve `/kesfet` (curated + organic ayrımı) ortak okuma yolu.
 * `discovery_slot` zaten günlük üretilmiş bir tablo - istek yolu yalnızca
 * okur (CLAUDE.md kural 2).
 */

import { brand, type Database, discoverySlot, product, publicFind } from "@arilla/db";
import { and, asc, eq } from "drizzle-orm";
import { withStartingFrom } from "../product/get-price-comparison.ts";
import type { DiscoveryFeedItem } from "./types.ts";

export async function getDiscoverySlots(
  db: Database,
  slotDate: string,
): Promise<DiscoveryFeedItem[]> {
  const rows = await db
    .select({
      productId: product.id,
      slug: product.slug,
      title: product.title,
      primaryImageUrl: product.primaryImageUrl,
      minPrice: product.minPrice,
      offerCount: product.offerCount,
      source: discoverySlot.source,
      foundLabel: publicFind.foundLabel,
      brandName: brand.name,
    })
    .from(discoverySlot)
    .innerJoin(product, eq(product.id, discoverySlot.productId))
    .leftJoin(brand, eq(brand.id, product.brandId))
    .leftJoin(publicFind, eq(publicFind.productId, discoverySlot.productId))
    .where(and(eq(discoverySlot.slotDate, slotDate), eq(product.publicationState, "published")))
    .orderBy(asc(discoverySlot.position));

  // 0037: kart fiyati varyantlar arasi baslangic fiyatiysa isaretlenir.
  return withStartingFrom(db, rows);
}
