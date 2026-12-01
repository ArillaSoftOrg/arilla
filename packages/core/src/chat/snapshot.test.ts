import { describe, expect, it } from "vitest";
import type { SearchResultItem } from "../search/result-types.ts";
import { emptyIntent } from "./intent.ts";
import type { IntentSearchResult } from "./search-adapter.ts";
import {
  classifySearchOutcome,
  intentHash,
  itemsFromSnapshot,
  SNAPSHOT_SEARCH_VERSION,
  searchResultFromSnapshot,
  snapshotFromSearch,
} from "./snapshot.ts";

const item = (id: number, extra: Partial<SearchResultItem> = {}): SearchResultItem => ({
  productId: id,
  publicId: `pub-${id}`,
  slug: `urun-${id}`,
  title: `Ürün ${id}`,
  primaryImageUrl: null,
  minPrice: 100_000 * id,
  brandName: "Marka",
  categoryPath: "elektronik",
  merchantTrustScore: 0.9,
  inStock: true,
  currentPercentile: 40,
  listPriceInflated: false,
  offerCount: 2,
  score: 0.5,
  merchantName: id % 2 === 0 ? "Mağaza A" : "Mağaza B",
  ...extra,
});

function result(
  items: SearchResultItem[],
  opts: { truncated?: boolean; capped?: boolean } = {},
): IntentSearchResult {
  return {
    outcome: {
      mode: items.length > 0 ? "results" : "empty",
      items: items as IntentSearchResult["outcome"]["items"],
      total: items.length,
      ...(opts.capped ? { totalCapped: true } : {}),
      sort: "balanced",
      trace: {
        queryNorm: "q",
        provider: "postgres",
        stage: "exact",
        stagesTried: ["exact"],
        mode: items.length > 0 ? "results" : "empty",
        resultCount: items.length,
        fallbackReason: null,
        relaxed: [],
        latencyMs: 10,
        truncated: opts.truncated ?? false,
      },
    },
    droppedForPrice: 0,
    notes: [],
    relaxed: [],
  };
}

describe("classifySearchOutcome", () => {
  it("separates ok, partial, genuine zero and timeout", () => {
    expect(classifySearchOutcome(result([item(1)]))).toBe("ok");
    expect(classifySearchOutcome(result([item(1)], { truncated: true }))).toBe("partial");
    expect(classifySearchOutcome(result([]))).toBe("no_results");
    // Karar 0206: kesilmis bos sonuc gercek sifir degildir.
    expect(classifySearchOutcome(result([], { truncated: true }))).toBe("timeout");
  });
});

describe("snapshotFromSearch / itemsFromSnapshot", () => {
  const intent = { ...emptyIntent("laptop"), priceMax: 30000 };

  it("keeps ranked verified cards with price in kurus and a version stamp", () => {
    const data = snapshotFromSearch(
      result([item(1), item(2), item(3)], { capped: true }),
      intent,
      null,
    );
    expect(data.items.map((i) => [i.productId, i.rank, i.priceKurus])).toEqual([
      [1, 1, 100_000],
      [2, 2, 200_000],
      [3, 3, 300_000],
    ]);
    expect(data.storeCount).toBe(2);
    expect(data.totalKind).toBe("at_least");
    expect(data.outcome).toBe("ok");
    expect(data.versions).toMatchObject({
      search_version: SNAPSHOT_SEARCH_VERSION,
      intent_hash: intentHash(intent),
    });
  });

  it("round-trips the display card without the live catalog", () => {
    const foreign = item(4, {
      minPrice: null,
      foreignPrice: { originalMinor: 1999, currency: "USD", fxDate: null },
    });
    const data = snapshotFromSearch(result([item(1), foreign]), intent, null);
    expect(data.items[1]?.currency).toBe("USD");
    const cards = itemsFromSnapshot({
      ...data,
      turnId: "t",
      viewKey: "secilen:1",
      completedAt: new Date(),
    });
    expect(cards[0]).toMatchObject({ productId: 1, title: "Ürün 1", minPrice: 100_000 });
    expect(cards[1]).toMatchObject({
      productId: 4,
      minPrice: null,
      foreignPrice: { originalMinor: 1999, currency: "USD", fxDate: null },
    });
  });

  it("intent hash is stable and changes with the intent", () => {
    expect(intentHash(intent)).toBe(intentHash({ ...intent }));
    expect(intentHash(intent)).not.toBe(intentHash({ ...intent, priceMax: 25000 }));
  });
});

describe("searchResultFromSnapshot", () => {
  it("rebuilds the result block input from the stored snapshot (no live search)", () => {
    const intent = emptyIntent("laptop");
    const data = snapshotFromSearch(result([item(1), item(2)], { truncated: true }), intent, null);
    const rebuilt = searchResultFromSnapshot(
      { ...data, turnId: "t", viewKey: "secilen:1", completedAt: new Date() },
      [],
    );
    expect(rebuilt.outcome.mode).toBe("results");
    expect(rebuilt.outcome.items.map((i) => i.productId)).toEqual([1, 2]);
    expect(rebuilt.outcome.items[0]?.match.tier).toBe("exact");
    expect(rebuilt.outcome.trace.truncated).toBe(true);
    expect(rebuilt.droppedForPrice).toBe(0);
  });
});
