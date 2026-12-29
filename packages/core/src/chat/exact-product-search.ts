/**
 * Fotografta taninan urunun katalogdaki kayitlari (karar 0340): basligi urun adinin TUM sozcuklerini
 * tasiyan urunler. Genel arama hatti ayni is icin uretimde 8 saniyeyi asiyordu; burada yalniz baslik
 * trigram indeksi (`product_title_fold_try_trgm`) okunur, kartlar mevcut yukleyiciyle ve ayni kesin
 * suzgeclerle gelir. Model cagrisi yok.
 */
import type { Database } from "@arilla/db";
import { sql } from "drizzle-orm";
import { mentionsAccessoryWord } from "../search/product-title-guard.ts";
import type { SearchResultItem } from "../search/result-types.ts";
import { accessoryGuardFor } from "../search/rules/guard.ts";
import { titleHead } from "../search/rules/title-head.ts";
import { cardsForProducts } from "../search/search.ts";
import { looksLikeAccessory } from "../search/semantic/accessory-guard.ts";
import { foldedTitleExpr } from "../search/text-match.ts";
import type { QueryFilters } from "../search/types.ts";
import { identityWords, orderByQueryWords, titleMatchesExact } from "./image-identity.ts";

export const EXACT_SEARCH_TIMEOUT_MS = 3_000;
/** Yalniz kimlik + baslik okunur; aksesuarlar elendikten sonra da ana urun kalsin diye genis. */
const TITLE_POOL = 1_500;
const CARD_POOL = 60;

export async function findExactProducts(
  db: Database,
  exactQuery: string,
  options: { rankQuery: string; filters: QueryFilters; timeoutMs?: number },
): Promise<SearchResultItem[]> {
  const wanted = identityWords(exactQuery);
  if (wanted.length < 2) return [];
  const title = foldedTitleExpr(sql.raw("p.title"));
  // Sozcukler yalniz [a-z0-9] tasir: desende kacis gerekmez.
  const gates = wanted.map(
    (word) => sql`${title} LIKE ${`%${word}%`} AND ${title} ~ ${`\\m${word}\\M`}`,
  );
  const hits = identityWords(options.rankQuery).map(
    (word) => sql`(${title} LIKE ${`%${word}%`})::int`,
  );
  const score = hits.length > 0 ? sql.join(hits, sql` + `) : sql`0::int`;
  const timeoutMs = Math.max(1, Math.floor(options.timeoutMs ?? EXACT_SEARCH_TIMEOUT_MS));
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT set_config('statement_timeout', ${String(timeoutMs)}, true)`);
    const rows = await tx.execute<{ id: string; title: string }>(sql`
      SELECT c.id::text AS id, c.title FROM (
        SELECT p.id, p.title, p.offer_count, p.in_stock_count, ${score} AS hits
        FROM product p
        WHERE p.publication_state = 'published' AND p.offer_count > 0
          AND ${sql.join(gates, sql` AND `)}
      ) c
      ORDER BY c.hits DESC, (c.in_stock_count > 0) DESC, c.offer_count DESC, c.id
      LIMIT ${TITLE_POOL}
    `);
    const guard = accessoryGuardFor(exactQuery);
    // "Kilif hediyeli" telefon ana urundur (`titleHead` kutu icerigini atar).
    const named = (value: string) =>
      looksLikeAccessory(value) || mentionsAccessoryWord(titleHead(value));
    // Fotograftaki urunun kendisi aksesuarsa (kilif) eleme yapilmaz.
    const wantsAccessory = named(exactQuery);
    const accessory = (value: string) =>
      !wantsAccessory && (named(value) || (guard.guard && guard.isAccessoryTitle(value)));
    const matched = rows.rows.filter(
      (row) => titleMatchesExact(row.title, exactQuery) && !accessory(row.title),
    );
    return cardsForProducts(
      tx as unknown as Database,
      orderByQueryWords(matched, options.rankQuery)
        .slice(0, CARD_POOL)
        .map((row) => Number(row.id)),
      options.filters,
    );
  });
}
