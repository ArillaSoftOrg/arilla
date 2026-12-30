import type { Database } from "@arilla/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import { getPublicTrendsPage } from "./get-trends.ts";
import { legacyClassification } from "./public-taxonomy.ts";

const PREFIX = "test-taxo-it";
const ON = { TRENDS_TERM_READ: "on" } as const;
const OFF = {} as const;

describe("/trendler okuma yolu: ilişkilerden okuma (karar 0317, F3)", () => {
  let db: Database;
  const t: Record<string, number> = {};
  const term: Record<string, number> = {};
  const products: number[] = [];

  async function cleanup() {
    await withOwnerClient(async (c) => {
      await c.query("DELETE FROM trend WHERE slug LIKE $1", [`${PREFIX}%`]);
      await c.query("DELETE FROM product WHERE slug LIKE $1", [`${PREFIX}%`]);
      await c.query("DELETE FROM trend_term WHERE slug LIKE $1", [`${PREFIX}%`]);
    });
  }

  async function mkTrend(key: string, o: { category?: string; type?: string; order: number }) {
    await withOwnerClient(async (c) => {
      const r = await c.query(
        `INSERT INTO trend (slug, title, description, category, status, trend_type, sort_order)
         VALUES ($1, $2, 'Açıklama.', $3, 'published', $4, $5) RETURNING id`,
        [`${PREFIX}-${key}`, `Trend ${key}`, o.category ?? "genel", o.type ?? "evergreen", o.order],
      );
      const id = Number(r.rows[0].id);
      t[key] = id;
      for (const [i, p] of products.entries()) {
        await c.query(
          "INSERT INTO trend_product (trend_id, product_id, sort_order) VALUES ($1,$2,$3)",
          [id, p, i],
        );
      }
    });
  }

  async function mkTerm(
    key: string,
    kind: "category" | "theme",
    order: number,
    o: { rank?: number; visible?: boolean; description?: string } = {},
  ) {
    await withOwnerClient(async (c) => {
      const r = await c.query(
        `INSERT INTO trend_term (kind, slug, label, sort_order, dedupe_rank, is_visible, description)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
        [
          kind,
          `${PREFIX}-${key}`,
          `Etiket ${key}`,
          order,
          o.rank ?? 100,
          o.visible ?? true,
          o.description ?? null,
        ],
      );
      term[key] = Number(r.rows[0].id);
    });
  }

  async function setLinks(trendKey: string, links: [string, "primary" | "secondary" | "member"][]) {
    await withOwnerClient(async (c) => {
      await c.query("DELETE FROM trend_term_link WHERE trend_id = $1", [t[trendKey]]);
      for (const [i, [termKey, role]] of links.entries()) {
        const kind = role === "member" ? "theme" : "category";
        await c.query(
          "INSERT INTO trend_term_link (trend_id, term_id, kind, role, sort_order, source) VALUES ($1,$2,$3,$4,$5,'editor')",
          [t[trendKey], term[termKey], kind, role, i],
        );
      }
    });
  }

  beforeAll(async () => {
    db = getTestDb();
    await cleanup();
    await withOwnerClient(async (c) => {
      const b = await c.query(
        "INSERT INTO brand (slug, name, name_norm) VALUES ($1,'M','m') RETURNING id",
        [`${PREFIX}-b`],
      );
      for (let i = 0; i < 4; i++) {
        const r = await c.query(
          `INSERT INTO product (slug, title, brand_id, primary_image_url, min_price, in_stock_count, offer_count)
           VALUES ($1,$2,$3,$4,$5,1,2) RETURNING id`,
          [
            `${PREFIX}-p${i}`,
            `Ürün ${i}`,
            b.rows[0].id,
            `https://img.test.example/${PREFIX}/${i}.jpg`,
            10_000 + i,
          ],
        );
        products.push(Number(r.rows[0].id));
      }
    });
    await mkTerm("cat-a", "category", 9001);
    await mkTerm("cat-b", "category", 9002);
    await mkTerm("cat-hidden", "category", 9003, { visible: false });
    await mkTerm("th-low", "theme", 9001, { rank: 100, description: "DB açıklaması." });
    await mkTerm("th-high", "theme", 9002, { rank: 5 });
    // Eski yazma yolu (tetikleyici ilişkileri doldurur): eşdeğerlik karşılaştırması için.
    await mkTrend("legacy-moda", { category: "moda", order: 9001 });
    await mkTrend("legacy-ogr", { category: "ogrenci", type: "seasonal", order: 9002 });
    await mkTrend("legacy-genel", { category: "genel", order: 9003 });
    await mkTrend("legacy-sezon", { category: "genel", type: "campaign", order: 9004 });
    // Yeni model: çoklu kategori, gizli terim, bilinçli kategorisiz.
    await mkTrend("multi", { category: "genel", order: 9005 });
    await mkTrend("hidden", { category: "moda", order: 9006 });
    await mkTrend("orphan", { category: "moda", order: 9007 });
    await setLinks("multi", [
      ["cat-a", "primary"],
      ["cat-b", "secondary"],
      ["th-low", "member"],
      ["th-high", "member"],
    ]);
    await setLinks("hidden", [
      ["cat-hidden", "primary"],
      ["cat-b", "secondary"],
    ]);
    await setLinks("orphan", []); // eski category = moda olsa da bilinçli kategorisiz
  });

  afterAll(async () => {
    await cleanup();
  });

  it("eşdeğerlik: bayrak açık/kapalı sayfa verisi aynı koleksiyonlar, aynı sıra, aynı sayılar", async () => {
    const off = await getPublicTrendsPage(db, new Date(), OFF);
    const on = await getPublicTrendsPage(db, new Date(), ON);
    expect(off.source).toBe("legacy");
    expect(on.source).toBe("terms");
    const strip = (list: typeof on.trends) => list.map(({ classification: _c, ...rest }) => rest);
    expect(strip(on.trends)).toEqual(strip(off.trends));
  });

  it("eski sütunlardan doldurulmuş koleksiyonlar: ilişki üyeliği eski türetmeyle aynı (görünür terimlerde)", async () => {
    const on = await getPublicTrendsPage(db, new Date(), ON);
    const visibleCats = new Set(on.taxonomy.categories.map((x) => x.slug));
    for (const key of ["legacy-moda", "legacy-ogr", "legacy-genel", "legacy-sezon"]) {
      const row = on.trends.find((x) => x.slug === `${PREFIX}-${key}`);
      const legacy = legacyClassification({
        category: key === "legacy-moda" ? "moda" : key === "legacy-ogr" ? "ogrenci" : "genel",
        trendType:
          key === "legacy-ogr" || key === "legacy-sezon"
            ? key === "legacy-ogr"
              ? "seasonal"
              : "campaign"
            : "evergreen",
      });
      expect(row?.classification?.themes).toEqual(legacy.themes);
      expect(row?.classification?.primary).toBe(legacy.primary);
      if (legacy.primary) expect(visibleCats.has(legacy.primary)).toBe(true);
    }
  });

  it("çoklu kategori: ana + ikincil üyelik ve tema üyelikleri sort_order sırasında", async () => {
    const on = await getPublicTrendsPage(db, new Date(), ON);
    const multi = on.trends.find((x) => x.slug === `${PREFIX}-multi`);
    expect(multi?.classification).toEqual({
      primary: `${PREFIX}-cat-a`,
      secondary: [`${PREFIX}-cat-b`],
      themes: [`${PREFIX}-th-low`, `${PREFIX}-th-high`],
    });
    const themes = on.taxonomy.themes.filter((x) => x.slug.startsWith(PREFIX));
    expect(themes.map((x) => [x.slug, x.dedupeRank])).toEqual([
      [`${PREFIX}-th-low`, 100],
      [`${PREFIX}-th-high`, 5],
    ]);
  });

  it("gizli terim: taksonomide ve üyelikte yok; gizli ana kategorideki koleksiyonun ikincili korunur", async () => {
    const on = await getPublicTrendsPage(db, new Date(), ON);
    expect(on.taxonomy.categories.some((x) => x.slug === `${PREFIX}-cat-hidden`)).toBe(false);
    const hidden = on.trends.find((x) => x.slug === `${PREFIX}-hidden`);
    expect(hidden?.classification).toEqual({
      primary: null,
      secondary: [`${PREFIX}-cat-b`],
      themes: [],
    });
    expect(JSON.stringify(on)).not.toContain(`${PREFIX}-cat-hidden`);
  });

  it("bilinçli kategorisiz: eski category = moda olsa da ilişkiler boşsa üyelik boş (fallback yok), koleksiyon listede", async () => {
    const on = await getPublicTrendsPage(db, new Date(), ON);
    const orphan = on.trends.find((x) => x.slug === `${PREFIX}-orphan`);
    expect(orphan?.classification).toEqual({ primary: null, secondary: [], themes: [] });
    // eski yol (bayrak kapalı) ise sütundan türetir: fark yalnız bu bilinçli durumda beklenir
    const off = await getPublicTrendsPage(db, new Date(), OFF);
    expect(off.trends.find((x) => x.slug === `${PREFIX}-orphan`)?.classification?.primary).toBe(
      "moda-aksesuar",
    );
  });

  it("tema açıklaması DB'den gelir (slug'a bağlı sabit metin yok); yoksa null; kategoride hep null; bayrak kapalı eski metin", async () => {
    const on = await getPublicTrendsPage(db, new Date(), ON);
    const bySlug = (slug: string) => on.taxonomy.themes.find((x) => x.slug === slug);
    expect(bySlug(`${PREFIX}-th-low`)?.description).toBe("DB açıklaması.");
    expect(bySlug(`${PREFIX}-th-high`)?.description).toBeNull();
    expect(bySlug("sezonluk")?.description).toBe("Mevsime ve döneme göre seçilmiş koleksiyonlar."); // 0155 verisi
    for (const category of on.taxonomy.categories) expect(category.description).toBeNull();
    const off = await getPublicTrendsPage(db, new Date(), OFF);
    expect(off.taxonomy.themes.map((x) => [x.slug, x.description])).toEqual([
      ["sezonluk", "Mevsime ve döneme göre seçilmiş koleksiyonlar."],
      ["ogrenci", "Kampüse, yurda ve yeni döneme hazırlık."],
    ]);
  });

  it("sabit sorgu sayısı: trend sayısından bağımsız (N+1 yok)", async () => {
    const spy = vi.spyOn(db, "execute");
    await getPublicTrendsPage(db, new Date(), ON);
    const many = spy.mock.calls.length;
    spy.mockClear();
    await withOwnerClient((c) =>
      c.query("UPDATE trend SET status = 'draft' WHERE slug LIKE $1 AND slug NOT LIKE $2", [
        `${PREFIX}%`,
        `${PREFIX}-multi`,
      ]),
    );
    await getPublicTrendsPage(db, new Date(), ON);
    const few = spy.mock.calls.length;
    spy.mockRestore();
    await withOwnerClient((c) =>
      c.query("UPDATE trend SET status = 'published' WHERE slug LIKE $1", [`${PREFIX}%`]),
    );
    expect(many).toBe(few);
    expect(many).toBeLessThanOrEqual(5); // vitrinler tek sorgu (karar 0358)
  });
});
