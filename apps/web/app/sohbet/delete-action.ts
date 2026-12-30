"use server";

import { canAccessProduct, deleteConversation } from "@arilla/core";
import { getDatabase } from "@arilla/db";
import { verifySession } from "../lib/dal.ts";

/**
 * Web'den sohbet silme (karar 0366). `user_id` YALNIZCA oturumdan gelir; sahiplik çekirdekte
 * aynı sorguda denetlenir. Başkasının sohbeti ile olmayan sohbet aynı sonucu verir.
 * `actions.ts`ten ayrıdır: her sayfanın kabuğu bunu içe aktarır.
 */
export async function deleteConversationAction(
  conversationId: string,
): Promise<{ status: "deleted" | "not_found" | "unauthorized" | "unavailable" }> {
  try {
    const user = await verifySession();
    if (!user) return { status: "unauthorized" };
    if (!canAccessProduct(user)) return { status: "unavailable" };
    if (typeof conversationId !== "string") return { status: "not_found" };
    const deleted = await deleteConversation(getDatabase(), { userId: user.id, conversationId });
    return { status: deleted ? "deleted" : "not_found" };
  } catch (error) {
    console.error("[sohbet] delete failed", error instanceof Error ? error.name : "unknown");
    return { status: "unavailable" };
  }
}
