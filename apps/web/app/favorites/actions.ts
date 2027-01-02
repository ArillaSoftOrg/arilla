"use server";

/**
 * Sohbet dışındaki kartların favori kalbi. `userId` yalnız oturumdan alınır.
 * `revalidatePath` bilerek yok: kalp durumu istemcidedir, sayfayı yenilemek Keşfet sırasını oynatır.
 */
import { canAccessProduct, listSavedProductIds, removeSavedItem, saveItem } from "@arilla/core";
import { getDatabase } from "@arilla/db";
import { verifySession } from "../lib/dal.ts";

async function currentUserId(): Promise<number | null> {
  const user = await verifySession();
  return user && canAccessProduct(user) ? user.id : null;
}

/** Oturum yoksa null: istemci giriş ister, liste boş sanılmaz. */
export async function readSavedIdsAction(productIds: number[]): Promise<number[] | null> {
  const userId = await currentUserId();
  if (userId === null || !Array.isArray(productIds)) return null;
  return listSavedProductIds(getDatabase(), userId, productIds);
}

export async function setSavedAction(
  productId: number,
  saved: boolean,
): Promise<"ok" | "unauthenticated" | "invalid"> {
  const userId = await currentUserId();
  if (userId === null) return "unauthenticated";
  if (!Number.isSafeInteger(productId) || productId <= 0 || typeof saved !== "boolean") {
    return "invalid";
  }
  const input = { userId, productId };
  if (saved) await saveItem(getDatabase(), input);
  else await removeSavedItem(getDatabase(), input);
  return "ok";
}
