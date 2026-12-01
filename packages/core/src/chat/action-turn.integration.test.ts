/**
 * Yapilandirilmis aksiyon turu (karar 0233) — gercek yerel Postgres, sahte model ve sahte arama.
 * Aksiyon modele gitmez; uydurma urun kimligi, bayat surum ve tekrar istek reddedilir.
 */
import type { Database } from "@arilla/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { SearchResultItem } from "../search/result-types.ts";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import type { ChatInterpreter } from "./interpreter.ts";
import type { searchByIntent } from "./search-adapter.ts";
import {
  createConversation,
  loadConversation,
  processPendingTurn,
  submitChatAction,
} from "./service.ts";
import { ensureViewSnapshot } from "./snapshot.ts";
import { ensureTurn, loadTurn, viewKeyOf } from "./turn-store.ts";

process.env.CHAT_TURNS_PER_HOUR = "200";

// Yalniz harf: rakamli-harfli metin gizlilik suzgecine takilir ve sahte model atlanir (gecici kirmizi).
const run = `at${Date.now()
  .toString(36)
  .replace(/[0-9]/g, (d) => "abcdefghij"[Number(d)] ?? "x")}`;
let db: Database;
let userId = 0;
const USAGE = { inputTokens: 5, outputTokens: 5, thoughtTokens: 0, totalTokens: 10 };

function scripted(values: unknown[]): ChatInterpreter {
  const queue = [...values];
  return {
    modelVersion: "test-model",
    async interpret(_request, opts) {
      opts?.onCall?.({ modelVersion: "test-model", httpStatus: 200, usage: USAGE });
      return { value: queue.shift(), usage: USAGE, modelVersion: "test-model" };
    },
  };
}

