/**
 * `/kaydettiklerim` (docs/pages.md, docs/routes.md). `saved_item_uniq (user_id,
 * product_id)` kisiti idempotent kaydetmeyi zaten zorluyor - `onConflictDoNothing`
 * ile ikinci "Kaydet" tiki hata degil no-op olur.
 */

import { type Database, product, savedItem } from "@arilla/db";
import { and, desc, eq, inArray } from "drizzle-orm";
import { noteLeagueProductAction } from "../league/store.ts";
import type { SavedItemView } from "./types.ts";

export interface SaveItemInput {
  userId: number;
  productId: number;
  sourceCreatorId?: number | null;
}

export interface SaveItemResult {
  /** false: zaten kayitliydi, yeni satir acilmadi. */
  created: boolean;
}

export async function saveItem(db: Database, input: SaveItemInput): Promise<SaveItemResult> {
  const inserted = await db
    .insert(savedItem)
    .values({
      userId: input.userId,
      productId: input.productId,
      sourceCreatorId: input.sourceCreatorId ?? null,
    })
    .onConflictDoNothing({ target: [savedItem.userId, savedItem.productId] })
    .returning({ id: savedItem.id });

  const row = inserted[0];
  if (row) {
    await noteLeagueProductAction(db, {
      userId: input.userId,
      kind: "save",
      rowId: row.id,
      productId: input.productId,
    });
  }
  return { created: inserted.length > 0 };
}

export interface RemoveSavedItemInput {
  userId: number;
  productId: number;
}

export async function removeSavedItem(db: Database, input: RemoveSavedItemInput): Promise<void> {
  await db
    .delete(savedItem)
    .where(and(eq(savedItem.userId, input.userId), eq(savedItem.productId, input.productId)));
}

/** Tek istekte sorulabilecek en çok ürün kimliği (bir sayfadaki kartlar). */
export const SAVED_LOOKUP_LIMIT = 200;

/**
 * Verilen kartlardan hangileri kayıtlı: sayfa başına tek sorgu, `saved_item_uniq`
 * indeksinden okunur. Sınırı aşan kimlikler sorulmaz.
 */
export async function listSavedProductIds(
  db: Database,
  userId: number,
  productIds: readonly number[],
): Promise<number[]> {
  const ids = [...new Set(productIds)]
    .filter((id) => Number.isSafeInteger(id) && id > 0)
    .slice(0, SAVED_LOOKUP_LIMIT);
  if (ids.length === 0) return [];
  const rows = await db
    .select({ productId: savedItem.productId })
    .from(savedItem)
    .where(and(eq(savedItem.userId, userId), inArray(savedItem.productId, ids)));
  return rows.map((row) => row.productId);
}

export async function listSavedItems(db: Database, userId: number): Promise<SavedItemView[]> {
  const rows = await db
    .select({
      productId: product.id,
      slug: product.slug,
      title: product.title,
      primaryImageUrl: product.primaryImageUrl,
      minPrice: product.minPrice,
      offerCount: product.offerCount,
      savedAt: savedItem.createdAt,
    })
    .from(savedItem)
    .innerJoin(product, eq(product.id, savedItem.productId))
    .where(eq(savedItem.userId, userId))
    .orderBy(desc(savedItem.createdAt));

  return rows;
}
