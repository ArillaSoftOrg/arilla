"use server";

import { deleteAlert } from "@arilla/core";
import { getDatabase } from "@arilla/db";
import { revalidatePath } from "next/cache";
import { requireProductUser } from "../lib/dal.ts";

export async function deleteAlertAction(alertId: number): Promise<void> {
  const user = await requireProductUser();
  await deleteAlert(getDatabase(), { userId: user.id, alertId });
  revalidatePath("/alarmlar");
  // Ürün sayfasındaki düğme durumu da yenilensin (karar 0366).
  revalidatePath("/urun/[slug]", "page");
}
