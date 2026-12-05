/**
 * Takip onerileri (plan F3, karar 0246) — gercek yerel Postgres, sahte model. Snapshot'tan turetilen
 * her oneri sunucu dogrulamasindan gecer ve tiklamasi model cagirmaz (`api_usage` degismez).
 */
import type { Database } from "@arilla/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { SearchResultItem } from "../search/result-types.ts";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import { buildFollowUps } from "./follow-ups.ts";
import type { ChatInterpreter } from "./interpreter.ts";
import type { searchByIntent } from "./search-adapter.ts";
import {
  createConversation,
  loadConversation,
  processPendingTurn,
  submitChatAction,
} from "./service.ts";
import { loadTurnSearch } from "./snapshot.ts";
import { ensureTurn } from "./turn-store.ts";

process.env.CHAT_TURNS_PER_HOUR = "200";

const run = `fu${Date.now()
  .toString(36)
  .replace(/[0-9]/g, (d) => "abcdefghij"[Number(d)] ?? "x")}`;
let db: Database;
let userId = 0;
const USAGE = { inputTokens: 40, outputTokens: 8, thoughtTokens: 2, totalTokens: 50 };

const interpreter: ChatInterpreter = {
  modelVersion: "test-model",
  async interpret(_request, opts) {
    opts?.onCall?.({ modelVersion: "test-model", httpStatus: 200, usage: USAGE, latencyMs: 321 });
    return {
      value: {
        action: "search",
        message: "Arıyorum.",
        question: null,
        intent: {
          reset: false,
          remove: [],
          query: `${run} laptop`,
          brand: "Lenovo",
          colors: ["siyah"],
        },
      },
      usage: USAGE,
      modelVersion: "test-model",
    };
  },
};

const card = (id: number): SearchResultItem => ({
  productId: id,
  publicId: `p${id}`,
  slug: `s${id}`,
  title: `Ürün ${id}`,
  primaryImageUrl: null,
  minPrice: id * 100_000,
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

const fakeSearch = (async () => ({
  outcome: {
    mode: "results",
    items: [1, 2, 3, 4, 5, 6, 7, 8].map(card),
    total: 8,
    sort: "balanced",
    trace: {
      queryNorm: "q",
      provider: "postgres",
      stage: "exact",
      stagesTried: ["exact"],
      mode: "results",
      resultCount: 8,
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

const usageCount = () =>
  withOwnerClient(async (c) =>
    Number(
      (await c.query("SELECT count(*) FROM api_usage WHERE user_id = $1", [userId])).rows[0].count,
    ),
  );

beforeAll(async () => {
  db = getTestDb();
  userId = await withOwnerClient(async (c) =>
    Number(
      (
        await c.query("INSERT INTO app_user (email) VALUES ($1) RETURNING id", [
          `${run}@example.test`,
        ])
      ).rows[0].id,
    ),
  );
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

describe("follow-ups (plan F3, decision 0246)", () => {
  it("every suggestion passes server validation and clicking it calls no model", async () => {
    const created = await createConversation(db, { userId, message: `${run} lenovo siyah laptop` });
    if (created.status !== "created") throw new Error(created.status);
    const id = created.conversationId;
    await processPendingTurn(db, { userId, conversationId: id, interpreter });
    const turn = await ensureTurn(db, id, 1);
    const view = await loadConversation(db, { userId, conversationId: id });
    if (!view?.currentIntent) throw new Error("no intent");
    const loaded = await loadTurnSearch(
      db,
      { conversationId: id, assistantSeq: 2, tab: "secilen", intent: view.currentIntent },
      { search: fakeSearch },
    );
    const followUps = buildFollowUps(loaded.result.outcome.items, view.currentIntent);
    expect(followUps.map((f) => f.kind)).toEqual(["budget", "cheaper", "compare"]);

    const before = await usageCount();
    const budget = followUps[0];
    if (!budget) throw new Error("no budget");
    const applied = await submitChatAction(db, {
      userId,
      conversationId: id,
      envelope: {
        action: budget.action,
        label: budget.label,
        source: "deterministic",
        sourceTurnId: turn.id,
        stateVersion: 1,
      },
    });
    expect(applied.status).toBe("applied");
    expect(await usageCount()).toBe(before);

    const compare = followUps.find((f) => f.kind === "compare");
    // Karsilastirma kaynak turun snapshot'indaki urunlerle dogrulanir (eski tur: bayat).
    const stale = await submitChatAction(db, {
      userId,
      conversationId: id,
      envelope: {
        action: compare?.action,
        label: compare?.label,
        source: "deterministic",
        sourceTurnId: turn.id,
        stateVersion: 1,
      },
    });
    expect(stale.status).toBe("rejected");
    expect(await usageCount()).toBe(before);
  });

  it("a facet suggestion (add_attribute) applies without a model call", async () => {
    const created = await createConversation(db, { userId, message: `${run} kablosuz kulaklik` });
    if (created.status !== "created") throw new Error(created.status);
    const id = created.conversationId;
    await processPendingTurn(db, { userId, conversationId: id, interpreter });
    const turn = await ensureTurn(db, id, 1);
    const before = await usageCount();
    const applied = await submitChatAction(db, {
      userId,
      conversationId: id,
      envelope: {
        action: { kind: "add_attribute", key: "connectivity", value: "kablosuz" },
        label: "kablosuz olanları göster",
        source: "deterministic",
        sourceTurnId: turn.id,
        stateVersion: 1,
      },
    });
    expect(applied.status).toBe("applied");
    expect(await usageCount()).toBe(before);
    const view = await loadConversation(db, { userId, conversationId: id });
    expect(view?.currentIntent?.attributes.connectivity).toBe("kablosuz");
  });
});
