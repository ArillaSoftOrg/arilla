/**
 * Snapshot analizi (karar 0234, plan F4) — gercek yerel Postgres, sahte model istemcisi. Tek calistirma,
 * tur basina <= 2 cagri, `api_usage` (`chat_analysis`) ve dogrulayicinin snapshot disi kimlik / uydurma
 * fiyat reddi.
 */
import type { Database } from "@arilla/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { LlmClient } from "../llm/client.ts";
import type { reserveProviderBudget, settleProviderBudget } from "../quota/provider-budget.ts";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import { readSnapshotAnalysis, runSnapshotAnalysis, shouldAnalyze } from "./analysis.ts";
import type { FactSourceItem } from "./answer.ts";
import { createConversation } from "./service.ts";
import { ensureTurn } from "./turn-store.ts";

const run = `an${Date.now()
  .toString(36)
  .replace(/[0-9]/g, (d) => "abcdefghij"[Number(d)] ?? "x")}`;
let db: Database;
let userId = 0;

const USAGE = { inputTokens: 300, outputTokens: 80, thoughtTokens: 0, totalTokens: 380 };

const items: FactSourceItem[] = Array.from({ length: 12 }, (_, i) => ({
  title: `Lenovo IdeaPad Slim ${i + 1} dizüstü bilgisayar`,
  brandName: "Lenovo",
  merchantName: i % 2 === 0 ? "Mağaza A" : "Mağaza B",
  minPrice: (20_000 + i * 1_000) * 100,
  offerCount: 1 + (i % 3),
}));

const clientReturning = (value: unknown): LlmClient => ({
  modelVersion: "test-model",
  async generateJson(_request, options) {
    options?.onCall?.({
      modelVersion: "test-model",
      httpStatus: 200,
      usage: USAGE,
      latencyMs: 210,
    });
    return { value, usage: USAGE, modelVersion: "test-model" };
  },
});

const budget = {
  reserve: (async () => ({
    allowed: true,
    reservation: { operation: "chat_analysis", key: "k", ttlSeconds: 60, reserved: 1 },
  })) as unknown as typeof reserveProviderBudget,
  settle: (async () => {}) as unknown as typeof settleProviderBudget,
};

const GOOD = {
  paragraphs: [
    {
      text: "En uygun fiyatlı seçenek Lenovo IdeaPad Slim 1 dizüstü bilgisayar; fiyatı 20000 TL.",
      evidence: [
        { item: "p1", field: "title", quote: "Lenovo IdeaPad Slim 1" },
        { item: "p1", field: "price", quote: "20000" },
      ],
    },
    {
      // Uydurma fiyat: hicbir alintida yok -> atilir.
      text: "Lenovo IdeaPad Slim 2 dizüstü bilgisayar 9999 TL'ye düştü.",
      evidence: [{ item: "p2", field: "title", quote: "Lenovo IdeaPad Slim 2" }],
    },
    {
      // Snapshot disi kimlik -> atilir.
      text: "Başka bir seçenek de var.",
      evidence: [{ item: "p9", field: "title", quote: "x" }],
    },
  ],
};

async function newTurn(modelCalls: number): Promise<string> {
  const created = await createConversation(db, { userId, message: `${run} laptop` });
  if (created.status !== "created") throw new Error(created.status);
  const turn = await ensureTurn(db, created.conversationId, 1);
  await withOwnerClient((c) =>
    c.query("UPDATE chat_turn SET model_calls = $2 WHERE id = $1", [turn.id, modelCalls]),
  );
  return turn.id;
}

const usageRows = () =>
  withOwnerClient(
    async (c) =>
      (
        await c.query(
          "SELECT operation, latency_ms FROM api_usage WHERE user_id = $1 AND operation = 'chat_analysis'",
          [userId],
        )
      ).rows,
  );

const modelCalls = (turnId: string) =>
  withOwnerClient(async (c) =>
    Number(
      (await c.query("SELECT model_calls FROM chat_turn WHERE id = $1", [turnId])).rows[0]
        .model_calls,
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
  process.env.CHAT_ANALYSIS = "on";
});

afterEach(() => {
  delete process.env.CHAT_ANALYSIS;
});

afterAll(async () => {
  await withOwnerClient(async (c) => {
    await c.query("DELETE FROM conversation WHERE user_id = $1", [userId]);
    await c.query("DELETE FROM api_usage WHERE user_id = $1", [userId]);
    await c.query("DELETE FROM app_user WHERE id = $1", [userId]);
  });
});

describe("snapshot analysis (decision 0234)", () => {
  it("triggers only on free text with a wide result or an explicit evaluation request", () => {
    expect(shouldAnalyze({ itemCount: 20, query: "laptop", route: "free_text" })).toBe(true);
    expect(shouldAnalyze({ itemCount: 6, query: "laptop", route: "free_text" })).toBe(false);
    expect(shouldAnalyze({ itemCount: 6, query: "hangisi daha iyi", route: "free_text" })).toBe(
      true,
    );
    expect(shouldAnalyze({ itemCount: 30, query: "laptop", route: "structured_action" })).toBe(
      false,
    );
  });

  it("runs once, keeps only validated paragraphs and stays within two calls per turn", async () => {
    const turnId = await newTurn(1);
    const first = await runSnapshotAnalysis(
      db,
      { userId, turnId, query: "laptop", items },
      { client: clientReturning(GOOD), budget },
    );
    expect(first).toEqual({ status: "done", paragraphs: 1, rejected: 2 });
    const view = await readSnapshotAnalysis(db, turnId);
    expect(view.state).toBe("ready");
    if (view.state === "ready") expect(view.paragraphs[0]?.text).toContain("20000 TL");
    expect(await modelCalls(turnId)).toBe(2);
    const rows = await usageRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.latency_ms).toBe(210);

    // Ikinci calistirma: ayni tur icin yeni cagri yok.
    const again = await runSnapshotAnalysis(
      db,
      { userId, turnId, query: "laptop", items },
      { client: clientReturning(GOOD), budget },
    );
    expect(again.status).toBe("exists");
    expect(await usageRows()).toHaveLength(1);
  });

  it("does not call the model when the turn already used two calls", async () => {
    const turnId = await newTurn(2);
    const result = await runSnapshotAnalysis(
      db,
      { userId, turnId, query: "laptop", items },
      { client: clientReturning(GOOD), budget },
    );
    expect(result.status).toBe("call_cap");
    expect((await readSnapshotAnalysis(db, turnId)).state).toBe("failed");
    expect(await usageRows()).toHaveLength(1);
  });

  it("shows nothing when every paragraph is rejected", async () => {
    const turnId = await newTurn(0);
    const result = await runSnapshotAnalysis(
      db,
      { userId, turnId, query: "laptop", items },
      { client: clientReturning({ paragraphs: GOOD.paragraphs.slice(1) }), budget },
    );
    expect(result.status).toBe("rejected");
    expect((await readSnapshotAnalysis(db, turnId)).state).toBe("failed");
  });

  it("is a no-op while the flag is off", async () => {
    delete process.env.CHAT_ANALYSIS;
    const turnId = await newTurn(1);
    const result = await runSnapshotAnalysis(
      db,
      { userId, turnId, query: "laptop", items },
      { client: clientReturning(GOOD), budget },
    );
    expect(result.status).toBe("disabled");
    expect(await modelCalls(turnId)).toBe(1);
  });
});
