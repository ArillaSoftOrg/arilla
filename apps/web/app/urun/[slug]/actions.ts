"use server";

import { type AlertKind, createAlert, InvalidAlertInputError, saveItem } from "@arilla/core";
import { getDatabase } from "@arilla/db";
import { revalidatePath } from "next/cache";
import { requireProductAccess } from "../../lib/dal.ts";

export type ProductActionStatus = "ok" | "already_exists" | "unauthenticated" | "invalid";

/**
 * Geri dönüşte eski "Kaydet"/"alarm kur" durumu görünmesin: istemci önbelleğindeki ürün
 * sayfaları düşürülür (karar 0366).
 */
function refreshProductPages(): void {
  revalidatePath("/urun/[slug]", "page");
}

export async function saveItemAction(productId: number): Promise<ProductActionStatus> {
  // Ürün kapısı: kapalıyken normal kullanıcı /erken-erisim'e yönlenir, yazma yapılmaz.
  const user = await requireProductAccess();
  if (!user) return "unauthenticated";

  const result = await saveItem(getDatabase(), { userId: user.id, productId });
  refreshProductPages();
  return result.created ? "ok" : "already_exists";
}

export interface CreateAlertActionInput {
  productId: number;
  kind: AlertKind;
  targetPrice?: number | null;
  sizeNorm?: string | null;
}

/**
 * Server action gövdesi istemciden gelir ve tipte olmayan alanlar (ör.
 * `userId`) çalışma anında da gelebilir. Bu yüzden girdi yayılmaz; izin
 * verilen alanlar tek tek seçilir, `userId` yalnızca oturumdan alınır.
 */
export async function createAlertAction(
  input: CreateAlertActionInput,
): Promise<ProductActionStatus> {
  const user = await requireProductAccess();
  if (!user) return "unauthenticated";

  try {
    const result = await createAlert(getDatabase(), {
      productId: input.productId,
      kind: input.kind,
      targetPrice: input.targetPrice,
      sizeNorm: input.sizeNorm,
      userId: user.id,
    });
    refreshProductPages();
    return result.created ? "ok" : "already_exists";
  } catch (error) {
    if (error instanceof InvalidAlertInputError) return "invalid";
    throw error;
  }
}
