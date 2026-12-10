/**
 * Karşılaştırma yönlendirmesi (karar 0271) — gerçek yerel Postgres ve gerçek arama hattı; model yok.
 * Üretimdeki hata biçimi: niyet metni iki seçeneği birleştirir ("MacBook Air M4 M5").
 */
import type { Database } from "@arilla/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import { comparisonOptions } from "./compare-routing.ts";
import { emptyIntent } from "./intent.ts";
import { planSafeComparison } from "./safe-compare.ts";
import { searchByIntent } from "./search-adapter.ts";
import { ensureViewSnapshot, searchResultFromSnapshot } from "./snapshot.ts";
import { ensureTurn, viewKeyOf } from "./turn-store.ts";

const semantic = vi.hoisted(() => ({ calls: 0 }));
vi.mock("../search/search-domain.ts", async (original) => {
  const real = await original<typeof import("../search/search-domain.ts")>();
  return {
    ...real,
    serveSemantic: ((...args) => {
      semantic.calls += 1;
      return real.serveSemantic(...args);
    }) as typeof real.serveSemantic,
  };
});

const run = `cr${Date.now().toString(36)}`;
let db: Database;
let userId = 0;
let merchantId = 0;
const productIds: number[] = [];

const CASES = [
  {
    message: "MacBook Air M4 mü M5 mi?",
    query: "MacBook Air M4 M5",
    titles: [
      "Apple MacBook Air M4 16GB 256GB SSD",
      "Apple MacBook Air M4 24GB 512GB SSD",
      "Apple MacBook Air M5 16GB 512GB SSD",
      "Apple MacBook Air M5 24GB 1TB SSD",
    ],
  },
  {
    message: "iPhone 15 mi iPhone 16 mı?",
    query: "iPhone 15 16",
    titles: ["Apple iPhone 15 128 GB", "Apple iPhone 16 128 GB"],
  },
  {
    message: "Samsung S24 mü S25 mi?",
    query: "Samsung S24 S25",
    titles: ["Samsung Galaxy S24 256 GB", "Samsung Galaxy S25 256 GB"],
  },
  {
    message: "QCY mi Lecoo mu?",
    query: "QCY Lecoo",
    titles: ["QCY T13 Kablosuz Kulaklık", "Lecoo EW308 Kablosuz Kulaklık"],
  },
  {
    message: "Philips mi Cosori mi air fryer?",
    query: "Philips Cosori air fryer",
    titles: ["Philips Essential Airfryer 4,1 L", "Cosori Air Fryer 5,5 L"],
  },
  {
    message: "Stanley 1,18 L ile 0,89 L arasındaki fark nedir?",
    query: "Stanley 1,18 L 0,89 L",
    titles: ["Stanley Quencher Termos 1,18 L", "Stanley Quencher Termos 0,89 L"],
  },
];
const DISTRACTORS = ["Apple MacBook Air M3 8GB 256GB SSD", "MacBook Air M5 uyumlu şarj adaptörü"];

beforeAll(async () => {
  db = getTestDb();
  await withOwnerClient(async (c) => {
    userId = Number(
      (
        await c.query("INSERT INTO app_user (email) VALUES ($1) RETURNING id", [
          `${run}@example.test`,
        ])
      ).rows[0].id,
    );
    merchantId = Number(
      (
        await c.query(
          `INSERT INTO merchant (slug, name, domain, source_type, trust_score)
           VALUES ($1, 'Mağaza', $2, 'xml_feed', 80) RETURNING id`,
          [run, `${run}.test`],
        )
      ).rows[0].id,
    );
    for (const [i, title] of [...CASES.flatMap((x) => x.titles), ...DISTRACTORS].entries()) {
      const key = `${run}-${i}`;
      const price = title.includes("adaptör") ? 50_000 : 1_000_000 + i * 10_000;
      const id = Number(
        (
          await c.query(
            `INSERT INTO product (slug, title, min_price, offer_count) VALUES ($1, $2, $3, 1) RETURNING id`,
            [key, title, price],
          )
        ).rows[0].id,
      );
      productIds.push(id);
      await c.query(
        `INSERT INTO offer (merchant_id, product_id, external_id, url, title_raw, current_price, in_stock)
         VALUES ($1, $2, $3, $4, $5, $6, TRUE)`,
        [merchantId, id, key, `https://${key}.test/u`, title, price],
      );
    }
  });
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await withOwnerClient(async (c) => {
    await c.query("DELETE FROM conversation WHERE user_id = $1", [userId]);
    await c.query("DELETE FROM offer WHERE product_id = ANY($1)", [productIds]);
    await c.query("DELETE FROM product WHERE id = ANY($1)", [productIds]);
    await c.query("DELETE FROM merchant WHERE id = $1", [merchantId]);
    await c.query("DELETE FROM app_user WHERE id = $1", [userId]);
  });
});

