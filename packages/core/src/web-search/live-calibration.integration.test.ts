/**
 * Katalog yeterliliği sinyallerinin GERÇEK arama çıktısındaki ölçümü (docs/decisions/0322, Faz C-1 ek).
 *
 * `search-gate.integration.test.ts` ile AYNI etiketli dondurulmuş kataloğu (306 ürün) ayrı, geçici bir yerel
 * veritabanına tohumlar ve sohbetin katalog yolunu (`searchByIntent`) çalıştırır; ama kapıdan farklı olarak
 * yeterlilik için gereken ham sinyalleri KAYDEDER: `outcome.mode`, ürün başına `match.tier/score/stage/relaxed`,
 * `trace.truncated/stage/stagesTried`, `droppedForPrice`. Baseline'a YAZMAZ ve hiçbir şeyi doğrulamaz; çıktı
 * `ADEQUACY_CAPTURE_OUT` dosyasına gider (ayarlı değilse test atlanır).
 *
 * Koşullar: kapı ayarı (`SEARCH_RULES_MODE=on`, `SEARCH_QUALITY_V2=on`, `SEARCH_SOFT_TERMS=on`, anlamsal kapalı) ve
 * varsayılan ayar (hepsi kapalı); bütçe (her ana sorgu için dağılımın %25'i ve hiçbir ürüne uymayan alt sınır);
 * zorlanmış kesilme (fallback süre bütçesi 0: exact adım sonuç vermezse fallback atlanır).
 *
 *   DATABASE_URL=... DATABASE_URL_OWNER=... (YEREL) ADEQUACY_CAPTURE_OUT=/tmp/capture.json \
 *     pnpm --filter @arilla/core exec vitest run -c vitest.integration.config.ts src/web-search/live-calibration
 */
import { readFileSync, writeFileSync } from "node:fs";
import type { Database } from "@arilla/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { emptyIntent } from "../chat/intent.ts";
import { searchByIntent } from "../chat/search-adapter.ts";
import { LABEL_QUERIES } from "../search/eval/benchmark/label-queries.ts";
import type { LabeledCatalog } from "../search/eval/benchmark/labels.ts";
import { getTestDb, useFreshDatabase, withOwnerClient } from "../test-db.ts";

const flags = vi.hoisted(() => ({ forceTruncate: false }));

// Kesilme koşulu: fallback süre bütçesini sıfırla. Yalnızca bu dosyada, yalnızca bayrak açıkken.
vi.mock("../search/fallback/pipeline.ts", async (importOriginal) => {
  const original = await importOriginal<typeof import("../search/fallback/pipeline.ts")>();
  return {
    ...original,
    searchWithFallback: (
      provider: Parameters<typeof original.searchWithFallback>[0],
      query: Parameters<typeof original.searchWithFallback>[1],
      options: Parameters<typeof original.searchWithFallback>[2] = {},
    ) =>
      original.searchWithFallback(
        provider,
        query,
        flags.forceTruncate ? { ...options, timeBudgetMs: -1 } : options,
      ),
  };
});

const OUT = process.env.ADEQUACY_CAPTURE_OUT?.trim();
const catalog = JSON.parse(
  readFileSync(
    new URL("../search/eval/benchmark/fixtures/labeled-catalog.json", import.meta.url),
    "utf8",
  ),
) as LabeledCatalog;

const SLUG = "zz-cal-";

