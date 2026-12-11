/**
 * Sohbet geçmişi listesi (karar 0284): oturumdaki kullanıcının kendi sohbetleri, en yeni önce.
 * Yalnızca mevcut `conversation` satırı okunur (başlık = ilk mesajın ilk 80 karakteri); kategori,
 * görsel ya da özet SAKLANMAZ ve uydurulmaz. Model çağrısı yok. Keyset sayfalama
 * `(last_message_at, id)`; `user_id` her zaman çağıranın oturumundan gelir.
 */
import type { Database } from "@arilla/db";
import { sql } from "drizzle-orm";
import { isUuid } from "./service.ts";

export const CHAT_HISTORY_PAGE_SIZE = 12;
export const CHAT_HISTORY_QUERY_MAX_LENGTH = 80;

export interface ChatHistoryItem {
  id: string;
  title: string;
  lastMessageAt: Date;
}

export interface ChatHistoryPage {
  items: ChatHistoryItem[];
  nextCursor: string | null;
}

export interface ChatHistoryQuery {
  q?: string | null;
  cursor?: string | null;
  limit?: number;
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (m) => `\\${m}`);
}

export function encodeChatHistoryCursor(at: Date, id: string): string {
  return `${at.toISOString()}|${id}`;
}

export function decodeChatHistoryCursor(
  raw: string | null | undefined,
): { at: Date; id: string } | null {
  if (!raw) return null;
  const [iso, id] = raw.split("|");
  const at = new Date(iso ?? "");
  if (Number.isNaN(at.getTime()) || !id || !isUuid(id)) return null;
  return { at, id };
}

interface Row {
  id: string;
  title: string;
  last_message_at: Date | string;
}

export async function listChatHistory(
  db: Database,
  userId: number,
  query: ChatHistoryQuery = {},
): Promise<ChatHistoryPage> {
  if (!Number.isInteger(userId)) return { items: [], nextCursor: null };
  const limit = Math.min(Math.max(Math.trunc(query.limit ?? CHAT_HISTORY_PAGE_SIZE) || 1, 1), 50);
  const cursor = decodeChatHistoryCursor(query.cursor);
  const text = (query.q ?? "").trim().slice(0, CHAT_HISTORY_QUERY_MAX_LENGTH);
  const like = text ? `%${escapeLike(text.toLocaleLowerCase("tr-TR"))}%` : null;
  const result = await db.execute(sql`
    SELECT c.id, c.title, c.last_message_at
      FROM conversation c
     WHERE c.user_id = ${userId}
       AND c.message_count > 0
       ${like ? sql`AND lower(c.title) LIKE ${like}` : sql``}
       ${
         cursor
           ? sql`AND (c.last_message_at, c.id) < (${cursor.at.toISOString()}::timestamptz, ${cursor.id}::uuid)`
           : sql``
}
     ORDER BY c.last_message_at DESC, c.id DESC
     LIMIT ${limit + 1}
  `);
  const rows = result.rows as unknown as Row[];
  const items = rows.slice(0, limit).map<ChatHistoryItem>((row) => ({
    id: row.id,
    title: row.title,
    lastMessageAt: new Date(row.last_message_at),
  }));
  const last = items[items.length - 1];
  return {
    items,
    nextCursor:
      rows.length > limit && last ? encodeChatHistoryCursor(last.lastMessageAt, last.id) : null,
  };
}
