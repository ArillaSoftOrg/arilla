/**
 * Karar 0351: `typeFitSql` ile `typeFit` ayni karari vermeli. SQL'in elediginin tamami JS'te `wrong`,
 * SQL'in one koydugu her sey JS'te en azindan elenebilir/uygun olmali; aksi halde toplam ve sayfa kayar.
 */
import type { Database } from "@arilla/db";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { emptyIntent } from "../chat/intent.ts";
import { searchByIntent } from "../chat/search-adapter.ts";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import { invalidateLexiconCache } from "./lexicon-cache.ts";
import { buildTaxonomy, typeFit, typeFitSql, typeProfile } from "./type-fit.ts";
import { resetTaxonomyCache } from "./type-fit-profile.ts";

const taxonomy = buildTaxonomy(
  [
    { path: "moda", name: "Moda" },
    { path: "moda/kaban", name: "Kaban & Mont" },
    { path: "moda/elbise", name: "Elbise" },
    { path: "hobi", name: "Hobi" },
    { path: "hobi/kumas", name: "Kumaş" },
    { path: "oyuncak", name: "Oyuncak" },
    { path: "ev", name: "Ev" },
    { path: "ev/raf", name: "Raf" },
  ],
  [
    { kind: "synonym", surface: "kaban", normalized: "ceket", weight: 1 },
    { kind: "synonym", surface: "coat", normalized: "ceket", weight: 1 },
    { kind: "synonym", surface: "elbise", normalized: "elbise", weight: 1 },
    { kind: "synonym", surface: "dress", normalized: "elbise", weight: 1 },
    { kind: "synonym", surface: "kumaş", normalized: "kumas", weight: 1 },
    { kind: "synonym", surface: "fabric", normalized: "kumas", weight: 1 },
  ],
);

const TITLES = [
  "Kadın Gri Kabanı",
  "Women Wool Coats",
  "Tweed Fabric For Coat",
  "Fabric for Women Winter Coat",
  "Kaban için Askı",
  "Bag with Coat",
  "Dress-up Cotton Doll",
  "Dress Up Doll",
  "Coat-Dress",
  "Yün Kumaş",
  "Şık ÜRÜN (40%) {a}",
  "Coatrack Stand",
  "Kabanlar",
  "Yün Kabanlık",
  "Elbiseli Bebek",
  "Raftaki Kitap",
  "Rafting Botu",
  "Warm Pet Coat for Small Dogs",
  "Evcil Hayvan Köpek Giysileri Kaban",
  "Sıcak Köpek Montu Kaban",
  "Waterproof Coat for Cats and Dogs",
  "Kedi Baskılı Kadın Kaban",
];
const PATHS = [null, "moda", "moda/kaban", "moda/elbise", "hobi/kumas", "oyuncak"];

describe("typeFitSql", () => {
  let db: Database;
  beforeAll(() => {
    db = getTestDb();
  });

  it.each(["gri kaban", "pamuk elbise", "yün kumaş", "ahşap raf"])(
    "JS karariyla celismez: %s",
    async (text) => {
      const profile = typeProfile({ text }, taxonomy);
      if (!profile) throw new Error("tur yok");
      const { drop, rank } = typeFitSql(profile, sql`v.title`, sql`v.path`);
      const rows = await db.execute<{
        title: string;
        path: string | null;
        drop: boolean;
        rank: number;
      }>(
        sql`SELECT v.title, v.path, ${drop} AS drop, ${rank} AS rank
            FROM (VALUES ${sql.join(
              TITLES.flatMap((t) => PATHS.map((p) => sql`(${t}::text, ${p}::text)`)),
              sql`, `,
            )}) AS v(title, path)`,
      );
      expect(rows.rows).toHaveLength(TITLES.length * PATHS.length);
      for (const row of rows.rows) {
        const fit = typeFit(profile, row.title, row.path, taxonomy);
        const at = `${row.title} @ ${row.path} -> ${fit}`;
        if (row.drop) expect(fit, at).toBe("wrong");
        // "Fabric for ... Coat" kalibi SQL'de kategori agaci olmadan sona iner; digerlerinde uygun = 0.
        if (fit === "fit" && !/ for /i.test(row.title)) expect(Number(row.rank), at).toBe(0);
      }
    },
  );

  it("hayvan urunu hayvan sorulmadiysa iki tarafta da geriye iner (karar 0351)", async () => {
    const titles = TITLES.slice(-5);
    for (const [text, pets] of [
      ["gri kaban", false],
      ["köpek kaban", true],
    ] as const) {
      const profile = typeProfile({ text }, taxonomy);
      if (!profile) throw new Error("tur yok");
      const { rank } = typeFitSql(profile, sql`v.title`, sql`v.path`);
      for (const title of titles) {
        const row = await db.execute<{ rank: number }>(
          sql`SELECT ${rank} AS rank FROM (VALUES (${title}::text, ${"moda/kaban"}::text)) AS v(title, path)`,
        );
        const demoted = !pets && !title.startsWith("Kedi Bask");
        expect(Number(row.rows[0]?.rank), `${text}: ${title}`).toBe(demoted ? 1 : 0);
        expect(typeFit(profile, title, "moda/kaban", taxonomy)).toBe(demoted ? "unsure" : "fit");
      }
    }
  });
});

