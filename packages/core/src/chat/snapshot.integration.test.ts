/**
 * Gorunum snapshot'i (karar 0233) — gercek yerel Postgres, sahte arama. Bir gorunumun aramasi
 * eszamanli isteklerde bile BIR kez kosar; zaman asimi `ready` yazilmaz ve yeniden denenebilir.
 */
import type { Database } from "@arilla/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SearchResultItem } from "../search/result-types.ts";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import { emptyIntent } from "./intent.ts";
import { IntentSearchTimeoutError, type searchByIntent } from "./search-adapter.ts";
import { ensureViewSnapshot, loadTurnSearch } from "./snapshot.ts";
import { ensureTurn, viewKeyOf } from "./turn-store.ts";

const run = `sn${Date.now().toString(36)}`;
let db: Database;
let userId = 0;

const item = (id: number): SearchResultItem => ({
  productId: id,
  publicId: `p${id}`,
  slug: `s${id}`,
  title: `Ürün ${id}`,
  primaryImageUrl: null,
  minPrice: 1000 * id,
  brandName: null,
  categoryPath: null,
  merchantTrustScore: null,
  inStock: true,
  currentPercentile: null,
  listPriceInflated: false,
  offerCount: 1,
  score: 1,
  merchantName: "Mağaza",
});

function fakeSearch(n: number, delayMs = 50) {
  const calls = { count: 0 };
  const search = (async () => {
    calls.count += 1;
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    const items = Array.from({ length: n }, (_, i) => item(i + 1));
    return {
      outcome: {
        mode: n > 0 ? "results" : "empty",
        items,
        total: n,
        sort: "balanced",
        trace: {
          queryNorm: "q",
          provider: "postgres",
          stage: "exact",
          stagesTried: ["exact"],
          mode: n > 0 ? "results" : "empty",
          resultCount: n,
          fallbackReason: null,
          relaxed: [],
          latencyMs: delayMs,
          truncated: false,
        },
      },
      droppedForPrice: 0,
      notes: [],
      relaxed: [],
    };
  }) as unknown as typeof searchByIntent;
  return { search, calls };
}

async function newTurn() {
  const conv = await withOwnerClient(async (c) => {
    const r = await c.query(
      "INSERT INTO conversation (user_id, title) VALUES ($1, $2) RETURNING id",
      [userId, run],
    );
    return r.rows[0].id as string;
  });
  return ensureTurn(db, conv, 1);
}

beforeAll(async () => {
  db = getTestDb();
  userId = await withOwnerClient(async (c) => {
    const r = await c.query("INSERT INTO app_user (email) VALUES ($1) RETURNING id", [
      `${run}@example.test`,
    ]);
    return Number(r.rows[0].id);
  });
});

afterAll(async () => {
  await withOwnerClient(async (c) => {
    await c.query("DELETE FROM conversation WHERE user_id = $1", [userId]);
    await c.query("DELETE FROM app_user WHERE id = $1", [userId]);
  });
});

describe("ensureViewSnapshot (decision 0233)", () => {
  const intent = emptyIntent("laptop");

  it("runs the search once for concurrent renders and serves the stored result afterwards", async () => {
    const turn = await newTurn();
    const { search, calls } = fakeSearch(3, 120);
    const key = viewKeyOf("secilen", 1);
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        ensureViewSnapshot(db, { turnId: turn.id, viewKey: key, intent }, { search }),
      ),
    );
    expect(calls.count).toBe(1);
    expect(results.filter((r) => r.status === "ready")).toHaveLength(1);
    expect(results.filter((r) => r.status === "busy")).toHaveLength(4);

    const again = await ensureViewSnapshot(
      db,
      { turnId: turn.id, viewKey: key, intent },
      { search },
    );
    expect(again).toMatchObject({ status: "ready", computed: false });
    expect(calls.count).toBe(1);
    if (again.status === "ready")
      expect(again.snapshot.items.map((i) => i.productId)).toEqual([1, 2, 3]);
  });

  it("stores a genuine zero as no_results", async () => {
    const turn = await newTurn();
    const { search } = fakeSearch(0);
    const res = await ensureViewSnapshot(
      db,
      { turnId: turn.id, viewKey: viewKeyOf("secilen", 1), intent },
      { search },
    );
    expect(res.status === "ready" && res.snapshot.outcome).toBe("no_results");
  });

  it("does not freeze a timeout: the claim fails and a later render retries", async () => {
    const turn = await newTurn();
    const key = viewKeyOf("firsat", 1);
    const failing = (async () => {
      throw new IntentSearchTimeoutError();
    }) as unknown as typeof searchByIntent;
    expect(
      await ensureViewSnapshot(db, { turnId: turn.id, viewKey: key, intent }, { search: failing }),
    ).toEqual({ status: "timeout" });
    const { search, calls } = fakeSearch(2);
    const retry = await ensureViewSnapshot(
      db,
      { turnId: turn.id, viewKey: key, intent },
      { search },
    );
    expect(retry.status).toBe("ready");
    expect(calls.count).toBe(1);
  });

  it("loadTurnSearch: concurrent blocks wait for one search and share the result", async () => {
    const turn = await newTurn();
    const { search, calls } = fakeSearch(4, 150);
    let starts = 0;
    const load = () =>
      loadTurnSearch(
        db,
        { conversationId: turn.conversationId, assistantSeq: 2, tab: "secilen", intent },
        { search, onCompute: () => (starts += 1), pollMs: 50, maxWaitMs: 5000 },
      );
    const [a, b, c] = await Promise.all([load(), load(), load()]);
    expect(calls.count).toBe(1);
    expect(starts).toBe(1);
    expect([a, b, c].filter((r) => r.computed)).toHaveLength(1);
    for (const r of [a, b, c]) {
      expect(r.turnId).toBe(turn.id);
      expect(r.result.outcome.items.map((i) => i.productId)).toEqual([1, 2, 3, 4]);
    }
  });
});