const card = (id: number): SearchResultItem => ({
  productId: id,
  publicId: `p${id}`,
  slug: `s${id}`,
  title: `Ürün ${id}`,
  primaryImageUrl: null,
  minPrice: 1000,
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

const fakeSearch = (ids: number[]) =>
  (async () => ({
    outcome: {
      mode: "results",
      items: ids.map(card),
      total: ids.length,
      sort: "balanced",
      trace: {
        queryNorm: "q",
        provider: "postgres",
        stage: "exact",
        stagesTried: ["exact"],
        mode: "results",
        resultCount: ids.length,
        fallbackReason: null,
        relaxed: [],
        latencyMs: 1,
        truncated: false,
      },
    },
    droppedForPrice: 0,
    notes: [],
    relaxed: [],
  })) as unknown as typeof searchByIntent;

const usageRows = () =>
  withOwnerClient(async (c) => {
    const r = await c.query("SELECT count(*)::int AS n FROM api_usage WHERE user_id = $1", [
      userId,
    ]);
    return r.rows[0].n as number;
  });

/** Bir arama turu olan konusma; doner: id, gecerli turun kimligi ve surumu. */
async function searchedConversation() {
  const created = await createConversation(db, {
    userId,
    message: `${run} lenovo laptop siyah 30.000 TL altı`,
  });
  if (created.status !== "created") throw new Error(created.status);
  const id = created.conversationId;
  await processPendingTurn(db, {
    userId,
    conversationId: id,
    interpreter: scripted([
      {
        action: "search",
        message: "Arıyorum.",
        question: null,
        intent: {
          reset: false,
          remove: [],
          query: `${run} laptop`,
          brand: "Lenovo",
          colors: ["siyah"],
          priceMax: 30000,
        },
      },
    ]),
  });
  const view = await loadConversation(db, { userId, conversationId: id });
  if (!view) throw new Error("not found");
  const searchSeq = Math.max(
    ...view.messages.filter((m) => m.role === "assistant" && m.kind === "search").map((m) => m.seq),
  );
  const turn = await ensureTurn(db, id, searchSeq - 1);
  return { id, turnId: turn.id, version: searchSeq - 1 };
}

const envelope = (action: unknown, turnId: string, version: number, label = "Uygula") => ({
  action,
  label,
  source: "deterministic",
  sourceTurnId: turnId,
  stateVersion: version,
});

beforeAll(async () => {
  db = getTestDb();
  userId = await withOwnerClient(async (c) => {
    const r = await c.query("INSERT INTO app_user (email) VALUES ($1) RETURNING id", [
      `${run}@example.test`,
    ]);
    return Number(r.rows[0].id);
  });
});

beforeEach(() => {
  process.env.CHAT_DISCOVERY_ENABLED = "true";
  process.env.CHAT_TURN_V3 = "true";
});

afterEach(() => {
  delete process.env.CHAT_TURN_V3;
});

afterAll(async () => {
  await withOwnerClient(async (c) => {
    await c.query("DELETE FROM conversation WHERE user_id = $1", [userId]);
    await c.query("DELETE FROM api_usage WHERE user_id = $1", [userId]);
    await c.query("DELETE FROM app_user WHERE id = $1", [userId]);
  });
});

describe("submitChatAction (decision 0233)", () => {
  it("is disabled unless CHAT_TURN_V3 is on", async () => {
    delete process.env.CHAT_TURN_V3;
    const result = await submitChatAction(db, {
      userId,
      conversationId: "11111111-2222-4333-8444-555555555555",
      envelope: {},
    });
    expect(result).toEqual({ status: "disabled" });
  });

  it("applies a filter change without any model call and records a structured turn", async () => {
    const conv = await searchedConversation();
    const before = await usageRows();
    const result = await submitChatAction(db, {
      userId,
      conversationId: conv.id,
      envelope: envelope(
        { kind: "remove_filter", field: "colors", value: "siyah" },
        conv.turnId,
        conv.version,
        "Siyah filtresini kaldır",
      ),
    });
    expect(result.status).toBe("applied");
    expect(await usageRows()).toBe(before);
    const view = await loadConversation(db, { userId, conversationId: conv.id });
    if (!view) throw new Error("not found");
    expect(view.currentIntent).toMatchObject({ brand: "Lenovo", colors: [], priceMax: 30000 });
    const userMessage = view.messages.at(-2);
    expect(userMessage).toMatchObject({ role: "user", content: "Siyah filtresini kaldır" });
    if (result.status === "applied") {
      expect(await loadTurn(db, result.turnId)).toMatchObject({
        route: "structured_action",
        state: "done",
        outcome: "ok",
      });
    }
  });

  it("rejects a stale source turn and a stale state version", async () => {
    const conv = await searchedConversation();
    const action = { kind: "set_sort", sort: "cheapest" };
    expect(
      await submitChatAction(db, {
        userId,
        conversationId: conv.id,
        envelope: envelope(action, "11111111-2222-4333-8444-555555555555", conv.version),
      }),
    ).toEqual({ status: "rejected", reason: "stale" });
    expect(
      await submitChatAction(db, {
        userId,
        conversationId: conv.id,
        envelope: envelope(action, conv.turnId, conv.version + 2),
      }),
    ).toEqual({ status: "rejected", reason: "stale" });
  });

  it("accepts product ids only from the turn snapshot", async () => {
    const conv = await searchedConversation();
    const compare = { kind: "compare", productIds: [7, 8] };
    expect(
      await submitChatAction(db, {
        userId,
        conversationId: conv.id,
        envelope: envelope(compare, conv.turnId, conv.version),
      }),
    ).toEqual({ status: "rejected", reason: "unknown_product" });

    const view = await loadConversation(db, { userId, conversationId: conv.id });
    if (!view?.currentIntent) throw new Error("no intent");
    await ensureViewSnapshot(
      db,
      { turnId: conv.turnId, viewKey: viewKeyOf("secilen", 1), intent: view.currentIntent },
      { search: fakeSearch([7, 8, 9]) },
    );
    expect(
      await submitChatAction(db, {
        userId,
        conversationId: conv.id,
        envelope: envelope(compare, conv.turnId, conv.version),
      }),
    ).toEqual({ status: "tool", tool: "compare", productIds: [7, 8] });
  });

  it("deduplicates by request key and starts an independent search without old filters", async () => {
    const conv = await searchedConversation();
    const env = envelope(
      { kind: "new_search", query: "parfüm" },
      conv.turnId,
      conv.version,
      "Parfüm ara",
    );
    const first = await submitChatAction(db, {
      userId,
      conversationId: conv.id,
      envelope: env,
      requestKey: `${run}-k1`,
    });
    expect(first.status).toBe("applied");
    expect(
      await submitChatAction(db, {
        userId,
        conversationId: conv.id,
        envelope: env,
        requestKey: `${run}-k1`,
      }),
    ).toEqual({ status: "duplicate" });
    const view = await loadConversation(db, { userId, conversationId: conv.id });
    if (!view) throw new Error("not found");
    expect(view.currentIntent).toMatchObject({
      query: "parfüm",
      brand: null,
      colors: [],
      priceMax: null,
    });
  });

  it("rejects malformed envelopes before touching the conversation", async () => {
    const conv = await searchedConversation();
    expect(
      await submitChatAction(db, {
        userId,
        conversationId: conv.id,
        envelope: envelope(
          { kind: "set_price", minKurus: -5, maxKurus: null },
          conv.turnId,
          conv.version,
        ),
      }),
    ).toEqual({ status: "invalid_input" });
  });
});