/** Uretim hatasi (30 Aralik 2026): "termos" aramasi termostat ve sensor listeledi. */
describe("benzer gorunen kelime", () => {
  let db: Database;
  const tag = `zxqterm${Date.now().toString(36)}`;
  const products: number[] = [];
  let merchantId = 0;
  const ids: Record<string, number> = {};

  beforeAll(async () => {
    db = getTestDb();
    await withOwnerClient(async (client) => {
      const category = async (path: string) =>
        Number((await client.query("SELECT id FROM category WHERE path = $1", [path])).rows[0].id);
      const flask = await category("ev-yasam/mutfak/termos-matara");
      const tools = await category("ev-yasam/yapi-market/hirdavat");
      const m = await client.query(
        `INSERT INTO merchant (slug, name, domain, source_type)
         VALUES ($1, 'Termos Testi', $2, 'xml_feed') RETURNING id`,
        [tag, `${tag}.example.test`],
      );
      merchantId = Number(m.rows[0].id);
      const add = async (name: string, title: string, categoryId: number | null) => {
        const key = `${tag}-${name}`;
        const p = await client.query(
          `INSERT INTO product (slug, title, category_id, min_price, max_price, offer_count, in_stock_count)
           VALUES ($1, $2, $3, 20000, 20000, 1, 1) RETURNING id`,
          [key, title, categoryId],
        );
        const id = Number(p.rows[0].id);
        products.push(id);
        ids[name] = id;
        await client.query(
          `INSERT INTO offer (merchant_id, product_id, external_id, url, title_raw, current_price, is_active, in_stock)
           VALUES ($1, $2, $3, $4, $5, 20000, TRUE, TRUE)`,
          [merchantId, id, key, `https://${tag}.example.test/${key}`, title],
        );
      };
      await add("flask", "Zxqmarka Termos 1 L", flask);
      await add("bareFlask", "Zxqmarka Çelik Termosu", null);
      await add("thermos", "Zxqmarka Thermos Bottle", null);
      await add("thermostat", "Zxqmarka Thermostat 60 Degrees", null);
      await add("thermostatKit", "Zxqmarka Thermostat Component for Cooling", tools);
      await add("termostat", "Zxqmarka Buzdolabı Termostatı", null);
      await add("thermal", "Zxqmarka Thermal Fuse", null);
    });
    resetTaxonomyCache();
    invalidateLexiconCache(db);
  });

  afterAll(async () => {
    await withOwnerClient(async (client) => {
      await client.query("DELETE FROM offer WHERE product_id = ANY($1)", [products]);
      await client.query("DELETE FROM product WHERE id = ANY($1)", [products]);
      await client.query("DELETE FROM merchant WHERE id = $1", [merchantId]);
    });
    resetTaxonomyCache();
  });

  it("termos aramasi termostat getirmez, gercek termoslari tutar", async () => {
    // Sohbet yolu: sozlukten es anlamlilar ve butce suzgeci dahil.
    const { outcome } = await searchByIntent(
      db,
      { ...emptyIntent("zxqmarka termos"), priceMax: 600 },
      { pageSize: 20 },
    );
    const got = outcome.items.map((item) => item.productId).filter((id) => products.includes(id));
    const names = Object.entries(ids)
      .filter(([, id]) => got.includes(id))
      .map(([name]) => name)
      .sort();
    expect(names).toEqual(["bareFlask", "flask", "thermos"]);
  });
});

/** Uretim hatasi (30 Aralik 2026): "kazak" aramasi "knitted" yazan sapka ve elbiseleri listeledi (karar 0364). */
describe("orme kazak demek degildir", () => {
  let db: Database;
  const tag = `zxqknit${Date.now().toString(36)}`;
  const products: number[] = [];
  let merchantId = 0;
  const ids: Record<string, number> = {};

  beforeAll(async () => {
    db = getTestDb();
    await withOwnerClient(async (client) => {
      const m = await client.query(
        `INSERT INTO merchant (slug, name, domain, source_type)
         VALUES ($1, 'Kazak Testi', $2, 'xml_feed') RETURNING id`,
        [tag, `${tag}.example.test`],
      );
      merchantId = Number(m.rows[0].id);
      const add = async (name: string, title: string) => {
        const key = `${tag}-${name}`;
        const p = await client.query(
          `INSERT INTO product (slug, title, min_price, max_price, offer_count, in_stock_count)
           VALUES ($1, $2, 20000, 20000, 1, 1) RETURNING id`,
          [key, title],
        );
        const id = Number(p.rows[0].id);
        products.push(id);
        ids[name] = id;
        await client.query(
          `INSERT INTO offer (merchant_id, product_id, external_id, url, title_raw, current_price, is_active, in_stock)
           VALUES ($1, $2, $3, $4, $5, 20000, TRUE, TRUE)`,
          [merchantId, id, key, `https://${tag}.example.test/${key}`, title],
        );
      };
      await add("kazak", "Zxqmarka Kazak");
      await add("sweater", "Zxqmarka Knitted Sweater");
      await add("hat", "Zxqmarka Knitted Hat");
      await add("dress", "Zxqmarka Knitted Long Dress");
    });
    resetTaxonomyCache();
    invalidateLexiconCache(db);
  });

  afterAll(async () => {
    await withOwnerClient(async (client) => {
      await client.query("DELETE FROM offer WHERE product_id = ANY($1)", [products]);
      await client.query("DELETE FROM product WHERE id = ANY($1)", [products]);
      await client.query("DELETE FROM merchant WHERE id = $1", [merchantId]);
    });
    resetTaxonomyCache();
  });

  it("orme sapka ve elbise kazak aramasina girmez", async () => {
    const { outcome } = await searchByIntent(db, emptyIntent("zxqmarka kazak"), { pageSize: 20 });
    const got = outcome.items.map((item) => item.productId);
    const names = Object.entries(ids)
      .filter(([, id]) => got.includes(id))
      .map(([name]) => name)
      .sort();
    expect(names).toEqual(["kazak", "sweater"]);
  });
});
