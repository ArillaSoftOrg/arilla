import type { Database } from "@arilla/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import { getPriceDropList, getPriceDropOverview } from "./price-drops.ts";

describe("price drop queries (real Postgres)", () => {
  let db: Database;
  const suffix = `pd-${Date.now()}`;
  const ids = { merchant: 0, products: [] as number[] };

  const slugsOf = (list: readonly { slug: string }[]) =>
    list.map((item) => item.slug).filter((slug) => slug.startsWith(suffix));

  let add: (name: string, currency: string, hoursAgo: number, method?: string) => Promise<void>;

  beforeAll(async () => {
    db = getTestDb();
    await withOwnerClient(async (client) => {
      const merchant = await client.query(
        `INSERT INTO merchant (slug, name, domain, source_type, is_active)
         VALUES ($1::text, $1::text, $1::text || '.invalid', 'user_discovered', TRUE) RETURNING id`,
        [suffix],
      );
      ids.merchant = Number(merchant.rows[0].id);
      const insert = async (
        client_: typeof client,
        name: string,
        currency: string,
        verifiedHoursAgo: number,
        method = "previous",
      ) => {
        const product = await client_.query(
          `INSERT INTO product (slug, title, publication_state)
           VALUES ($1::text, $1::text, 'published') RETURNING id`,
          [`${suffix}-${name}`],
        );
        const productId = Number(product.rows[0].id);
        ids.products.push(productId);
        const offer = await client_.query(
          `INSERT INTO offer
             (merchant_id, product_id, external_id, url, title_raw, current_price, currency)
           VALUES ($1, $2, $3, 'https://example.invalid/x', $3, 8000, $4) RETURNING id`,
          [ids.merchant, productId, name, currency],
        );
        await client_.query(
          `INSERT INTO price_drop (offer_id, product_id, merchant_id, category_key, currency,
              current_price, reference_price, savings, drop_bp, method, dropped_at, verified_at,
              spark, computed_at)
           VALUES ($1, $2, $3, 'elektronik', $4, 8000, 10000, 2000, 2000, $6,
              now() - interval '2 hours', now() - make_interval(hours => $5),
              '[["2026-12-20", 10000], ["2026-12-30", 8000]]', now())`,
          [offer.rows[0].id, productId, ids.merchant, currency, verifiedHoursAgo, method],
        );
      };
      add = (name, currency, hoursAgo, method) =>
        withOwnerClient((c) => insert(c, name, currency, hoursAgo, method));
      await insert(client, "fresh", "TRY", 1);
      await insert(client, "stale", "TRY", 30);
      await insert(client, "abroad", "USD", 1);
    });
  });

  afterAll(async () => {
    await withOwnerClient(async (client) => {
      await client.query("DELETE FROM offer WHERE merchant_id = $1", [ids.merchant]);
      await client.query("DELETE FROM product WHERE id = ANY($1)", [ids.products]);
      await client.query("DELETE FROM merchant WHERE id = $1", [ids.merchant]);
    });
  });

  it("keeps foreign offers out of the TL sections and drops stale rows", async () => {
    const overview = await getPriceDropOverview(db);
    const electronics = overview.sections.find((section) => section.key === "elektronik");

    expect(slugsOf(electronics?.items ?? [])).toEqual([`${suffix}-fresh`]);
    expect(slugsOf(overview.today)).toEqual([`${suffix}-fresh`]);
    expect(slugsOf(overview.foreign?.items ?? [])).toEqual([`${suffix}-abroad`]);
    expect(electronics?.items[0]?.spark).toEqual([10000, 8000]);
  });

  it("applies filters to the list but not to the facet options", async () => {
    const all = await getPriceDropList(db, { scope: "elektronik", merchantId: ids.merchant });
    const none = await getPriceDropList(db, {
      scope: "elektronik",
      merchantId: ids.merchant,
      minDropPercent: 50,
    });

    expect(all.total).toBe(1);
    expect(all.items[0]?.dropPercent).toBe(20);
    expect(none.items).toEqual([]);
    expect(none.merchants.map((facet) => facet.id)).toContain(ids.merchant);
  });

  it("keeps market rows for seven days and marks their method", async () => {
    await add("market-old", "TRY", 6 * 24, "market");
    await add("market-expired", "TRY", 8 * 24, "market");
    const list = await getPriceDropList(db, { scope: "elektronik", merchantId: ids.merchant });

    expect(slugsOf(list.items).sort()).toEqual([`${suffix}-fresh`, `${suffix}-market-old`]);
    expect(list.items.find((i) => i.slug === `${suffix}-market-old`)?.method).toBe("market");
  });
});
