/**
 * Sohbet tur metrikleri (karar 0244) — gercek yerel Postgres, sahte model. Model turu, modelsiz
 * aksiyon ve snapshot aramasi birer metrik satiri yazar; yonetim ozeti yuzdelikleri hesaplar.
 */
import type { Database } from "@arilla/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getChatLatencyOverview } from "../admin/chat-latency.ts";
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
import { loadTurnSearch } from "./snapshot.ts";
import { ensureTurn } from "./turn-store.ts";

process.env.CHAT_TURNS_PER_HOUR = "200";

const run = `mt${Date.now()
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

const fakeSearch = (async () => ({
  outcome: {
    mode: "results",
    items: [card(1), card(2)],
    total: 2,
    sort: "balanced",
    trace: {
      queryNorm: "q",
      provider: "postgres",
      stage: "exact",
      stagesTried: ["exact"],
      mode: "results",
      resultCount: 2,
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

const metricRows = (turnIds: string[]) =>
  withOwnerClient(
    async (c) =>
      (
        await c.query(
          "SELECT kind, route, outcome, stage_ms, model_calls, input_tokens, output_tokens FROM chat_turn_metric WHERE turn_id = ANY($1::uuid[]) ORDER BY id",
          [turnIds],
        )
      ).rows,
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

describe("chat turn metrics (decision 0244)", () => {
  it("records model turn, structured action and view search metrics; the overview aggregates them", async () => {
    const created = await createConversation(db, { userId, message: `${run} lenovo siyah laptop` });
    if (created.status !== "created") throw new Error(created.status);
    const id = created.conversationId;
    await processPendingTurn(db, { userId, conversationId: id, interpreter });

    const turn = await ensureTurn(db, id, 1);
    const latency = await withOwnerClient(async (c) =>
      (await c.query("SELECT latency_ms FROM api_usage WHERE user_id = $1", [userId])).rows.map(
        (r) => r.latency_ms,
      ),
    );
    expect(latency).toContain(321);

    const view = await loadConversation(db, { userId, conversationId: id });
    if (!view?.currentIntent) throw new Error("no intent");
    await loadTurnSearch(
      db,
      { conversationId: id, assistantSeq: 2, tab: "secilen", intent: view.currentIntent },
      { search: fakeSearch },
    );

    const action = await submitChatAction(db, {
      userId,
      conversationId: id,
      envelope: {
        action: { kind: "remove_filter", field: "colors" },
        label: "Renk filtresini kaldır",
        source: "deterministic",
        sourceTurnId: turn.id,
        stateVersion: 1,
      },
    });
    expect(action.status).toBe("applied");
    if (action.status !== "applied") return;

    const rows = await metricRows([turn.id, action.turnId]);
    const byKind = Object.fromEntries(rows.map((r) => [r.kind, r]));
    expect(byKind.turn).toMatchObject({
      route: "free_text",
      outcome: "search",
      model_calls: 1,
      input_tokens: 40,
      output_tokens: 10,
    });
    expect(byKind.turn.stage_ms.gemini).toBeGreaterThanOrEqual(0);
    expect(byKind.turn.stage_ms.total).toBeGreaterThanOrEqual(0);
    expect(byKind.view).toMatchObject({ route: "secilen", outcome: "ok" });
    expect(byKind.view.stage_ms.search).toBeGreaterThanOrEqual(0);
    expect(byKind.action).toMatchObject({ route: "structured_action", model_calls: 0 });

    const overview = await getChatLatencyOverview(db, 1);
    expect(overview.rows.some((r) => r.kind === "turn" && r.count >= 1)).toBe(true);
    expect(overview.stages.some((s) => s.stage === "gemini")).toBe(true);
    expect(overview.modelCall.count).toBeGreaterThanOrEqual(1);
  });
});
