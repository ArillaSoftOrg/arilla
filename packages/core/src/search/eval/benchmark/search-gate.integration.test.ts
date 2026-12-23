/**
 * PR kalite kapisi (karar 0304): urun duzeyinde etiketli, surumlu katalog gercek PostgreSQL'e
 * tohumlanir; sohbetin KATALOG yolu (`searchByIntent`) etiketleme kumesiyle kosar ve kayitli tabanla
 * karsilastirilir. Sohbetin kendisi (model, netlestirme, gecmis) burada OLCULMEZ.
 *
 * Tabani bilerek yenilemek: SEARCH_GATE_WRITE=1 ile calistir ve farki PR'da acikla.
 */
import { readFileSync, writeFileSync } from "node:fs";
import type { Database } from "@arilla/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { emptyIntent } from "../../../chat/intent.ts";
import { searchByIntent } from "../../../chat/search-adapter.ts";
import { getTestDb, useFreshDatabase, withOwnerClient } from "../../../test-db.ts";
import { filterSatisfied } from "./judge.ts";
import { LABEL_QUERIES, type LabelQuery } from "./label-queries.ts";
import { judgeLabeled, type LabeledCatalog, validateCatalog } from "./labels.ts";
import { sha256 } from "./manifest.ts";
import {
  BENCHMARK_FORMAT,
  type BenchmarkRow,
  type BenchmarkRun,
  qualityGate,
  summarizeRun,
} from "./report.ts";

const fixture = (name: string) => new URL(`./fixtures/${name}`, import.meta.url);
const read = <T>(name: string): T => JSON.parse(readFileSync(fixture(name), "utf8")) as T;

const SLUG = "zz-gate-";

/** Sorgunun bilinen dogru urunleri: etiketten gelir, aramanin ne buldugundan degil. */
function labelPool(catalog: LabeledCatalog): Map<string, Set<number>> {
  return new Map(
    LABEL_QUERIES.map((query) => [
      query.id,
      new Set(
        catalog.products
          .filter((p) => judgeLabeled(query.expect, p).grade === 2 && withinQueryPrice(query, p))
          .map((p) => p.id),
      ),
    ]),
  );
}

function withinQueryPrice(query: LabelQuery, product: { priceKurus: number }): boolean {
  return filterSatisfied(query, product.priceKurus) !== false;
}