describe("karşılaştırma yönlendirmesi", () => {
  it("hata biçimi: bayrak kapalıyken birleşik sorgu model belirteçlerini atar", async () => {
    vi.stubEnv("CHAT_COMPARE_SAFE", "");
    const res = await searchByIntent(db, emptyIntent("MacBook Air M4 M5"), {
      comparisonMessage: "MacBook Air M4 mü M5 mi?",
    });
    expect(res.outcome.mode).toBe("fallback");
    expect(res.relaxed).toEqual(expect.arrayContaining(["token:m4", "token:m5"]));
  });

  it.each(CASES)("$message: iki seçenek de gerçek ürünle karşılaştırılır", async (testCase) => {
    vi.stubEnv("CHAT_COMPARE_SAFE", "on");
    const intent = emptyIntent(testCase.query);
    const res = await searchByIntent(db, intent, { comparisonMessage: testCase.message });
    expect(res.outcome.mode).toBe("results");
    expect(res.relaxed.filter((r) => r.startsWith("token:"))).toEqual([]);
    const titles = res.outcome.items.map((i) => i.title);
    for (const title of DISTRACTORS) expect(titles).not.toContain(title);
    const plan = planSafeComparison(
      testCase.message,
      res.outcome.items,
      process.env,
      comparisonOptions(testCase.message, intent),
    );
    expect(plan?.products).toHaveLength(2);
    expect(new Set(plan?.products.map((p) => p.productId)).size).toBe(2);
  });

  it("normal arama: mesaj verilse de sonuç aynı", async () => {
    vi.stubEnv("CHAT_COMPARE_SAFE", "on");
    const intent = emptyIntent("MacBook Air");
    const plain = await searchByIntent(db, intent);
    const withMessage = await searchByIntent(db, intent, { comparisonMessage: "macbook air" });
    expect(withMessage.outcome.items.map((i) => i.productId)).toEqual(
      plain.outcome.items.map((i) => i.productId),
    );
  });

  it("karşılaştırmada anlamsal sunum (sorgu vektörü) hiç çağrılmaz; normal aramada bir kez", async () => {
    vi.stubEnv("CHAT_COMPARE_SAFE", "on");
    semantic.calls = 0;
    await searchByIntent(db, emptyIntent("MacBook Air M4 M5"), {
      comparisonMessage: "MacBook Air M4 mü M5 mi?",
    });
    expect(semantic.calls).toBe(0);
    await searchByIntent(db, emptyIntent("MacBook Air"), { comparisonMessage: "macbook air" });
    expect(semantic.calls).toBe(1);
  });

  it("snapshot: tur mesajından yönlendirir; eksik seçenek yalnız sıra numarasıyla saklanır", async () => {
    vi.stubEnv("CHAT_COMPARE_SAFE", "on");
    const conversationId = await withOwnerClient(async (c) => {
      const id = (
        await c.query("INSERT INTO conversation (user_id, title) VALUES ($1, $2) RETURNING id", [
          userId,
          run,
        ])
      ).rows[0].id as string;
      await c.query(
        `INSERT INTO chat_message (conversation_id, seq, role, kind, content)
         VALUES ($1, 1, 'user', 'text', 'MacBook Air M4 mü M9 mu?')`,
        [id],
      );
      return id;
    });
    const turn = await ensureTurn(db, conversationId, 1);
    const view = await ensureViewSnapshot(db, {
      turnId: turn.id,
      viewKey: viewKeyOf("secilen", 1),
      intent: emptyIntent("MacBook Air M4 M9"),
    });
    if (view.status !== "ready") throw new Error(view.status);
    expect(view.snapshot.versions).toMatchObject({ mode: "results", compare_missing: [1] });
    const restored = searchResultFromSnapshot(view.snapshot, []);
    expect(restored.compareMissing).toEqual([1]);
    expect(restored.outcome.items.every((i) => i.title.includes("M4"))).toBe(true);
  });
});
