import { createHash } from "node:crypto";
import {
  type ClarificationInput,
  canAccessProduct,
  createConversation,
  emptyIntent,
  encodeInput,
  isChatDiscoveryEnabled,
  type QueryObject,
} from "@arilla/core";
import { getDatabase } from "@arilla/db";
import { redirect } from "next/navigation";
import { chatUnavailableHref } from "../chat-unavailable.ts";
import { homeConversationHref } from "../home-chat-mode.ts";
import { verifySession } from "../lib/dal.ts";
import { startConversationAction } from "./actions.ts";
import { GUEST_FOUND_TEXT, guestAnswerRows, searchGuestItems } from "./guest-search.ts";

/** Ilk mesaj + netlestirme cevaplari: butce ve ayrintilar kaybolmaz. */
function fullMessage(query: string, steps: readonly ClarificationInput[]): string {
  const answers = guestAnswerRows(steps.filter((step) => step.type !== "skip"));
  return [query, ...answers.map((answer) => answer.text)].join(", ").slice(0, 500);
}

/**
 * Karar 0343: misafir aramasindan giris yapan kullanici. Sonuc gorduyse sohbet, gordugu cevapla
 * acilir (model cagrisi yok); gormediyse tam mesaj normal sohbet turuna gider. Her yol yonlendirir.
 * "use server" DEGIL: yalnizca sunucu bileseni cagirir.
 */
export async function continueGuestChat(input: {
  query: string;
  steps: readonly ClarificationInput[];
  parsed: QueryObject | null;
}): Promise<void> {
  const user = await verifySession();
  const message = fullMessage(input.query, input.steps);
  const db = getDatabase();
  const hasResults = input.parsed !== null && (await searchGuestItems(db, input.parsed)).length > 0;

  if (!user || !isChatDiscoveryEnabled() || !canAccessProduct(user) || !hasResults) {
    const data = new FormData();
    data.set("q", message);
    data.set("from", "guest");
    await startConversationAction(data);
    return;
  }

  const steps = input.steps.map(encodeInput);
  // Zaman kovasi yok: geri tusuyla ayni adrese donus ikinci sohbet acmaz.
  const requestKey = `guest-${createHash("sha256")
    .update(JSON.stringify([user.id, input.query, steps]))
    .digest("hex")
    .slice(0, 40)}`;
  const priceMin = input.parsed?.filters.price_min;
  const priceMax = input.parsed?.filters.price_max;
  let created: Awaited<ReturnType<typeof createConversation>> | null = null;
  try {
    created = await createConversation(db, {
      userId: user.id,
      message,
      requestKey,
      guestReply: {
        content: GUEST_FOUND_TEXT,
        search: { query: input.query, steps },
        intent: {
          ...emptyIntent(input.parsed?.unparsed || input.query),
          // Niyet TL, suzgec kurus tutar.
          priceMin: typeof priceMin === "number" ? priceMin / 100 : null,
          priceMax: typeof priceMax === "number" ? priceMax / 100 : null,
        },
      },
    });
  } catch (error) {
    console.error("[chat] guest handoff failed", error instanceof Error ? error.name : "unknown");
  }
  if (created?.status !== "created") {
    const reason =
      created?.status === "rate_limited" ? (`quota_${created.window ?? "hour"}` as const) : "error";
    redirect(chatUnavailableHref(message, reason));
  }
  // Model çağrısı olmadan açılan sohbet henüz yapay zekâ sohbeti değildir: `ai_chat_start`
  // kullanıcının ilk mesajı kabul edilince gönderilir (`chat-client.tsx`).
  redirect(homeConversationHref(created.conversationId));
}