describe("arama kalite kapisi (etiketli dondurulmus katalog)", () => {
  let db: Database;
  const catalog = read<LabeledCatalog>("labeled-catalog.json");
  const byDbId = new Map<number, number>();

  // Kapi KENDI veritabaninda kosar: paylasilan test veritabanindaki artiklar sonucu degistiriyordu.
  let dropDatabase: (() => Promise<void>) | undefined;

  beforeAll(async () => {
    vi.stubEnv("SEARCH_RULES_MODE", "on");
    vi.stubEnv("SEARCH_QUALITY_V2", "on");
    vi.stubEnv("SEARCH_SOFT_TERMS", "on");
    vi.stubEnv("SEMANTIC_SEARCH_MODE", "off");
    dropDatabase = await useFreshDatabase("arilla_search_gate");
    db = getTestDb();
    await withOwnerClient(async (client) => {
      const merchants = new Map<string, number>();
      for (const product of catalog.products) {
        let merchantId = merchants.get(product.merchant);
        if (merchantId === undefined) {
          const n = merchants.size;
          const m = await client.query(
            `INSERT INTO merchant (slug, name, domain, source_type)
             VALUES ($1, $2, $3, 'xml_feed') RETURNING id`,
            [`${SLUG}m${n}`, product.merchant, `${SLUG}m${n}.example.test`],
          );
          merchantId = Number(m.rows[0].id);
          merchants.set(product.merchant, merchantId);
        }
        const key = `${SLUG}${product.id}`;
        const p = await client.query(
          `INSERT INTO product (slug, title, min_price, max_price, offer_count, in_stock_count)
           VALUES ($1, $2, $3, $3, 1, 1) RETURNING id`,
          [key, product.title, product.priceKurus],
        );
        const id = Number(p.rows[0].id);
        byDbId.set(id, product.id);
        await client.query(
          `INSERT INTO offer (merchant_id, product_id, external_id, url, title_raw,
                              current_price, is_active, in_stock)
           VALUES ($1, $2, $3, $4, $5, $6, TRUE, TRUE)`,
          [
            merchantId,
            id,
            key,
            `https://gate.example.test/${key}`,
            product.title,
            product.priceKurus,
          ],
        );
      }
    });
  }, 180_000);

  afterAll(async () => {
    vi.unstubAllEnvs();
    // Havuz once kapatilir: acik baglanti varken veritabani silinirse surec hata verir.
    await (db as unknown as { $client?: { end(): Promise<void> } }).$client?.end();
    await dropDatabase?.();
  }, 180_000);

  async function measure(): Promise<BenchmarkRun> {
    const products = new Map(catalog.products.map((p) => [p.id, p]));
    const rows: BenchmarkRow[] = [];
    for (const query of LABEL_QUERIES) {
      const result = await searchByIntent(db, emptyIntent(query.q));
      rows.push({
        id: query.id,
        class: query.class,
        category: query.category,
        split: query.regression ? "regression" : "dev",
        absent: false,
        path: "chat",
        round: 1,
        ms: 0,
        // Ayni veritabanini kullanan diger testlerin urunleri olcume girmez.
        cards: result.outcome.items.flatMap((card) => {
          const product = products.get(byDbId.get(card.productId) ?? -1);
          if (!product) return [];
          const { grade, typeOk, leak, tier, excluded } = judgeLabeled(query.expect, product);
          const filterOk = filterSatisfied(query, card.minPrice);
          return [
            {
              productId: product.id,
              grade,
              typeOk,
              leak,
              tier,
              excluded,
              ...(filterOk === null ? {} : { filterOk }),
              title: card.title,
            },
          ];
        }),
      });
    }
    return {
      meta: {
        format: BENCHMARK_FORMAT,
        createdAt: catalog.discoveredAt,
        codeRef: "frozen",
        flags: {},
        dataset: { name: "labeled-gate", queries: rows.length, sha256: sha256(LABEL_QUERIES) },
        rounds: 1,
        pageSize: { home: 50, chat: 30 },
        catalog: { publishedProducts: catalog.products.length },
      },
      rows,
    };
  }

  const gate = (baseline: BenchmarkRun, current: BenchmarkRun) =>
    qualityGate(baseline, current, "chat", { strict: true, pool: labelPool(catalog) });

  it("katalog etiketleri tutarlidir", () => {
    expect(validateCatalog(catalog)).toEqual([]);
  });

  it("hicbir kategori, sorgu turu ve dogrulanmis eski hata geriye gitmez", async () => {
    const current = await measure();
    if (process.env.SEARCH_GATE_WRITE === "1") {
      writeFileSync(fixture("gate-baseline.json"), `${JSON.stringify(current)}\n`);
      const summary = summarizeRun(current, labelPool(catalog)).chat;
      console.log(JSON.stringify(summary?.all));
      return;
    }
    const baseline = read<BenchmarkRun>("gate-baseline.json");
    expect(baseline.meta.dataset.sha256, "sorgu / beklenti surumu degisti: tabani yenile").toBe(
      current.meta.dataset.sha256,
    );
    expect(gate(baseline, current)).toEqual([]);
    // Acik zorunlu sart (fiyat, dislanan marka) tabandan bagimsiz olarak ihlal edilemez.
    const violations = current.rows.flatMap((row) =>
      row.cards.filter((c) => c.filterOk === false).map(() => row.id),
    );
    expect(violations).toEqual([]);
  }, 300_000);

  it("baskin niyet: ikincil alt tur alta iner, acikca istenince birincil kalir (karar 0305)", async () => {
    const subtypeOf = new Map(catalog.products.map((p) => [p.id, p.subtype]));
    const subtypes = async (query: string, secondaryTerms: string[]) => {
      const result = await searchByIntent(db, { ...emptyIntent(query), secondaryTerms });
      return result.outcome.items.flatMap((card) => {
        const id = byDbId.get(card.productId);
        return id === undefined ? [] : [subtypeOf.get(id)];
      });
    };
    const plain = await subtypes("telefon", []);
    const dominant = await subtypes("telefon", ["tuslu"]);
    // Elenen urun yok; yalniz sira degisir ve tuslu telefonlar akillilarin altina iner.
    expect(dominant).toHaveLength(plain.length);
    expect(dominant.lastIndexOf("smart")).toBeLessThan(dominant.indexOf("feature"));
    const asked = await subtypes("tuşlu telefon", ["tuslu"]);
    expect(asked.slice(0, 3)).toEqual(["feature", "feature", "feature"]);
  }, 300_000);

  // Negatif kanit: kapi gercekten hatali bir degisikligi durduruyor mu.
  it("aksesuar korumasi kapatilinca kapi basarisiz olur", async () => {
    const baseline = read<BenchmarkRun>("gate-baseline.json");
    vi.stubEnv("SEARCH_RULES_MODE", "off");
    vi.stubEnv("SEARCH_QUALITY_V2", "off");
    try {
      const broken = await measure();
      const failures = gate(baseline, broken);
      console.log(
        `negatif kanit: ${failures.length} ihlal, ${failures
          .slice(0, 12)
          .map((f) => `${f.scope}/${f.metric}`)
          .join(" ")}`,
      );
      expect(failures.length).toBeGreaterThan(0);
    } finally {
      vi.stubEnv("SEARCH_RULES_MODE", "on");
      vi.stubEnv("SEARCH_QUALITY_V2", "on");
    }
  }, 300_000);
});
