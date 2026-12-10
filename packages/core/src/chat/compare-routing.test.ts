import { describe, expect, it, vi } from "vitest";
import { comparisonOptions, searchComparison } from "./compare-routing.ts";
import { emptyIntent } from "./intent.ts";
import { isComparisonQuery, planSafeComparison } from "./safe-compare.ts";
import type { IntentSearchResult } from "./search-adapter.ts";

const ON = { CHAT_COMPARE_SAFE: "on" };

describe("karşılaştırma seçenekleri", () => {
  it.each([
    ["MacBook Air M4 mü M5 mi?", "MacBook Air M4 M5", ["macbook air m4", "macbook air m5"]],
    ["iPhone 15 mi iPhone 16 mı?", "iPhone 15 iPhone 16", ["iphone 15", "iphone 16"]],
    ["Samsung S24 mü S25 mi?", "Samsung S24 S25", ["samsung s24", "samsung s25"]],
    ["QCY mi Lecoo mu?", "QCY Lecoo", ["qcy", "lecoo"]],
    [
      "Philips mi Cosori mi air fryer?",
      "Philips Cosori air fryer",
      ["philips air fryer", "cosori air fryer"],
    ],
    [
      "Stanley 1,18 L ile 0,89 L arasındaki fark nedir?",
      "Stanley",
      ["stanley 1,18 l", "stanley 0,89 l"],
    ],
    ["sence iPhone 15 mi 16 mı almalıyım?", "iPhone", ["iphone 15", "iphone 16"]],
    ["m4 mü m5 mi?", "MacBook Air M4 M5", ["macbook air m4", "macbook air m5"]],
    ["iphone 15 vs. iphone 16", "iphone", ["iphone 15", "iphone 16"]],
  ])("%s", (message, query, expected) => {
    expect(comparisonOptions(message, { query }, ON)).toEqual(expected);
  });

  it.each([
    "kablosuz kulaklık",
    "kablosuz mu kulaklık",
    "stokta var mı yok mu?",
    "su geçirir mi? ses kesiyor mu?",
    "bunlardan ilki mi ikincisi mi",
    "indirimde mi değil mi",
    "çanta ile cüzdan",
    "30.000 TL altı laptop",
    "m4 mü m5 mi",
  ])("karşılaştırma yönlendirmesi yok: %s", (message) => {
    // Son örnek: ortak aile bilinmiyorsa (niyet metni boş) yönlendirilmez.
    expect(comparisonOptions(message, { query: "" }, ON)).toBeNull();
  });

  it("bayrak kapalıyken hiçbir mesaj yönlendirilmez", () => {
    expect(comparisonOptions("iPhone 15 mi iPhone 16 mı?", { query: "x" }, {})).toBeNull();
    expect(isComparisonQuery("iPhone 15 mi iPhone 16 mı?")).toBe(true);
  });
});

let nextId = 1;
const item = (title: string, minPrice = 100_000, categoryPath: string | null = null) => ({
  productId: nextId++,
  title,
  minPrice,
  brandName: null,
  categoryPath,
  match: { tier: "close" as const, score: 1, stage: "exact" as const, relaxed: [], missing: [] },
});
const result = (items: ReturnType<typeof item>[], relaxed: string[] = []) =>
  ({
    outcome: {
      mode: "fallback",
      items,
      total: items.length,
      sort: "balanced",
      trace: { relaxed: [], truncated: false },
    },
    droppedForPrice: 0,
    notes: [],
    relaxed,
  }) as unknown as IntentSearchResult;

describe("seçenek başına arama", () => {
  const options = ["macbook air m4", "macbook air m5"];
  const intent = { ...emptyIntent("MacBook Air M4 M5"), brand: "Apple" };

  it("seçenekler ayrı aranır, karıştırılır; başka model ve aksesuar elenir", async () => {
    const search = vi.fn(async (asked: { query: string }) =>
      asked.query.endsWith("m4")
        ? result([item("Apple MacBook Air M4 16GB"), item("Apple MacBook Air M3 8GB")])
        : result(
            [
              item("MacBook Air M5 uyumlu şarj adaptörü", 50_000),
              item("Apple MacBook Air M5 24GB"),
              item("Apple MacBook Air M5 16GB"),
            ],
            ["token:m5", "color"],
          ),
    );
    const merged = await searchComparison(intent, options, search, 30);
    expect(search.mock.calls.map(([i]) => i)).toEqual([
      { ...intent, query: "macbook air m4", brand: null },
      { ...intent, query: "macbook air m5", brand: null },
    ]);
    expect(merged?.outcome.items.map((i) => i.title)).toEqual([
      "Apple MacBook Air M4 16GB",
      "Apple MacBook Air M5 24GB",
      "Apple MacBook Air M5 16GB",
    ]);
    expect(merged?.outcome.mode).toBe("results");
    expect(merged?.relaxed).toEqual(["color"]);
    expect(merged?.compareMissing).toBeUndefined();
    const plan = planSafeComparison(
      "MacBook Air M4 mü M5 mi?",
      merged?.outcome.items ?? [],
      ON,
      options,
    );
    expect(plan?.products).toHaveLength(2);
  });

  it("modeli olmayan taraf sessizce atılmaz: sıra numarasıyla bildirilir", async () => {
    const merged = await searchComparison(
      intent,
      options,
      async (asked) =>
        result(asked.query.endsWith("m4") ? [item("Apple MacBook Air M4 16GB")] : []),
      30,
    );
    expect(merged?.compareMissing).toEqual([1]);
    expect(merged?.outcome.items).toHaveLength(1);
  });

  it("hiç eşleşme yoksa ya da sözcük seçeneğinde tek taraf varsa bugünkü aramaya bırakılır", async () => {
    expect(await searchComparison(intent, options, async () => result([]), 30)).toBeNull();
    expect(
      await searchComparison(
        intent,
        ["kulaklık siyah", "kulaklık beyaz"],
        async (asked) => result(asked.query.endsWith("siyah") ? [item("Siyah Kulaklık")] : []),
        30,
      ),
    ).toBeNull();
  });

  it("başka model (16e, 16GB) eşleşmez; istenmemiş sürüm eki temsilci olmaz", () => {
    const items = [
      item("Apple iPhone 15 128GB", 4_000_000),
      item("Apple iPhone 15 Plus 128GB", 3_900_000),
      item("Apple iPhone 16e 128GB", 3_000_000),
      item("Apple iPhone 14 16GB", 2_000_000),
      item("Apple iPhone16 128GB", 5_000_000),
    ];
    const plan = planSafeComparison("iPhone 15 mi iPhone 16 mı?", items, ON);
    expect(plan?.products.map((p) => p.productId)).toEqual([
      items[0]?.productId,
      items[4]?.productId,
    ]);
  });

  it("temsilci en ucuz ama başka kategorideki ürün olamaz", () => {
    const items = [
      item("Apple iPhone 15 128 GB", 4_000_000, "elektronik/telefon"),
      item("Apple iPhone 16 128 GB", 5_000_000, "elektronik/telefon"),
      item("iPhone 15 lens seti", 20_000, "elektronik/aksesuar"),
    ];
    const plan = planSafeComparison("iPhone 15 mi iPhone 16 mı?", items, ON);
    expect(plan?.products.map((p) => p.productId)).toEqual([
      items[0]?.productId,
      items[1]?.productId,
    ]);
  });
});
