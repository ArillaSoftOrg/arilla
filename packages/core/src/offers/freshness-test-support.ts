/**
 * Karar 0227: ön hesap tablolarını (`offer_price_unverified`, `product_price_unverified`) karar
 * 0156'nın REFERANS kuralından (`offerVerifiedByRuleSql`) doldurur. Üretimde bu işi Python gece işi
 * (`python -m feeds unverified-refresh`) yapar; entegrasyon testleri veri kurduktan ya da değiştirdikten
 * sonra bunu çağırır. Üretim kodu ÇAĞIRMAZ.
 *
 * Eşzamanlı test dosyalarında güvenli: tek işlemde tamamen yeniden kurar, eklemeler çakışmada
 * sessizce atlanır; kural deterministik olduğu için sonuç aynıdır.
 */
import { PgDialect } from "drizzle-orm/pg-core";
import { offerVerifiedByRuleSql } from "./freshness.ts";

interface QueryClient {
  query: (text: string, params?: unknown[]) => Promise<unknown>;
}

const dialect = new PgDialect();
const ruleVerified = (alias: string): string =>
  dialect.sqlToQuery(offerVerifiedByRuleSql(alias)).sql;

export async function rebuildPriceUnverifiedFromRule(client: QueryClient): Promise<void> {
  await client.query("BEGIN");
  try {
    await client.query("DELETE FROM product_price_unverified");
    await client.query("DELETE FROM offer_price_unverified");
    await client.query(
      `INSERT INTO offer_price_unverified (offer_id, product_id, reason)
       SELECT o.id, o.product_id, 'offer_missing'
         FROM offer o
        WHERE EXISTS (SELECT 1 FROM feed_source_offer m WHERE m.offer_id = o.id)
          AND NOT ${ruleVerified("o")}
       ON CONFLICT (offer_id) DO NOTHING`,
    );
    await client.query(
      `INSERT INTO product_price_unverified (product_id)
       SELECT DISTINCT u.product_id
         FROM offer_price_unverified u
        WHERE u.product_id IS NOT NULL
          AND EXISTS (SELECT 1 FROM offer a WHERE a.product_id = u.product_id AND a.is_active)
          AND NOT EXISTS (
              SELECT 1 FROM offer v
               WHERE v.product_id = u.product_id AND v.is_active
                 AND NOT EXISTS (SELECT 1 FROM offer_price_unverified w WHERE w.offer_id = v.id))
       ON CONFLICT (product_id) DO NOTHING`,
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}
