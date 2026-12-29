/**
 * Fotograf aramasinda gorsel benzerlik sirasi (karar 0340). Metin aramasinin adaylari, katalogda
 * ONCEDEN uretilmis (toplu is) gorsel vektorleriyle karsilastirilir; aday eklenmez ya da cikarilmaz.
 * Kullanici fotografinin vektoru `EmbeddingService` arkasinda, gorsel hash'iyle cache'li uretilir ve
 * `api_usage`'a yazilir (CLAUDE.md kural 1 ve 9). Her hatada metin sirasi aynen kalir.
 */
import type { Database } from "@arilla/db";
import { sql } from "drizzle-orm";
import {
  type EmbeddingClient,
  getEmbeddingClient,
  JinaEmbeddingClient,
} from "../embedding/client.ts";
import { embedUploadedImage } from "../embedding/embed-uploaded-image.ts";
import type { SearchIntent } from "./contract.ts";
import { titleMatchesExact } from "./image-identity.ts";
import type { IntentSearchResult } from "./search-adapter.ts";

type Env = Readonly<Record<string, string | undefined>>;

/** Fotograf yeni bir alici (Jina) icin yurt disina gider: hukuk onayi ayri bayraktir. */
export function isChatImageRerankEnabled(env: Env = process.env): boolean {
  return (
    env.CHAT_IMAGE_RERANK?.trim().toLowerCase() === "on" &&
    env.CHAT_IMAGE_RERANK_LEGAL_APPROVED?.trim().toLowerCase() === "true"
  );
}

export const IMAGE_RERANK_DAILY_LIMIT = 300;
/** Bu benzerligin altindaki aday "gorsel olarak benzer" sayilmaz, yeri degismez. */
export const IMAGE_RERANK_MIN_SIMILARITY = 0.75;

function numberFrom(raw: string | undefined, fallback: number): number {
  const value = Number(raw?.trim() || Number.NaN);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

/**
 * Saf: once tam urun kademesi (0339), sonra esigi gecenler benzerlik sirasiyla, sonra kalanlar
 * eski sirasiyla. Vektoru olmayan urun cezalandirilmaz, yalnizca one alinmaz.
 */
export function orderBySimilarity<T extends { productId: number; title: string }>(
  items: readonly T[],
  similarity: ReadonlyMap<number, number>,
  minSimilarity: number,
  exactQuery?: string,
): T[] {
  const rank = items.map((item, index) => {
    const score = similarity.get(item.productId) ?? 0;
    return {
      item,
      index,
      exact: exactQuery !== undefined && titleMatchesExact(item.title, exactQuery) ? 0 : 1,
      score: score >= minSimilarity ? score : 0,
    };
  });
  rank.sort((a, b) => a.exact - b.exact || b.score - a.score || a.index - b.index);
  return rank.map((entry) => entry.item);
}

/** Istek yolunda kullanici bekler: tek kisa deneme. */
function rerankClient(env: Env): EmbeddingClient {
  const key = env.JINA_API_KEY?.trim();
  return key
    ? new JinaEmbeddingClient(key, { attemptTimeoutMs: 5_000, totalTimeoutMs: 6_000 })
    : getEmbeddingClient(env);
}

export interface ImageRerankInput {
  turnId: string;
  intent: SearchIntent;
  result: IntentSearchResult;
}

export async function rerankByImage(
  db: Database,
  input: ImageRerankInput,
  deps: { env?: Env; client?: EmbeddingClient } = {},
): Promise<IntentSearchResult> {
  const env = deps.env ?? process.env;
  const { result } = input;
  if (!isChatImageRerankEnabled(env) || result.outcome.items.length < 2) return result;
  try {
    // Turun istegi fotografli mi? Secenek/atla cevaplari istegi degistirmez.
    const owner = await db.execute<{
      conversation_id: string;
      user_id: string;
      attachment_id: string | null;
    }>(sql`
      SELECT c.id AS conversation_id, c.user_id, m.payload->>'attachmentId' AS attachment_id
        FROM chat_turn t
        JOIN conversation c ON c.id = t.conversation_id
        JOIN chat_message m ON m.conversation_id = c.id AND m.role = 'user'
             AND m.kind = 'text' AND m.seq <= t.user_message_seq
       WHERE t.id = ${input.turnId}::uuid
       ORDER BY m.seq DESC LIMIT 1`);
    const turn = owner.rows[0];
    if (!turn?.attachment_id) return result;

    const client = deps.client ?? rerankClient(env);
    const ids = sql.join(
      result.outcome.items.map((item) => sql`${item.productId}`),
      sql`, `,
    );
    const vectors = sql`
      FROM offer o
      JOIN embedding e ON e.target_type = 'offer' AND e.target_id = o.id AND e.kind = 'image'
           AND e.model_version = ${client.modelVersion}
     WHERE o.product_id IN (${ids}) AND o.is_active`;
    // Adaylarda hic vektor yoksa fotograf saglayiciya HIC gitmez.
    const covered = await db.execute(sql`SELECT 1 ${vectors} LIMIT 1`);
    if (covered.rows.length === 0) return result;

    const limit = numberFrom(env.CHAT_IMAGE_RERANK_DAILY_LIMIT, IMAGE_RERANK_DAILY_LIMIT);
    const used = await db.execute<{ n: string }>(sql`
      SELECT count(*) AS n FROM api_usage
       WHERE operation = 'visual_search' AND NOT cache_hit
         AND created_at >= date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`);
    if (Number(used.rows[0]?.n ?? 0) >= limit) return result;

    const attachment = await db.execute<{ mime_type: string; data: Buffer }>(sql`
      SELECT mime_type, data FROM chat_attachment
       WHERE id = ${turn.attachment_id}::uuid AND user_id = ${Number(turn.user_id)}`);
    const file = attachment.rows[0];
    if (!file) return result;

    const embedded = await embedUploadedImage(
      db,
      {
        bytes: file.data,
        mimeType: file.mime_type,
        sessionId: `chat:${turn.conversation_id}`,
        userId: Number(turn.user_id),
      },
      client,
    );
    const query = `[${embedded.vector.join(",")}]`;
    const scores = await db.execute<{ product_id: string; similarity: number }>(sql`
      SELECT o.product_id, max(1 - (e.vector <=> ${query}::vector)) AS similarity
      ${vectors}
      GROUP BY o.product_id`);
    const similarity = new Map(
      scores.rows.map((row) => [Number(row.product_id), Number(row.similarity)]),
    );
    const items = orderBySimilarity(
      result.outcome.items,
      similarity,
      numberFrom(env.CHAT_IMAGE_RERANK_MIN_SIMILARITY, IMAGE_RERANK_MIN_SIMILARITY),
      input.intent.exactQuery,
    );
    return { ...result, outcome: { ...result.outcome, items } };
  } catch (error) {
    // Gorsel, vektor ya da saglayici yaniti loglanmaz.
    console.error("[sohbet] image rerank failed", error instanceof Error ? error.name : "unknown");
    return result;
  }
}