describe.skipIf(!OUT)(
  "yeterlilik sinyalleri: gerçek arama çıktısı (geçici yerel veritabanı)",
  () => {
    let db: Database;
    let dropDatabase: (() => Promise<void>) | undefined;
    const byDbId = new Map<number, number>();

    beforeAll(async () => {
      dropDatabase = await useFreshDatabase("arilla_adequacy_cal");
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
              `https://cal.example.test/${key}`,
              product.title,
              product.priceKurus,
            ],
          );
        }
      });
    }, 180_000);

    afterAll(async () => {
      vi.unstubAllEnvs();
      await (db as unknown as { $client?: { end(): Promise<void> } }).$client?.end();
      await dropDatabase?.();
    }, 180_000);

    async function run(query: string, over: { priceMax?: number; priceMin?: number } = {}) {
      const intent = { ...emptyIntent(query), ...over };
      const result = await searchByIntent(db, intent);
      const o = result.outcome;
      return {
        query,
        priceMaxTl: over.priceMax ?? null,
        priceMinTl: over.priceMin ?? null,
        mode: o.mode,
        total: o.total,
        trace: {
          stage: o.trace.stage,
          stagesTried: o.trace.stagesTried,
          truncated: o.trace.truncated,
          fallbackReason: o.trace.fallbackReason,
          resultCount: o.trace.resultCount,
          relaxed: o.trace.relaxed,
        },
        droppedForPrice: result.droppedForPrice,
        relaxed: result.relaxed,
        notes: result.notes,
        items: o.items.flatMap((item) => {
          const labelId = byDbId.get(item.productId);
          return labelId === undefined
            ? []
            : [
                {
                  productId: labelId,
                  title: item.title,
                  minPrice: item.minPrice,
                  inStock: item.inStock,
                  categoryPath: item.categoryPath,
                  brandName: item.brandName,
                  match: {
                    tier: item.match.tier,
                    score: item.match.score,
                    stage: item.match.stage,
                    relaxed: item.match.relaxed,
                    missing: item.match.missing,
                  },
                },
              ];
        }),
      };
    }

    it("ham sinyalleri kaydeder", async () => {
      const out: Record<string, unknown> = {
        catalog: catalog.products.length,
        runs: [] as unknown[],
      };
      const runs = out.runs as Record<string, unknown>[];

      const configs: Record<string, Record<string, string>> = {
        gate: {
          SEARCH_RULES_MODE: "on",
          SEARCH_QUALITY_V2: "on",
          SEARCH_SOFT_TERMS: "on",
          SEMANTIC_SEARCH_MODE: "off",
        },
        default: {
          SEARCH_RULES_MODE: "off",
          SEARCH_QUALITY_V2: "off",
          SEARCH_SOFT_TERMS: "off",
          SEMANTIC_SEARCH_MODE: "off",
        },
      };

      for (const [config, env] of Object.entries(configs)) {
        for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);

        // 1) Normal koşu: 51 sorgu
        for (const q of LABEL_QUERIES) {
          runs.push({
            config,
            condition: "normal",
            id: q.id,
            ...(await run(q.q, {
              ...(q.priceMaxTl === undefined ? {} : { priceMax: q.priceMaxTl }),
              ...(q.priceMinTl === undefined ? {} : { priceMin: q.priceMinTl }),
            })),
          });
        }

        // 2) Bütçe: ana ürün sorgularında dağılımın %25'i ve hiçbir ürüne uymayan alt sınır
        const seen = new Set<string>();
        for (const q of LABEL_QUERIES) {
          if (q.expect.role !== "main" || seen.has(q.q)) continue;
          const prices = catalog.products
            .filter((p) => p.kind === "main" && q.expect.types.includes(p.type))
            .map((p) => p.priceKurus)
            .sort((a, b) => a - b);
          if (prices.length < 4) continue;
          seen.add(q.q);
          const p25 = Math.floor((prices[Math.floor(prices.length / 4)] as number) / 100);
          const floor = Math.max(1, Math.floor((prices[0] as number) / 200));
          runs.push({
            config,
            condition: "budget_p25",
            id: q.id,
            ...(await run(q.q, { priceMax: p25 })),
          });
          runs.push({
            config,
            condition: "budget_floor",
            id: q.id,
            ...(await run(q.q, { priceMax: floor })),
          });
        }

        // 3) Zorlanmış kesilme
        flags.forceTruncate = true;
        try {
          for (const q of LABEL_QUERIES)
            runs.push({ config, condition: "truncated", id: q.id, ...(await run(q.q)) });
        } finally {
          flags.forceTruncate = false;
        }
        vi.unstubAllEnvs();
      }

      writeFileSync(OUT as string, `${JSON.stringify(out)}\n`);
      expect(runs.length).toBeGreaterThan(150);
    }, 600_000);
  },
);
