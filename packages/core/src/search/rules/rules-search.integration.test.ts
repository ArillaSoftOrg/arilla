/**
 * Karar 0225: kural seti metin aramasinda (SQL) uctan uca. `SEARCH_RULES_MODE=on` iken tur bagli aksesuar
 * ana urunun altina iner, acik olumsuzluk eler, kosullu kural yeterli ana urun varken eler; `off` iken
 * 0197 davranisi aynen kalir. TS ve SQL kural asil adi ayni sonucu verir.
 */
import type { Database } from "@arilla/db";
import { sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { getTestDb, withOwnerClient } from "../../test-db.ts";
import { search } from "../search.ts";
import type { QueryObject } from "../types.ts";
import { BUILTIN_RULE_SNAPSHOT } from "./builtin.ts";
import { stripPatternOf } from "./classify.ts";
import { PAIR_CASES } from "./eval/cases.ts";
import { leakageAtK, precisionAtK } from "./eval/metrics.ts";
import { setCurrentRuleSnapshot } from "./guard.ts";
import { ruleHeadExpr } from "./sql.ts";
import { ruleHead } from "./title-head.ts";

const tag = `zxqrul${Date.now().toString(36).replace(/[0-9]/g, "k")}`;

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

describe("kural seti metin aramasi (SEARCH_RULES_MODE)", () => {
  let db: Database;
  const ids: number[] = [];
  let merchantId = 0;
  const main: number[] = [];
  const accessories: number[] = [];
  let hose = 0;
  let dustBag = 0;
  let phone = 0;
  let phoneCase = 0;

  beforeAll(async () => {
    db = getTestDb();
    await withOwnerClient(async (client) => {
      const m = await client.query(
        `INSERT INTO merchant (slug, name, domain, source_type)
         VALUES ($1, 'Kural Testi', $2, 'xml_feed') RETURNING id`,
        [`rul-${tag}`, `rul-${tag}.example.test`],
      );
      merchantId = Number(m.rows[0].id);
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
          [merchantId, id, key, `https://rul-${tag}.example.test/${key}`, price, title],
        );
        await client.query(
          `INSERT INTO product_price_stats (product_id, current_percentile, list_price_inflated)
           VALUES ($1, $2, FALSE)`,
          [id, percentile],
        );
        return id;
      };
      // Ana urunler pahali; aksesuarlar ucuz ve en iyi yuzdelikte (fiyat siralamasi onlari one iter).
      main.push(await add(`${tag} Dikey Şarjlı Süpürge 25000 Pa`, 450_000, 80));
      main.push(await add(`${tag} Filtresi Yıkanabilir Dikey Süpürge`, 380_000, 70));
      hose = await add(`Süpürge Hortumu ${tag} Uyumlu 1,5 m`, 15_000, 1);
      dustBag = await add(`Toz Torbası ${tag} Süpürge Uyumlu 10 Adet`, 9_000, 2);
      accessories.push(hose, dustBag);
      phone = await add(`${tag} Akıllı Telefon 128GB`, 1_200_000, 60);
      phoneCase = await add(`${tag} Telefon Silikon Kılıf`, 5_000, 1);
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    setCurrentRuleSnapshot(BUILTIN_RULE_SNAPSHOT);
  });

  afterAll(async () => {
    await withOwnerClient(async (client) => {
      await client.query("DELETE FROM product_price_stats WHERE product_id = ANY($1)", [ids]);
      await client.query("DELETE FROM offer WHERE product_id = ANY($1)", [ids]);
      await client.query("DELETE FROM product WHERE id = ANY($1)", [ids]);
      await client.query("DELETE FROM merchant WHERE id = $1", [merchantId]);
    });
  });

  const order = async (text: string, sort: QueryObject["sort"]) =>
    (await search(db, query(text, sort), { limit: 20 })).items.map((i) => i.productId);

  it("off: 0197 davranisi (tur bagli aksesuar fiyatla one gecer)", async () => {
    vi.stubEnv("SEARCH_RULES_MODE", "off");
    const got = await order(`${tag} süpürge`, "lowest_price");
    expect(got[0]).toBe(dustBag);
  });

  for (const sort of ["lowest_price", "balanced", "best_deal"] as const) {
    it(`SEARCH_ELIGIBILITY_V2/${sort}: az ana urunde eleme yok, yeterliyse celisen dolgu yok`, async () => {
      vi.stubEnv("SEARCH_RULES_MODE", "on");
      vi.stubEnv("SEARCH_ELIGIBILITY_V2", "on");
      // Iki ana urun: esik (3) altinda, aksesuarlar silinmez.
      expect(await order(`${tag} süpürge`, sort)).toEqual(expect.arrayContaining(accessories));
      // Aksesuar ACIKCA istenirse eleme uygulanmaz.
      expect(await order(`${tag} süpürge hortumu`, sort)).toContain(hose);
    });
  }

  for (const sort of ["lowest_price", "balanced", "best_deal"] as const) {
    it(`on/${sort}: ana urunler once, aksesuar elenmez`, async () => {
      vi.stubEnv("SEARCH_RULES_MODE", "on");
      const got = await order(`${tag} süpürge`, sort);
      expect(new Set(got.slice(0, 2))).toEqual(new Set(main));
      expect(got).toEqual(expect.arrayContaining(accessories));
      const relevant = new Set(main);
      console.info(
        `[rules-eval] sql ${sort}`,
        JSON.stringify({
          p2: precisionAtK(got, relevant, 2),
          leakage2: leakageAtK(got, new Set(accessories), 2),
        }),
      );
    });
  }

  it("on: aksesuar istegi kademe uygulamaz", async () => {
    vi.stubEnv("SEARCH_RULES_MODE", "on");
    const got = await order(`${tag} süpürge toz torbası`, "lowest_price");
    expect(got[0]).toBe(dustBag);
  });

  it("on: acik olumsuzluk eler, ana urun kalir", async () => {
    vi.stubEnv("SEARCH_RULES_MODE", "on");
    // Ayristirici olumsuzlanan sozu metin kapisindan cikarir (parse-query NEGATION_MARKERS); ham metin
    // (`text`) kural planina gider.
    const q = {
      ...query(`${tag} kılıf olmayan telefon`, "lowest_price"),
      unparsed: `${tag} telefon`,
    };
    const got = (await search(db, q, { limit: 20 })).items.map((i) => i.productId);
    expect(got).toContain(phone);
    expect(got).not.toContain(phoneCase);
  });

  it("on: kosullu kural yeterli ana urun varken eler, yetersizse kademe", async () => {
    vi.stubEnv("SEARCH_RULES_MODE", "on");
    const conditional = (k: number) => ({
      ...BUILTIN_RULE_SNAPSHOT,
      version: 900 + k,
      rules: BUILTIN_RULE_SNAPSHOT.rules.map((r) =>
        r.id === "builtin:vacuum:dust_bag"
          ? { ...r, behavior: "conditional_exclude" as const, minMainInPool: k }
          : r,
      ),
    });
    setCurrentRuleSnapshot(conditional(2));
    const enough = await order(`${tag} süpürge`, "lowest_price");
    expect(enough).not.toContain(dustBag);
    expect(enough).toContain(hose);
    setCurrentRuleSnapshot(conditional(5));
    const scarce = await order(`${tag} süpürge`, "lowest_price");
    expect(scarce[scarce.length - 1]).toBe(dustBag);
  });

  it("TS ve SQL kural asil adi esdeger", async () => {
    const strip = stripPatternOf(BUILTIN_RULE_SNAPSHOT);
    const titles = [
      ...new Set([
        ...PAIR_CASES.map((c) => c.title),
        "Filtreli Fırçasız Kordonlu Süpürge",
        "Kapaklı Saklama Kabı Filtresiz",
      ]),
    ];
    const rows = await db.execute<{ t: string; head: string }>(sql`
      SELECT p.title AS t, ${ruleHeadExpr(strip)} AS head
      FROM unnest(${sql.param(titles)}::text[]) AS p(title)`);
    for (const row of rows.rows) expect({ t: row.t, head: ruleHead(row.t, strip) }).toEqual(row);
  });

  it("SEARCH_ELIGIBILITY_V2: ucuncu ana urun gelince celisen basliklar listeden duser", async () => {
    vi.stubEnv("SEARCH_RULES_MODE", "on");
    vi.stubEnv("SEARCH_ELIGIBILITY_V2", "on");
    await withOwnerClient(async (client) => {
      const key = `${tag}-third`;
      const p = await client.query(
        `INSERT INTO product (slug, title, min_price, max_price, offer_count, in_stock_count)
         VALUES ($1, $2, 500000, 500000, 1, 1) RETURNING id`,
        [key, `${tag} Toz Torbasız Süpürge 800 W`],
      );
      ids.push(Number(p.rows[0].id));
      await client.query(
        `INSERT INTO offer (merchant_id, product_id, external_id, url, title_raw,
                            current_price, is_active, in_stock)
         VALUES ($1, $2, $3, $4, $5, 500000, TRUE, TRUE)`,
        [
          merchantId,
          p.rows[0].id,
          key,
          `https://rul-${tag}.example.test/${key}`,
          `${tag} Toz Torbasız Süpürge 800 W`,
        ],
      );
    });
    const got = await order(`${tag} süpürge`, "balanced");
    expect(got).toEqual(expect.arrayContaining(main));
    for (const id of accessories) expect(got).not.toContain(id);
  });
});
