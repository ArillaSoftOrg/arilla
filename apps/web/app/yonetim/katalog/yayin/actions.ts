"use server";

import { CatalogPublishSettingsValidationError, updateCatalogPublishLimit } from "@arilla/core";
import { getDatabase } from "@arilla/db";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireCapability } from "../../../lib/dal.ts";

/**
 * `/yonetim/katalog/yayin` (karar 0231). Yetki iki kez denetlenir (burada ve core'da); değişiklik
 * core'da aynı işlemde denetim kaydına yazılır. İstemci betiği gerekmez.
 */
const PAGE = "/yonetim/katalog/yayin";

export async function saveCatalogPublishLimitAction(formData: FormData): Promise<void> {
  const { actor } = await requireCapability("catalog.write");
  let target = `${PAGE}?ok=1`;
  try {
    await updateCatalogPublishLimit(
      getDatabase(),
      actor,
      formData.get("merchantId"),
      formData.get("publishLimit"),
    );
  } catch (error) {
    if (!(error instanceof CatalogPublishSettingsValidationError)) throw error;
    target = `${PAGE}?hata=${encodeURIComponent(error.message)}`;
  }
  revalidatePath(PAGE);
  redirect(target);
}
