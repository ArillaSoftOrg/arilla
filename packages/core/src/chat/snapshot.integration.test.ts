/**
 * Gorunum snapshot'i (karar 0233) — gercek yerel Postgres, sahte arama. Bir gorunumun aramasi
 * eszamanli isteklerde bile BIR kez kosar; basarisizlik kalicidir ve yalniz acik istekle yeniden denenir (0346).
 */
import type { Database } from "@arilla/db";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SearchResultItem } from "../search/result-types.ts";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import { emptyIntent } from "./intent.ts";
import { IntentSearchTimeoutError, type searchByIntent } from "./search-adapter.ts";
import { ensureViewSnapshot, loadTurnSearch } from "./snapshot.ts";
import {
  claimSearchView,
  ensureTurn,
  failSearchView,
  requestSearchRetry,
  viewKeyOf,
} from "./turn-store.ts";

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

  const failing = (error: Error = new IntentSearchTimeoutError()) =>
    (async () => {
      throw error;
    }) as unknown as typeof searchByIntent;
  const ask = (conversationId: string, user = userId) =>
    requestSearchRetry(db, { userId: user, conversationId, messageSeq: 2, tab: "secilen" });

  it("a failure is sticky: reloads and other tabs read it without searching (0346)", async () => {
    const turn = await newTurn();
    const input = { turnId: turn.id, viewKey: viewKeyOf("secilen", 1), intent };
    expect(await ensureViewSnapshot(db, input, { search: failing() })).toMatchObject({
      status: "failed",
      computed: true,
      failure: { reason: "search_timeout", attempt: 1 },
    });
    const { search, calls } = fakeSearch(2);
    let paid = 0;
    const reloads = await Promise.all(
      Array.from({ length: 6 }, () =>
        ensureViewSnapshot(db, input, { search, onCompute: () => (paid += 1) }),
      ),
    );
    expect(calls.count).toBe(0);
    expect(paid).toBe(0);
    for (const res of reloads) expect(res).toMatchObject({ status: "failed", computed: false });
  });

  it("double click and two tabs produce exactly one retry, with a different strategy (0346)", async () => {
    const turn = await newTurn();
    const input = { turnId: turn.id, viewKey: viewKeyOf("secilen", 1), intent };
    await ensureViewSnapshot(db, input, { search: failing() });
    const asks = await Promise.all(Array.from({ length: 5 }, () => ask(turn.conversationId)));
    expect(asks.filter((s) => s === "requested")).toHaveLength(1);
    expect(asks.filter((s) => s === "already")).toHaveLength(4);

    const { search: inner, calls } = fakeSearch(2, 120);
    const strategies: unknown[] = [];
    const attempts: number[] = [];
    const search = ((d, i, o) => {
      strategies.push(o?.strategy);
      return inner(d, i, o);
    }) as typeof searchByIntent;
    const renders = await Promise.all(
      Array.from({ length: 5 }, () =>
        ensureViewSnapshot(db, input, { search, onCompute: (n) => attempts.push(n) }),
      ),
    );
    expect(calls.count).toBe(1);
    expect(strategies).toEqual(["narrow"]);
    // Ucretli paralel is yalniz `attempt === 1` iken baslar; tekrar 2 numaradir.
    expect(attempts).toEqual([2]);
    expect(renders.filter((r) => r.status === "ready" && r.computed)).toHaveLength(1);
    expect(await ask(turn.conversationId)).toBe("already");
  });

  it("stops offering retries after the cap and rejects other users (0346)", async () => {
    const turn = await newTurn();
    const input = { turnId: turn.id, viewKey: viewKeyOf("secilen", 1), intent };
    const broken = failing(new Error("db"));
    await ensureViewSnapshot(db, input, { search: broken });
    expect(await ask(turn.conversationId, userId + 1_000_000)).toBe("not_found");
    for (const attempt of [2, 3]) {
      expect(await ask(turn.conversationId)).toBe("requested");
      expect(await ensureViewSnapshot(db, input, { search: broken })).toMatchObject({
        status: "failed",
        failure: { reason: "service_error", attempt },
      });
    }
    expect(await ask(turn.conversationId)).toBe("exhausted");
  });

  it("a cut scan is stored as incomplete, never as a genuine zero (0346)", async () => {
    const turn = await newTurn();
    const { search: zero } = fakeSearch(0);
    const cut = (async (...args: Parameters<typeof searchByIntent>) => {
      const res = await zero(...args);
      return {
        ...res,
        outcome: {
          ...res.outcome,
          trace: { ...res.outcome.trace, truncated: true, exactCompleted: true },
        },
      };
    }) as typeof searchByIntent;
    const load = () =>
      loadTurnSearch(
        db,
        { conversationId: turn.conversationId, assistantSeq: 2, tab: "secilen", intent },
        { search: cut },
      );
    await expect(load()).rejects.toMatchObject({ reason: "incomplete", canRetry: true });
    await expect(load()).rejects.toMatchObject({ reason: "incomplete" });
    const rows = await db.execute<{ outcome: string; n: number }>(
      sql`SELECT outcome, count(*)::int AS n FROM chat_turn_metric WHERE turn_id = ${turn.id}::uuid GROUP BY 1`,
    );
    expect(rows.rows).toEqual([{ outcome: "incomplete", n: 1 }]);
  });

  it("a crashed search is taken over once stale and counts as an attempt (0346)", async () => {
    const turn = await newTurn();
    const key = viewKeyOf("secilen", 1);
    expect(await claimSearchView(db, turn.id, key, 11)).toMatchObject({ status: "claimed" });
    expect(await claimSearchView(db, turn.id, key, 12)).toEqual({ status: "busy" });
    await db.execute(
      sql`UPDATE chat_turn_result SET claimed_at = now() - interval '5 minutes' WHERE turn_id = ${turn.id}::uuid`,
    );
    expect(await claimSearchView(db, turn.id, key, 13)).toMatchObject({
      status: "claimed",
      attempt: 2,
      strategy: "standard",
    });
    expect(await failSearchView(db, turn.id, key, 11, "service_error")).toBe(false);
  });

  it("reports a search running elsewhere as still running, not as a timeout (0346)", async () => {
    const turn = await newTurn();
    await claimSearchView(db, turn.id, viewKeyOf("secilen", 1), 21);
    await expect(
      loadTurnSearch(
        db,
        { conversationId: turn.conversationId, assistantSeq: 2, tab: "secilen", intent },
        { search: failing(), maxWaitMs: 100, pollMs: 50 },
      ),
    ).rejects.toMatchObject({ reason: "still_running" });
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
