/**
 * Karar 0370: SQL suzgeci JS hukmuyle celismez ve dogrulanmis sayfalama ne urun atlar ne tekrarlar.
 */
import type { Database } from "@arilla/db";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getTestDb, withOwnerClient } from "../../test-db.ts";
import { search } from "../search.ts";
import { buildTaxonomy, typeProfile } from "../type-fit.ts";
import type { QueryObject } from "../types.ts";
import { buildRequirement, judge, relevanceSql } from "./relevance.ts";

const tag = `zxqrel${Date.now().toString(36).replace(/[0-9]/g, "k")}`;

const query = (text: string): QueryObject => ({
  intent: "browse",
  anchor: null,
  text,
  filters: {},
  style_tags: [],
  sort: "lowest_price",
  unparsed: text,
  confidence: 1,
});

describe("uygunluk dogrulamasi: metin aramasi", () => {
  let db: Database;
  const ids: number[] = [];
  const wrong = new Set<number>();
  let merchantId = 0;

  beforeAll(async () => {
    db = getTestDb();
    await withOwnerClient(async (client) => {
      const m = await client.query(
        `INSERT INTO merchant (slug, name, domain, source_type, trust_score)
         VALUES ($1, $1, $2, 'xml_feed', 80) RETURNING id`,
        [tag, `${tag}.example.test`],
      );
      merchantId = Number(m.rows[0].id);
      // Her ucuncu urun baska renk; fiyat sirasi = ekleme sirasi.
      for (let i = 0; i < 30; i++) {
        const blue = i % 3 === 0;
        const title = `${tag} ${blue ? "Mavi" : "Kırmızı"} Kazak ${i}`;
        const price = 1000 + i * 100;
        const p = await client.query(
          `INSERT INTO product (slug, title, min_price, max_price, offer_count, in_stock_count)
           VALUES ($1, $2, $3, $3, 1, 1) RETURNING id`,
          [`${tag}-${i}`, title, price],
        );
        const id = Number(p.rows[0].id);
        ids.push(id);
        if (blue) wrong.add(id);
        await client.query(
          `INSERT INTO offer (merchant_id, product_id, external_id, url, title_raw,
                              current_price, is_active, in_stock)
           VALUES ($1, $2, $3, $4, $5, $6, TRUE, TRUE)`,
          [merchantId, id, `${tag}-${i}`, `https://${tag}.example.test/${i}`, title, price],
        );
      }
    });
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    await withOwnerClient(async (client) => {
      await client.query("DELETE FROM offer WHERE product_id = ANY($1)", [ids]);
      await client.query("DELETE FROM product WHERE id = ANY($1)", [ids]);
      await client.query("DELETE FROM merchant WHERE id = $1", [merchantId]);
    });
  });

  it("imlecle butun dogru urunler bir kez gelir, yanlis urun hic gelmez", async () => {
    vi.stubEnv("SEARCH_RELEVANCE", "on");
    const seen: number[] = [];
    let cursor: number | undefined;
    for (let page = 1; page <= 10; page++) {
      const result = await search(db, query(`${tag} kırmızı kazak`), {
        limit: 7,
        offset: (page - 1) * 7,
        ...(cursor === undefined ? {} : { cursor }),
      });
      seen.push(...result.items.map((item) => item.productId));
      if (result.nextCursor == null) break;
      cursor = result.nextCursor;
    }
    expect(seen).toEqual(ids.filter((id) => !wrong.has(id)));
  });

  it("imlecsiz sayfa numarasi ayni listeyi verir", async () => {
    vi.stubEnv("SEARCH_RELEVANCE", "on");
    const second = await search(db, query(`${tag} kırmızı kazak`), { limit: 7, offset: 7 });
    const right = ids.filter((id) => !wrong.has(id));
    expect(second.items.map((item) => item.productId)).toEqual(right.slice(7, 14));
  });

  it("SQL suzgeci yalniz JS'in de yanlis dedigini duser", async () => {
    const taxonomy = buildTaxonomy(
      [
        { path: "moda", name: "Moda" },
        { path: "moda/kazak", name: "Kazak" },
        { path: "kitap", name: "Kitap" },
        { path: "kitap/roman", name: "Roman" },
      ],
      [],
    );
    const rows: [string, string | null, string | null][] = [
      ["Mavi Kazak", "moda/kazak", null],
      ["MAVİ KAZAK", null, null],
      ["Mavili Kazak", null, null],
      ["Kırmızı Mavi Kazak", null, null],
      ["Kırmızılı Kazak", null, null],
      ["Triko Kazak", "moda/kazak", null],
      ["Siyah Kazak", "moda/kazak", "Mavi"],
      ["Rose Gold Kazak", null, null],
      ["Mavi Renk Seçenekli Kazak", null, null],
      ["Kırmızı Kazak", "kitap/roman", null],
      ["Kazak, Mavi/Lacivert", null, null],
      ["Gold Kazak", null, null],
      ["Kırmızı Roman", "kitap/roman", null],
      ["Cover for Kazak", "kitap/roman", null],
    ];
    for (const text of [
      "kırmızı kazak",
      "lacivert kazak",
      "siyah olmasın kazak",
      "altın olmayan kazak",
    ]) {
      const profile = typeProfile({ text }, taxonomy);
      const requirement = buildRequirement(
        { text, filters: {} },
        profile ? { profile, taxonomy } : null,
      );
      for (const [title, path, brand] of rows) {
        const { drop } = relevanceSql(requirement, {
          title: sql`${title}::text`,
          path: sql`${path}::text`,
          brand: sql`${brand}::text`,
        });
        const got = await db.execute<{ drop: boolean }>(sql`SELECT ${drop} AS "drop"`);
        if (got.rows[0]?.drop !== true) continue;
        const js = judge(requirement, { title, categoryPath: path, brandName: brand, price: null });
        expect(js.verdict, `${text} -> ${title}`).toBe("wrong");
      }
    }
  });

  it("bayrak kapaliyken davranis degismez", async () => {
    vi.stubEnv("SEARCH_RELEVANCE", "off");
    const result = await search(db, query(`${tag} kırmızı kazak`), { limit: 40 });
    expect(result.items).toHaveLength(30);
    expect(result.nextCursor).toBeUndefined();
  });
});
