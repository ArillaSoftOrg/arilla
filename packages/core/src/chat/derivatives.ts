/**
 * Silinen sohbetin görsel türevleri (karar 0366): `image_upload` (hash) + `query` embedding'i (vektör).
 * İki üretici var, ikisi de `session_id = 'chat:<id>'` yazar: görsel sırası (karar 0341) ve link
 * işçisinin kaynak görseli (karar 0035). Bunların `conversation`a yabancı anahtarı yoktur.
 *
 * Ortak veri korunur:
 * - başka bir yükleme aynı vektörü kullanıyorsa vektör KALIR (yalnız bu sohbetin satırı gider,
 *   vektörün sahibi kalan satıra geçer);
 * - vektörün bağlı olduğu link isteğini yaşayan bir sohbet anıyorsa hiçbiri silinmez;
 * - katalog (`offer`) vektörlerine dokunulmaz.
 * `api_usage` ve maliyet kayıtları DOKUNULMAZ.
 */
import type { Database } from "@arilla/db";
import { type SQL, sql } from "drizzle-orm";

export interface ChatDerivativePurgeResult {
  uploads: number;
  embeddings: number;
}

const BATCH = 500;

const list = (values: readonly (number | string)[]): SQL =>
  sql.join(
    values.map((value) => sql`${value}`),
    sql`, `,
  );

/**
 * `conversationIds` verilirse yalnız o (artık silinmiş) sohbetler; verilmezse sohbeti kalmamış
 * bütün sohbet türevleri (gece süpürmesi: saklama, hesap silme ve silmeden SONRA yazan işçiler).
 * Sohbet hâlâ duruyorsa hiçbir koşulda silinmez.
 */
export async function purgeChatImageDerivatives(
  db: Database,
  conversationIds?: readonly string[],
): Promise<ChatDerivativePurgeResult> {
  const total = { uploads: 0, embeddings: 0 };
  if (conversationIds?.length === 0) return total;
  const scope = conversationIds
    ? sql`u.session_id IN (${list(conversationIds.map((id) => `chat:${id}`))})`
    : sql`u.session_id LIKE 'chat:%'`;

  for (;;) {
    const picked = await db.transaction(async (tx) => {
      const candidates = await tx.execute<{ id: string; embedding_id: string | null }>(sql`
        WITH live_links AS (
          SELECT DISTINCT r.image_embedding_id AS embedding_id
            FROM chat_message m
            JOIN link_resolution_request r ON r.id::text = m.payload->'link'->>'requestId'
           WHERE m.payload->'link'->>'requestId' IS NOT NULL AND r.image_embedding_id IS NOT NULL
        )
        SELECT u.id, u.embedding_id
          FROM image_upload u
         WHERE ${scope}
           AND NOT EXISTS (SELECT 1 FROM conversation c WHERE u.session_id = 'chat:' || c.id::text)
           AND NOT EXISTS (SELECT 1 FROM live_links l WHERE l.embedding_id = u.embedding_id)
         ORDER BY u.id
         LIMIT ${BATCH}
           FOR UPDATE OF u
      `);
      if (candidates.rows.length === 0) return 0;
      const uploadIds = candidates.rows.map((row) => Number(row.id));
      const embeddingIds = candidates.rows.flatMap((row) =>
        row.embedding_id === null ? [] : [Number(row.embedding_id)],
      );
      // Kilit: aynı anda bu vektörü önbellekten paylaşmaya çalışan yükleme bekler.
      const owned = await tx.execute<{ id: string }>(sql`
        SELECT id FROM embedding
         WHERE target_type = 'query'
           AND (target_id IN (${list(uploadIds)})
                ${embeddingIds.length > 0 ? sql`OR id IN (${list(embeddingIds)})` : sql``})
           FOR UPDATE
      `);
      const uploads = await tx.execute(sql`
        DELETE FROM image_upload WHERE id IN (${list(uploadIds)})
      `);
      total.uploads += uploads.rowCount ?? 0;

      const ids = owned.rows.map((row) => Number(row.id));
      if (ids.length === 0) return candidates.rows.length;
      // Paylaşılan vektör: sahibi silindiyse kalan yüklemeye geçer (saklama temizliği onu bulabilsin).
      await tx.execute(sql`
        UPDATE embedding e
           SET target_id = (SELECT min(o.id) FROM image_upload o WHERE o.embedding_id = e.id)
         WHERE e.id IN (${list(ids)})
           AND e.target_id IN (${list(uploadIds)})
           AND EXISTS (SELECT 1 FROM image_upload o WHERE o.embedding_id = e.id)
      `);
      const unused = await tx.execute<{ id: string }>(sql`
        SELECT e.id FROM embedding e
         WHERE e.id IN (${list(ids)})
           AND NOT EXISTS (SELECT 1 FROM image_upload o WHERE o.embedding_id = e.id)
      `);
      const unusedIds = unused.rows.map((row) => Number(row.id));
      if (unusedIds.length > 0) {
        // Link isteği satırı kalır (kuyruk kaydı); yalnız görsel sinyali düşer.
        await tx.execute(sql`
          UPDATE link_resolution_request SET image_embedding_id = NULL
           WHERE image_embedding_id IN (${list(unusedIds)})
        `);
        const gone = await tx.execute(sql`
          DELETE FROM embedding WHERE id IN (${list(unusedIds)})
        `);
        total.embeddings += gone.rowCount ?? 0;
      }
      return candidates.rows.length;
    });
    if (picked < BATCH) return total;
  }
}

/** Silme akışını ve diğer saklama işlerini bozmaz; kalan satır gece süpürmesinde yeniden denenir. */
export async function purgeChatImageDerivativesSafely(
  db: Database,
  conversationIds?: readonly string[],
): Promise<ChatDerivativePurgeResult & { failed: string | null }> {
  try {
    return { ...(await purgeChatImageDerivatives(db, conversationIds)), failed: null };
  } catch (error) {
    const code =
      (error as { cause?: { code?: string } })?.cause?.code ??
      (error as { code?: string })?.code ??
      "error";
    console.warn(
      "[sohbet] derivative purge failed",
      error instanceof Error ? error.name : "unknown",
      code,
    );
    return { uploads: 0, embeddings: 0, failed: /^[0-9A-Z]{5}$/.test(code) ? code : "error" };
  }
}
