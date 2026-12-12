/**
 * Sohbet geçmişi listesi (karar 0284, 0285): oturumdaki kullanıcının kendi sohbetleri, en yeni önce.
 *
 * Temsilî görsel ve kategori YENİ SÜTUN/MODEL ÇAĞRISI OLMADAN, var olan kayıtlardan türetilir:
 *  - görsel: sohbete eklenmiş ilk fotoğraf (`chat_attachment`, yalnız sahibine servis edilir);
 *    yoksa son hazır sonuç anlık görüntüsünün (`chat_turn_result.items`) ilk 5 kartından yayında
 *    olan, görseli olan ilk ürünün `primary_image_url`i; hiçbiri yoksa NULL (arayüz nötr yer tutucu).
 *  - kategori: aynı 5 kartın katalog kategorilerinin (`category.path` kökü) çoğunluğu; kart yoksa
 *    niyetteki `category` slug'ı; belirlenemezse `diger`.
 * Hepsi tek sorguda (LATERAL), sayfa başına N+1 yok; süzme sayfa değil tüm geçmiş üzerindedir.
 * Sayfalama OFFSET ile (kullanıcı başına geçmiş küçüktür: 90 gün saklama), toplam `count(*) OVER ()`.
 */
import type { Database } from "@arilla/db";
import { sql } from "drizzle-orm";

export const CHAT_HISTORY_PAGE_SIZE = 10;
export const CHAT_HISTORY_QUERY_MAX_LENGTH = 80;
export const CHAT_HISTORY_MAX_PAGE = 200;

export const CHAT_HISTORY_CATEGORIES = [
  "moda",
  "elektronik",
  "mobilya",
  "parfum",
  "ev-yasam",
  "diger",
] as const;
export type ChatHistoryCategory = (typeof CHAT_HISTORY_CATEGORIES)[number];

export function isChatHistoryCategory(value: unknown): value is ChatHistoryCategory {
  return (
    typeof value === "string" && (CHAT_HISTORY_CATEGORIES as readonly string[]).includes(value)
  );
}

export interface ChatHistoryItem {
  id: string;
  title: string;
  lastMessageAt: Date;
  /** Sunucu içi göreli adres ya da katalog görseli; yoksa null. */
  imageUrl: string | null;
  category: ChatHistoryCategory;
}

export interface ChatHistoryPage {
  items: ChatHistoryItem[];
  page: number;
  pageCount: number;
  total: number;
  /** Geçmişte en az bir sohbeti olan kategoriler, sabit sırada (arama/süzgeçten bağımsız). */
  categories: ChatHistoryCategory[];
}

export interface ChatHistoryQuery {
  q?: string | null;
  category?: string | null;
  /** 1 tabanlı sayfa. */
  page?: number;
  limit?: number;
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (m) => `\\${m}`);
}

/** `category.path` -> arayüz grubu. SQL ve testler aynı eşlemeyi kullanır. */
export function categoryGroupOfPath(path: string | null | undefined): ChatHistoryCategory | null {
  if (!path) return null;
  if (path.includes("parfum")) return "parfum";
  if (path === "moda" || path.startsWith("moda/")) return "moda";
  if (path === "elektronik" || path.startsWith("elektronik/")) return "elektronik";
  if (path.startsWith("ev-yasam/mobilya")) return "mobilya";
  if (path === "ev-yasam" || path.startsWith("ev-yasam/")) return "ev-yasam";
  return null;
}

const GROUP_SQL = (column: string) => sql`
  CASE WHEN ${sql.raw(column)} LIKE '%parfum%' THEN 'parfum'
       WHEN ${sql.raw(column)} = 'moda' OR ${sql.raw(column)} LIKE 'moda/%' THEN 'moda'
       WHEN ${sql.raw(column)} = 'elektronik' OR ${sql.raw(column)} LIKE 'elektronik/%' THEN 'elektronik'
       WHEN ${sql.raw(column)} LIKE 'ev-yasam/mobilya%' THEN 'mobilya'
       WHEN ${sql.raw(column)} = 'ev-yasam' OR ${sql.raw(column)} LIKE 'ev-yasam/%' THEN 'ev-yasam'
  END`;

interface Row {
  id: string;
  title: string;
  last_message_at: Date | string;
  attachment_id: string | null;
  image_url: string | null;
  grp: string | null;
  total: string | number;
}

