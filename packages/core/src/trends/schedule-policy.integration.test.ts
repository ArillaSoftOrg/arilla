import type { Database } from "@arilla/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import {
  getPublicTrends,
  getPublicTrendsPage,
  getTrendBySlug,
  listSitemapTrends,
} from "./get-trends.ts";

/**
 * Takvim politikasi (karar 0319) okuma katmaninda: bayrak kapaliyken eski davranis aynen korunur;
 * `TRENDS_SCHEDULE_POLICY=on` iken yaklasan/biten koleksiyon listelerden cikar, dogrudan URL her
 * fazda 200 doner (indeks bilgisiyle), sitemap indekslenebilir olanlari icerir. Gercek Postgres.
 */
const PREFIX = "test-schedule-trend";
const NOW = new Date("2026-12-19T12:00:00Z");
const OFF = {};
const ON = { TRENDS_SCHEDULE_POLICY: "on" };

const CASES: Record<
  string,
  { type: string; from: string | null; until: string | null; featured?: boolean }
> = {
  kalici: { type: "evergreen", from: null, until: null },
  "kalici-pencereli": { type: "evergreen", from: "2026-01-01Z", until: "2026-02-01Z" },
  sezonda: { type: "seasonal", from: "2026-12-01Z", until: "2027-03-01Z" },
  "sezonda-one-cikan": {
    type: "seasonal",
    from: "2026-12-01Z",
    until: "2027-03-01Z",
    featured: true,
  },
  takvimsiz: { type: "seasonal", from: null, until: null },
  yaklasan: { type: "seasonal", from: "2027-04-15Z", until: "2027-09-30Z" },
  "yaklasan-kampanya": { type: "campaign", from: "2027-01-01Z", until: "2027-01-10Z" },
  "biten-sezonluk": { type: "seasonal", from: "2026-08-15Z", until: "2026-10-31Z" },
  "biten-one-cikan": {
    type: "seasonal",
    from: "2026-10-01Z",
    until: "2026-12-15Z",
    featured: true,
  },
  "biten-kampanya": { type: "campaign", from: "2026-10-20Z", until: "2026-11-12Z" },
};

describe("trend takvim politikasi - integration (real Postgres)", () => {
  let db: Database;

  async function cleanup(): Promise<void> {
    await withOwnerClient(async (client) => {
      await client.query("DELETE FROM trend WHERE slug LIKE $1", [`${PREFIX}%`]);
      await client.query("DELETE FROM product WHERE slug LIKE $1", [`${PREFIX}%`]);
    });
  }

  const mine = (slugs: string[]) =>
    slugs.filter((slug) => slug.startsWith(PREFIX)).map((slug) => slug.slice(PREFIX.length + 1));

  beforeAll(async () => {
    db = getTestDb();
    await cleanup();
    await withOwnerClient(async (client) => {
      const products: number[] = [];
      for (let i = 0; i < 4; i++) {
        const row = await client.query(
          `INSERT INTO product (slug, title, primary_image_url, min_price, in_stock_count, offer_count)
           VALUES ($1, $2, $3, 10000, 1, 1) RETURNING id`,
          [`${PREFIX}-p${i}`, `Ürün ${i}`, `https://img.test.example/${PREFIX}/p${i}.jpg`],
        );
        products.push(Number(row.rows[0].id));
      }
      let order = 9000;
      for (const [key, c] of Object.entries(CASES)) {
        const row = await client.query(
          `INSERT INTO trend (slug, title, description, category, status, trend_type, featured, sort_order, active_from, active_until)
           VALUES ($1, $2, 'Açıklama.', 'moda', 'published', $3, $4, $5, $6, $7) RETURNING id`,
          [
            `${PREFIX}-${key}`,
            `Trend ${key}`,
            c.type,
            c.featured ?? false,
            order++,
            c.from,
            c.until,
          ],
        );
        for (const [index, productId] of products.entries()) {
          await client.query(
            "INSERT INTO trend_product (trend_id, product_id, sort_order) VALUES ($1, $2, $3)",
            [Number(row.rows[0].id), productId, index],
          );
        }
      }
    });
  });

  afterAll(cleanup);

  it("bayrak kapali: tum koleksiyonlar listelenir ve sitemap'te (eski davranis)", async () => {
    const all = Object.keys(CASES).sort();
    expect(mine((await getPublicTrends(db, NOW, OFF)).map((t) => t.slug)).sort()).toEqual(all);
    expect(mine((await listSitemapTrends(db, NOW, OFF)).map((t) => t.slug)).sort()).toEqual(all);
    const detail = await getTrendBySlug(db, `${PREFIX}-yaklasan`, NOW, OFF);
    expect(detail?.trend.indexable).toBe(true);
    expect(detail?.trend.phase).toBe("upcoming");
  });

  it("bayrak acik: listede yalniz kalici, sezonda ve takvimsiz", async () => {
    const slugs = mine((await getPublicTrends(db, NOW, ON)).map((t) => t.slug)).sort();
    expect(slugs).toEqual([
      "kalici",
      "kalici-pencereli",
      "sezonda",
      "sezonda-one-cikan",
      "takvimsiz",
    ]);
  });

  it("bayrak acik: One Cikanlar/kategori/tema modeli beslenen sayfa verisinde sezon disi one cikan yok", async () => {
    const page = await getPublicTrendsPage(db, NOW, { ...ON });
    const featured = page.trends.filter((t) => t.featured && t.slug.startsWith(PREFIX));
    expect(featured.map((t) => t.slug)).toEqual([`${PREFIX}-sezonda-one-cikan`]);
  });

  it("featured bayragi veritabaninda silinmez", async () => {
    const row = await withOwnerClient((client) =>
      client.query("SELECT featured FROM trend WHERE slug = $1", [`${PREFIX}-biten-one-cikan`]),
    );
    expect(row.rows[0].featured).toBe(true);
  });

  it("bayrak acik: sitemap yaklasan ve biten kampanyayi disarida, biten sezonluku iceride tutar", async () => {
    const slugs = mine((await listSitemapTrends(db, NOW, ON)).map((t) => t.slug)).sort();
    expect(slugs).toEqual([
      "biten-one-cikan",
      "biten-sezonluk",
      "kalici",
      "kalici-pencereli",
      "sezonda",
      "sezonda-one-cikan",
      "takvimsiz",
    ]);
  });

  it("bayrak acik: dogrudan URL her fazda 200; yalniz yaklasan ve biten kampanya noindex", async () => {
    const expected: Record<string, boolean> = {
      kalici: true,
      "kalici-pencereli": true,
      sezonda: true,
      takvimsiz: true,
      yaklasan: false,
      "yaklasan-kampanya": false,
      "biten-sezonluk": true,
      "biten-kampanya": false,
    };
    for (const [key, indexable] of Object.entries(expected)) {
      const detail = await getTrendBySlug(db, `${PREFIX}-${key}`, NOW, ON);
      expect(detail, key).not.toBeNull();
      expect(detail?.trend.indexable, key).toBe(indexable);
    }
  });

  it("sinir ani: bitis ani sezon disi, bitisten 1 ms once listede", async () => {
    const until = new Date("2027-03-01T00:00:00Z");
    const before = await getPublicTrends(db, new Date(until.getTime() - 1), ON);
    const at = await getPublicTrends(db, until, ON);
    expect(mine(before.map((t) => t.slug))).toContain("sezonda");
    expect(mine(at.map((t) => t.slug))).not.toContain("sezonda");
  });
});
