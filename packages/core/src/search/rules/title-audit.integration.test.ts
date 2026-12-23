/**
 * Karar 0261: cevrimdisi baslik turu denetimi aramada. `TITLE_AUDIT_MODE=on` + `SEARCH_RULES_MODE=on` +
 * tam cihaz sorgusu (laptop) iken denetimin "ana urun degil" dedigi urun, havuzda yeterli ana urun varsa
 * duser; yoksa sona iner. `off` iken, satir bayatsa (baslik degismis) ya da guven dusukse hicbir sey degismez.
 */
import type { Database } from "@arilla/db";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { getTestDb, withOwnerClient } from "../../test-db.ts";
import { search } from "../search.ts";
import type { QueryObject } from "../types.ts";
import { BUILTIN_RULE_SNAPSHOT } from "./builtin.ts";
import { setCurrentRuleSnapshot } from "./guard.ts";

const tag = `zxqaud${Date.now().toString(36).replace(/[0-9]/g, "k")}`;

function query(text: string, sort: QueryObject["sort"]): QueryObject {
  return {
    intent: "browse",
    anchor: null,
    text,
    filters: {},
    style_tags: [],
    sort,
    unparsed: text,
    confidence: 1,
  };
}

describe("baslik turu denetimi (TITLE_AUDIT_MODE)", () => {
  let db: Database;
  const ids: number[] = [];
  let merchantId = 0;
  let part = 0;
  let stale = 0;
  let lowConf = 0;
  let unaudited = 0;
  const mains: number[] = [];

  const setup = async (mainCount: number) => {
    await withOwnerClient(async (client) => {
      const add = async (title: string, price: number, percentile: number): Promise<number> => {
        const key = `${tag}-${ids.length}`;
        const p = await client.query(
          `INSERT INTO product (slug, title, min_price, max_price, offer_count, in_stock_count)
           VALUES ($1, $2, $3, $3, 1, 1) RETURNING id`,
          [key, title, price],
        );
        const id = Number(p.rows[0].id);
        ids.push(id);
        await client.query(
          `INSERT INTO offer (merchant_id, product_id, external_id, url, title_raw,
                              current_price, is_active, in_stock)
           VALUES ($1, $2, $3, $4, $6, $5, TRUE, TRUE)`,
          [merchantId, id, key, `https://aud-${tag}.example.test/${key}`, price, title],
        );
        await client.query(
          `INSERT INTO product_price_stats (product_id, current_percentile, list_price_inflated)
           VALUES ($1, $2, FALSE)`,
          [id, percentile],
        );
        return id;
      };
      const audit = (id: number, role: string, conf: number, hashOf?: string) =>
        client.query(
          `INSERT INTO product_title_type
             (product_id, product_type, product_role, type_confidence, model_version, title_hash)
           VALUES ($1, 'laptop module', $2, $3, 'test/p1',
                   COALESCE($4, (SELECT md5(title) FROM product WHERE id = $1)))`,
          [id, role, conf, hashOf ?? null],
        );
      for (let i = 0; i < mainCount; i += 1) {
        mains.push(await add(`${tag} Dizüstü Bilgisayar Model ${i} 16GB`, 900_000 + i, 50));
      }
      // Ucuz ve en iyi yuzdelikte: siralamada denetim olmadan en uste cikarlar.
      part = await add(`${tag} Dizüstü Bilgisayar Xyzzy Modül A`, 10_000, 1);
      stale = await add(`${tag} Dizüstü Bilgisayar Xyzzy Modül B`, 11_000, 1);
      lowConf = await add(`${tag} Dizüstü Bilgisayar Xyzzy Modül C`, 12_000, 1);
      unaudited = await add(`${tag} Dizüstü Bilgisayar Xyzzy Modül D`, 13_000, 1);
      await audit(part, "part", 0.95);
      await audit(stale, "part", 0.95, "0".repeat(32)); // baslik sonradan degismis
      await audit(lowConf, "accessory", 0.5);
      await audit(mains[0] as number, "main", 0.99);
    });
  };

  beforeAll(async () => {
    db = getTestDb();
    await withOwnerClient(async (client) => {
      const m = await client.query(
        `INSERT INTO merchant (slug, name, domain, source_type)
         VALUES ($1, 'Denetim Testi', $2, 'xml_feed') RETURNING id`,
        [`aud-${tag}`, `aud-${tag}.example.test`],
      );
      merchantId = Number(m.rows[0].id);
    });
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    setCurrentRuleSnapshot(BUILTIN_RULE_SNAPSHOT);
    await withOwnerClient(async (client) => {
      await client.query("DELETE FROM product_price_stats WHERE product_id = ANY($1)", [ids]);
      await client.query("DELETE FROM offer WHERE product_id = ANY($1)", [ids]);
      await client.query("DELETE FROM product WHERE id = ANY($1)", [ids]);
    });
    ids.length = 0;
    mains.length = 0;
  });

  afterAll(async () => {
    await withOwnerClient(async (client) => {
      await client.query("DELETE FROM merchant WHERE id = $1", [merchantId]);
    });
  });

  const order = async (sort: QueryObject["sort"] = "lowest_price") =>
    (await search(db, query(`${tag} dizüstü bilgisayar`, sort), { limit: 50 })).items.map(
      (i) => i.productId,
    );

  it("off: denetim okunmaz, ucuz modul en ustte", async () => {
    await setup(12);
    vi.stubEnv("SEARCH_RULES_MODE", "on");
    vi.stubEnv("TITLE_AUDIT_MODE", "off");
    const got = await order();
    expect(got[0]).toBe(part);
  });

  it("on + yeterli ana urun: denetimin parca dedigi duser, bayat/dusuk guven/denetimsiz kalir", async () => {
    await setup(12);
    vi.stubEnv("SEARCH_RULES_MODE", "on");
    vi.stubEnv("TITLE_AUDIT_MODE", "on");
    for (const sort of ["lowest_price", "balanced", "best_deal"] as const) {
      const got = await order(sort);
      expect(got, sort).not.toContain(part);
      expect(got, sort).toEqual(expect.arrayContaining([stale, lowConf, unaudited]));
      expect(got, sort).toContain(mains[0]); // denetimin "main" dedigi kalir
    }
  });

  it("on + yetersiz ana urun: eleme yok, parca sona iner", async () => {
    await setup(3);
    vi.stubEnv("SEARCH_RULES_MODE", "on");
    vi.stubEnv("TITLE_AUDIT_MODE", "on");
    const got = await order();
    expect(got).toContain(part);
    expect(got.indexOf(part)).toBeGreaterThan(got.indexOf(mains[2] as number));
  });

  it("kural kipi kapaliyken denetim de uygulanmaz", async () => {
    await setup(12);
    vi.stubEnv("SEARCH_RULES_MODE", "off");
    vi.stubEnv("TITLE_AUDIT_MODE", "on");
    expect(await order()).toContain(part);
  });
});