export async function listChatHistory(
  db: Database,
  userId: number,
  query: ChatHistoryQuery = {},
): Promise<ChatHistoryPage> {
  const empty: ChatHistoryPage = { items: [], page: 1, pageCount: 1, total: 0, categories: [] };
  if (!Number.isInteger(userId)) return empty;
  const limit = Math.min(Math.max(Math.trunc(query.limit ?? CHAT_HISTORY_PAGE_SIZE) || 1, 1), 50);
  const page = Math.min(Math.max(Math.trunc(query.page ?? 1) || 1, 1), CHAT_HISTORY_MAX_PAGE);
  const text = (query.q ?? "").trim().slice(0, CHAT_HISTORY_QUERY_MAX_LENGTH);
  const like = text ? `%${escapeLike(text.toLocaleLowerCase("tr-TR"))}%` : null;
  const category = isChatHistoryCategory(query.category) ? query.category : null;

  const result = await db.execute(sql`
    WITH base AS (
      SELECT c.id, c.title, c.last_message_at,
             lower(c.current_search_intent->>'category') AS intent_category
        FROM conversation c
       WHERE c.user_id = ${userId}
         AND c.message_count > 0
    ),
    derived AS (
      SELECT b.id, b.title, b.last_message_at,
             att.id AS attachment_id,
             top.image_url,
             COALESCE(top.grp, ${GROUP_SQL("ic.path")}, 'diger') AS grp
        FROM base b
        LEFT JOIN LATERAL (
          SELECT a.id FROM chat_attachment a
           WHERE a.conversation_id = b.id AND a.user_id = ${userId}
           ORDER BY a.created_at ASC LIMIT 1
        ) att ON true
        LEFT JOIN LATERAL (
          SELECT (array_agg(p.primary_image_url ORDER BY e.ord)
                    FILTER (WHERE p.primary_image_url IS NOT NULL))[1] AS image_url,
                 mode() WITHIN GROUP (ORDER BY g.grp) FILTER (WHERE g.grp IS NOT NULL) AS grp
            FROM (
              SELECT r.items
                FROM chat_turn t
                JOIN chat_turn_result r ON r.turn_id = t.id
               WHERE t.conversation_id = b.id
                 AND r.state = 'ready'
                 AND jsonb_typeof(r.items) = 'array'
                 AND jsonb_array_length(r.items) > 0
               ORDER BY t.user_message_seq DESC, r.completed_at DESC
               LIMIT 1
            ) latest
            CROSS JOIN LATERAL jsonb_array_elements(latest.items) WITH ORDINALITY AS e(item, ord)
            JOIN product p
              ON e.ord <= 5
             AND (e.item->>'productId') ~ '^[0-9]{1,18}$'
             AND p.id = (e.item->>'productId')::bigint
             AND p.publication_state = 'published'
            LEFT JOIN category pc ON pc.id = p.category_id
            CROSS JOIN LATERAL (SELECT ${GROUP_SQL("pc.path")} AS grp) g
        ) top ON true
        LEFT JOIN LATERAL (
          SELECT k.path FROM category k
           WHERE b.intent_category IS NOT NULL
             AND (k.slug = b.intent_category OR k.path = b.intent_category)
           LIMIT 1
        ) ic ON true
    )
    -- Serit gorunurlugu: arama, kategori ve sayfadan BAGIMSIZ; tum gecmisten (ayni derived, tek hesap).
    , present AS (SELECT array_agg(DISTINCT grp) AS arr FROM derived),
    filtered AS (
      SELECT id, title, last_message_at, attachment_id, image_url, grp,
             count(*) OVER () AS total
        FROM derived
       WHERE true
         ${category ? sql`AND grp = ${category}` : sql``}
         ${like ? sql`AND lower(title) LIKE ${like}` : sql``}
       ORDER BY last_message_at DESC, id DESC
       LIMIT ${limit} OFFSET ${(page - 1) * limit}
    )
    SELECT (SELECT arr FROM present) AS present, f.*
      FROM (SELECT 1) one
      LEFT JOIN filtered f ON true
  `);
  const all = result.rows as unknown as (Row & { present: string[] | null })[];
  const present = new Set(all[0]?.present ?? []);
  const categories = CHAT_HISTORY_CATEGORIES.filter((key) => present.has(key));
  const rows = all.filter((row) => row.id !== null);
  let total = rows[0] ? Number(rows[0].total) : 0;
  if (rows.length === 0 && page > 1) {
    // Sayfa sonrasına bakıldı: toplamı ilk sayfadan öğren, son sayfayı döndür.
    const first = await listChatHistory(db, userId, { ...query, page: 1 });
    if (first.total === 0) return { ...empty, categories };
    return listChatHistory(db, userId, { ...query, page: first.pageCount });
  }
  if (!Number.isFinite(total)) total = 0;
  const items = rows.map<ChatHistoryItem>((row) => ({
    id: row.id,
    title: row.title,
    lastMessageAt: new Date(row.last_message_at),
    imageUrl: row.attachment_id ? `/sohbet/gorsel/${row.attachment_id}` : row.image_url,
    category: isChatHistoryCategory(row.grp) ? row.grp : "diger",
  }));
  return { items, page, pageCount: Math.max(1, Math.ceil(total / limit)), total, categories };
}
