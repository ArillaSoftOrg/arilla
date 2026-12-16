/**
 * Danışman değerlendirmesi (karar 0302) — gerçek yerel Postgres, sahte model istemcisi. Tek çalıştırma,
 * tur başına <= 2 çağrı, `api_usage` (`chat_analysis`), strateji atlaması ve doğrulayıcının snapshot dışı
 * kimlik / kanıtsız iddia / uydurma fiyat reddi.
 */
import type { Database } from "@arilla/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { LlmClient } from "../llm/client.ts";
import type { reserveProviderBudget, settleProviderBudget } from "../quota/provider-budget.ts";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import type { AdvisorItem } from "./advisor/evidence.ts";
import { readSnapshotAnalysis, runSnapshotAnalysis } from "./analysis.ts";
import { createConversation } from "./service.ts";
import { ensureTurn } from "./turn-store.ts";

const run = `an${Date.now()
  .toString(36)
  .replace(/[0-9]/g, (d) => "abcdefghij"[Number(d)] ?? "x")}`;
let db: Database;
let userId = 0;

const USAGE = { inputTokens: 900, outputTokens: 400, thoughtTokens: 0, totalTokens: 1300 };

const items: AdvisorItem[] = Array.from({ length: 6 }, (_, i) => ({
  productId: 900_000_000 + i,
  slug: `lenovo-ideapad-slim-${i + 1}`,
  title: `Lenovo IdeaPad Slim ${i + 1} dizüstü bilgisayar`,
  brandName: "Lenovo",
  merchantName: i % 2 === 0 ? "Mağaza A" : "Mağaza B",
  minPrice: (20_000 + i * 1_000) * 100,
  offerCount: 1 + (i % 3),
}));

const clientReturning = (value: unknown, seen?: { request?: unknown }): LlmClient => ({
  modelVersion: "test-model",
  async generateJson(request, options) {
    if (seen) seen.request = request;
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
  summary:
    "Altı ürünün fiyatları 20000 TL ile 25000 TL arasında; hepsinin kanıtı yalnız başlık ve fiyat.",
  picks: [
    {
      item: "p1",
      label: "Bütçe dostu",
      reason: "Fiyatı 20000 TL.",
      caveat: null,
      evidence: [{ ref: "price", quote: "20000" }],
    },
    {
      // Kanıtsız performans iddiası -> atılır.
      item: "p2",
      label: "Performans odaklı",
      reason: "Çok güçlü performans sunar.",
      caveat: null,
      evidence: [{ ref: "title", quote: "Lenovo IdeaPad Slim 2" }],
    },
    {
      // Aday kümede olmayan kimlik -> atılır.
      item: "p9",
      label: "Alternatif",
      reason: "Başka bir seçenek.",
      caveat: null,
      evidence: [{ ref: "title", quote: "x" }],
    },
  ],
  notes: [],
  advice: null,
  follow_ups: ["Bu ürünlerin fiyat farkını açıkla"],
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
  process.env.CHAT_ADVISOR = "on";
  process.env.CHAT_ADVISOR_USERS = String(userId);
});

afterEach(() => {
  delete process.env.CHAT_ADVISOR;
  delete process.env.CHAT_ADVISOR_USERS;
});

afterAll(async () => {
  await withOwnerClient(async (c) => {
    await c.query("DELETE FROM conversation WHERE user_id = $1", [userId]);
    await c.query("DELETE FROM api_usage WHERE user_id = $1", [userId]);
    await c.query("DELETE FROM app_user WHERE id = $1", [userId]);
  });
});

describe("advisor evaluation (decision 0302)", () => {
  it("runs once, keeps only evidence-backed picks and stays within two calls per turn", async () => {
    const turnId = await newTurn(1);
    const seen: { request?: { input?: string; maxOutputTokens?: number } } = {};
    const first = await runSnapshotAnalysis(
      db,
      { userId, turnId, query: "laptop", items },
      { client: clientReturning(GOOD, seen), budget },
    );
    expect(first).toEqual({ status: "done", picks: 1, rejected: 2 });
    // Model yalnız kanıt bağlamını görür: aday sayısı, kanıt düzeyi, kimlikler (p1..), fiyatlar.
    const sent = JSON.parse(seen.request?.input ?? "{}");
    expect(sent.evidence_tier).toBe("title_only");
    expect(sent.candidate_count).toBe(6);
    expect(sent.products[0]).toMatchObject({ id: "p1", price_try: 20000 });
    expect(seen.request?.maxOutputTokens).toBeGreaterThan(1500);
    const view = await readSnapshotAnalysis(db, turnId);
    expect(view.state).toBe("ready");
    if (view.state === "ready") {
      expect(view.advisor.picks).toHaveLength(1);
      expect(view.advisor.picks[0]).toMatchObject({
        productId: 900_000_000,
        slug: "lenovo-ideapad-slim-1",
        priceTry: 20000,
        label: "Bütçe dostu",
      });
      expect(view.advisor.followUps).toEqual(["Bu ürünlerin fiyat farkını açıkla"]);
      expect(view.advisor.scope).toBe(6);
    }
    expect(await modelCalls(turnId)).toBe(2);
    const rows = await usageRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.latency_ms).toBe(210);

    // İkinci çalıştırma: aynı tur için yeni çağrı yok.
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

  it("skips (no model call, no usage) when the strategy says brief", async () => {
    const turnId = await newTurn(1);
    const brief = await runSnapshotAnalysis(
      db,
      { userId, turnId, query: "laptop kısa", items },
      { client: clientReturning(GOOD), budget },
    );
    expect(brief.status).toBe("skipped");
    expect(await modelCalls(turnId)).toBe(1);
    expect((await readSnapshotAnalysis(db, turnId)).state).toBe("none");
  });

  it("few items (1-2) no longer skip: advice continues with fewer picks (decision 0308 ek 2)", async () => {
    const turnId = await newTurn(0);
    const few = await runSnapshotAnalysis(
      db,
      { userId, turnId, query: "laptop", items: items.slice(0, 2) },
      { client: clientReturning(GOOD), budget },
    );
    expect(few.status).not.toBe("skipped");
    expect(await modelCalls(turnId)).toBe(1);
  });

  it("shows nothing when every part is rejected", async () => {
    const turnId = await newTurn(0);
    const result = await runSnapshotAnalysis(
      db,
      { userId, turnId, query: "laptop", items },
      {
        client: clientReturning({
          ...GOOD,
          summary: null,
          follow_ups: [],
          picks: GOOD.picks.slice(1),
        }),
        budget,
      },
    );
    expect(result.status).toBe("rejected");
    expect((await readSnapshotAnalysis(db, turnId)).state).toBe("failed");
  });

  it("stays closed for users outside the allowlist and ignores the legacy CHAT_ANALYSIS flag", async () => {
    process.env.CHAT_ADVISOR_USERS = String(userId + 1);
    process.env.CHAT_ANALYSIS = "on";
    const usageBefore = (await usageRows()).length;
    const turnId = await newTurn(1);
    const result = await runSnapshotAnalysis(
      db,
      { userId, turnId, query: "laptop", items },
      { client: clientReturning(GOOD), budget },
    );
    delete process.env.CHAT_ANALYSIS;
    expect(result.status).toBe("disabled");
    expect(await modelCalls(turnId)).toBe(1);
    expect(await usageRows()).toHaveLength(usageBefore);
  });

  it("is a no-op while the flag is off", async () => {
    delete process.env.CHAT_ADVISOR;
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
