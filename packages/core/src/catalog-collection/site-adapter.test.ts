import assert from "node:assert/strict";
import { test } from "vitest";
import { adapterForUrl, isCollectibleUrl, SITE_ADAPTERS } from "./site-adapter.ts";
import { COLLECTION_SOURCES } from "./sources.ts";
import { type CapturedPage, planRelayBatch } from "./trendyol-relay.ts";

test("every browser_extension source has an adapter", () => {
  for (const s of COLLECTION_SOURCES.filter((x) => x.method === "browser_extension")) {
    assert.ok(
      SITE_ADAPTERS.some((a) => a.id === s.id),
      s.id,
    );
  }
});

test("unknown origins are not collectible", () => {
  assert.equal(adapterForUrl("https://www.example.com/a/b-p-1"), null);
  assert.equal(isCollectibleUrl("https://www.example.com/a/b-p-1"), false);
  assert.equal(isCollectibleUrl("https://www.trendyol.com/a/b-p-1"), true);
});

test("a page of another site does not enter the open run", () => {
  const capture: CapturedPage = {
    captureId: "capture-0001",
    url: "https://www.trendyol.com/a/b-p-1",
    capturedAt: "2026-12-04T00:00:00.000Z",
    page: {
      kind: "product_page",
      unitKey: "1",
      items: [],
      rawCount: 0,
      structureFound: true,
      dropped: {},
    },
  };
  const state = {
    runId: 1,
    source: "other",
    requestsMade: 0,
    maxRequests: 5,
    processedCaptures: new Set<string>(),
    sentProducts: new Set<string>(),
  };
  const plan = planRelayBatch(state, [capture]);
  assert.equal(plan.batch, null);
  assert.equal(state.requestsMade, 0);
});
