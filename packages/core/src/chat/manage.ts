/**
 * Sohbeti yeniden adlandırma ve silme (karar 0350). Yalnız sahibi; bulunamayan ve başkasına ait
 * sohbet aynı sonucu verir.
 */
import type { Database } from "@arilla/db";
import { conversation } from "@arilla/db";
import { and, eq } from "drizzle-orm";
import { purgeChatImageDerivativesSafely } from "./derivatives.ts";
import { purgeLiveSessions } from "./live-chat.ts";
import { isUuid } from "./service.ts";

export const CONVERSATION_TITLE_MAX = 80;

interface Target {
  userId: number;
  conversationId: string;
}

export function cleanConversationTitle(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw
    .replace(/[\p{Cc}\s]+/gu, " ")
    .trim()
    .slice(0, CONVERSATION_TITLE_MAX)
    .trim();
}

const owned = ({ userId, conversationId }: Target) =>
  and(eq(conversation.id, conversationId), eq(conversation.userId, userId));

/** `lastMessageAt` değişmez: adlandırma sohbeti listede yukarı taşımaz. */
export async function renameConversation(
  db: Database,
  input: Target & { title: string },
): Promise<"renamed" | "invalid_title" | "not_found"> {
  const title = cleanConversationTitle(input.title);
  if (!title) return "invalid_title";
  const rows = await db
    .update(conversation)
    .set({ title })
    .where(owned(input))
    .returning({ id: conversation.id });
  return rows.length > 0 ? "renamed" : "not_found";
}

/** Mesajlar, turlar, ekler ve paylaşımlar veritabanında birlikte silinir (ON DELETE CASCADE). */
export async function deleteConversation(db: Database, input: Target): Promise<boolean> {
  // UUID olmayan kimlik sorguya gitmez (PostgreSQL hata verirdi); bulunamayanla aynı sonuç.
  if (!isUuid(input.conversationId)) return false;
  const rows = await db.delete(conversation).where(owned(input)).returning({ id: conversation.id });
  if (rows.length === 0) return false;
  // Canlı arama geçici kayıtları sohbetle birlikte gider (karar 0323).
  await purgeLiveSessions(rows.map((row) => row.id));
  await purgeChatImageDerivativesSafely(
    db,
    rows.map((row) => row.id),
  );
  return true;
}

/** Kullanıcının bütün sohbetleri; silinen sayısını döner. */
export async function deleteAllConversations(db: Database, userId: number): Promise<number> {
  const rows = await db
    .delete(conversation)
    .where(eq(conversation.userId, userId))
    .returning({ id: conversation.id });
  const ids = rows.map((row) => row.id);
  await purgeLiveSessions(ids);
  await purgeChatImageDerivativesSafely(db, ids);
  return rows.length;
}
