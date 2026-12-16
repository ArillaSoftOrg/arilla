/**
 * Karar 0273: sohbet -> kuyruk -> yürütme -> rapor. Gerçek yerel Postgres; model, arama ve sayfa
 * okuma sahte (ücretli çağrı yok).
 */
import type { Database } from "@arilla/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { LlmClient, LlmJsonRequest } from "../llm/client.ts";
import { memoryLedger } from "../research/budget.ts";
import { fixedUrlProvider } from "../research/providers.ts";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import type { ChatInterpreter } from "./interpreter.ts";
import {
  cancelResearch,
  databaseLedger,
  executeResearch,
  findResearchProducts,
  loadResearchRuns,
  looksLikeResearchQuestion,
  type ResearchRuntime,
  readResearchProgress,
} from "./research.ts";
import {
  createConversation,
  loadConversation,
  processPendingTurn,
  submitUserMessage,
} from "./service.ts";

const USAGE = { inputTokens: 30, outputTokens: 20, thoughtTokens: 0, totalTokens: 50 };
let db: Database;
let user = 0;

const interpreter: ChatInterpreter = {
  modelVersion: "test-model",
  async interpret() {
    const value = {
      action: "search",
      message: "Aşağıda arıyorum.",
      question: null,
      intent: { reset: false, clear: false, remove: [], query: "telefon" },
    };
    return { value, usage: USAGE, modelVersion: "test-model" };
  },
};

function fake(reply: (request: LlmJsonRequest) => unknown): LlmClient {
  return {
    modelVersion: "gemini-3.5-flash-lite",
    async generateJson(request, options) {
      const call = { modelVersion: "gemini-3.5-flash-lite", httpStatus: 200, usage: USAGE };
      options?.onCall?.(call);
      return { value: reply(request), usage: USAGE, modelVersion: call.modelVersion };
    },
  };
}

const model = fake((request) => {
  const system = request.systemInstruction;
  if (system.includes("araştırma planına")) {
    return {
      goal: "g",
      depth: "full",
      intro: "iki telefonun pilini",
      criteria: ["pil"],
      entities: ["Galaxy S24", "Galaxy S25"],
      queries: ["Galaxy S24 pil"],
    };
  }
  if (system.includes("Katı bir doğrulayıcısın")) {
    return { results: [0, 1, 2, 3].map((index) => ({ index, supported: true })) };
  }
  if (/Source model|model=|Sayfa/i.test(request.input)) {
    const entity = request.input.includes("S25 battery") ? "Galaxy S25" : "Galaxy S24";
    return {
      claims: [
        {
          entity,
          attribute: "pil",
          value: "4000 mAh",
          quote: `The ${entity} battery is 4000 mAh`,
          kind: "spec",
          criterion: "pil",
        },
      ],
    };
  }
  return {
    verdict: [{ text: "Galaxy S24 pili 4000 mAh.", claimIds: ["c1"], inference: false }],
    sections: [],
    unknowns: [],
  };
});

const runtime: ResearchRuntime = {
  writer: model,
  reader: model,
  search: fixedUrlProvider(["https://a.example.com/s24", "https://b.example.com/s25"]),
  readPage: async (url) => {
    const entity = url.endsWith("s25") ? "Galaxy S25" : "Galaxy S24";
    return { ok: true, text: `${entity}\nThe ${entity} battery is 4000 mAh. ${"x ".repeat(200)}` };
  },
};

const env = { CHAT_RESEARCH: "true", CHAT_RESEARCH_USERS: "*" };

async function conversation(message: string) {
  const created = await createConversation(db, { userId: user, message });
  if (created.status !== "created") throw new Error(created.status);
  await processPendingTurn(db, {
    userId: user,
    conversationId: created.conversationId,
    interpreter,
    // Karar 0310: yönlendirici yokken araştırma başlamaz; bu testler yönlendirici kararını kullanır.
    researchRuntime: runtime,
  });
  return created.conversationId;
}

beforeAll(async () => {
  Object.assign(process.env, env, { CHAT_TURNS_PER_HOUR: "200" });
  db = getTestDb();
  user = await withOwnerClient(async (client) => {
    const { rows } = await client.query<{ id: string }>(
      "INSERT INTO app_user (email, display_name) VALUES ($1, 'Deniz Test') RETURNING id",
      [`research-${Date.now()}@example.com`],
    );
    return Number(rows[0]?.id);
  });
});

afterAll(async () => {
  delete process.env.CHAT_RESEARCH;
  delete process.env.CHAT_RESEARCH_USERS;
  await withOwnerClient(async (client) => {
    await client.query("DELETE FROM api_usage WHERE user_id = $1", [user]);
    await client.query("DELETE FROM app_user WHERE id = $1", [user]);
  });
});

describe("sohbet araştırması", () => {
  it("soru olmayan aramayı tetiklemez, soruyu tetikler", () => {
    expect(looksLikeResearchQuestion("siyah midi elbise")).toBe(false);
    expect(looksLikeResearchQuestion("Galaxy S24 mü S25 mi alayım?")).toBe(true);
    expect(looksLikeResearchQuestion("küçük salon için hangi koltuk")).toBe(true);
  });

  it("kuyruklar, yürütür, olayları ve maliyeti yazar", async () => {
    const id = await conversation("Galaxy S24 mü Galaxy S25 mi, pili hangisinin iyi?");
    const [queued] = await loadResearchRuns(db, { userId: user, conversationId: id });
    expect(queued?.status).toBe("queued");

    const status = await executeResearch(db, { userId: user, conversationId: id }, runtime);
    const [run] = await loadResearchRuns(db, { userId: user, conversationId: id });
    expect([status, run?.failure]).toEqual(["done", null]);
    expect(run?.intro).toBe("iki telefonun pilini");
    expect(run?.report?.sources.length).toBeGreaterThan(0);

    const progress = await readResearchProgress(db, {
      userId: user,
      conversationId: id,
      assistantSeq: queued?.assistantSeq ?? 0,
    });
    const kinds = progress?.events.map((e) => e.kind) ?? [];
    expect(kinds[0]).toBe("plan");
    expect(kinds).toContain("source_read");
    // İkinci yürütme hiçbir şey yapmaz.
    expect(await executeResearch(db, { userId: user, conversationId: id }, runtime)).toBeNull();

    const { rows: usage } = await withOwnerClient((client) =>
      client.query<{ operation: string }>("SELECT operation FROM api_usage WHERE user_id = $1", [
        user,
      ]),
    );
    expect(usage.map((u) => u.operation)).toContain("chat.research");

    // Başkası göremez.
    expect(await loadResearchRuns(db, { userId: user + 999, conversationId: id })).toEqual([]);
  });

  it("yeni mesaj önceki araştırmayı ne iptal eder ne değiştirir", async () => {
    const id = await conversation("Galaxy S24 pili nasıl acaba?");
    await submitUserMessage(db, {
      userId: user,
      conversationId: id,
      request: { kind: "text", text: "peki şarj süresi nasıl?" },
    });
    await processPendingTurn(db, {
      userId: user,
      conversationId: id,
      interpreter,
      researchRuntime: runtime,
    });
    expect(await executeResearch(db, { userId: user, conversationId: id }, runtime)).toBe("done");
    const [first, second] = await loadResearchRuns(db, { userId: user, conversationId: id });
    expect([first?.status, second?.status]).toEqual(["done", "queued"]);
    expect(first?.steps.sources.length).toBeGreaterThan(0);
    await executeResearch(db, { userId: user, conversationId: id }, runtime);
    const [after, followUp] = await loadResearchRuns(db, { userId: user, conversationId: id });
    expect(after?.report).toEqual(first?.report);
    expect(followUp?.status).toBe("done");
  });

  const latestSeq = async (id: string) =>
    (await loadResearchRuns(db, { userId: user, conversationId: id })).at(-1)?.assistantSeq ?? 0;

  it("kullanıcı durdurunca yürüyen koşu iptal kalır, rapor yazılmaz", async () => {
    const id = await conversation("Galaxy S24 pili nasıl, durdurma denemesi?");
    const assistantSeq = await latestSeq(id);
    const slow: ResearchRuntime = {
      ...runtime,
      readPage: async (url) => {
        await new Promise((resolve) => setTimeout(resolve, 2500));
        return runtime.readPage(url);
      },
    };
    const running = executeResearch(db, { userId: user, conversationId: id }, slow);
    await new Promise((resolve) => setTimeout(resolve, 500));
    // Başkası durduramaz.
    expect(await cancelResearch(db, { userId: user + 999, conversationId: id, assistantSeq })).toBe(
      false,
    );
    expect(await cancelResearch(db, { userId: user, conversationId: id, assistantSeq })).toBe(true);
    await running;
    const [run] = await loadResearchRuns(db, { userId: user, conversationId: id });
    expect([run?.status, run?.failure, run?.report]).toEqual(["cancelled", "user", null]);
  });

  it("günlük tavan doluysa model çağrılmaz ve neden saklanır", async () => {
    const id = await conversation("Galaxy S24 pili nasıl, tavan denemesi?");
    await executeResearch(
      db,
      { userId: user, conversationId: id },
      { ...runtime, ledger: databaseLedger(db, 1) },
    );
    const [run] = await loadResearchRuns(db, { userId: user, conversationId: id });
    expect([run?.status, run?.failure]).toEqual(["failed", "budget"]);
  });

  it("yarıda kalan ve izlenmeden eskiyen koşu yeniden çalıştırılmaz", async () => {
    const read = async (update: string) => {
      const id = await conversation("Galaxy S24 pili nasıl, eskime denemesi?");
      await withOwnerClient((client) => client.query(update, [id]));
      const progress = await readResearchProgress(db, {
        userId: user,
        conversationId: id,
        assistantSeq: await latestSeq(id),
      });
      expect(await executeResearch(db, { userId: user, conversationId: id }, runtime)).toBeNull();
      return progress?.status;
    };
    expect(
      await read(
        "UPDATE research_run SET status='running', lease_until=now() - interval '1 second' WHERE conversation_id=$1",
      ),
    ).toBe("failed");
    expect(
      await read(
        "UPDATE research_run SET created_at=now() - interval '1 hour' WHERE conversation_id=$1",
      ),
    ).toBe("failed");
  });

  it("günlük tavan atomik ayrılır", async () => {
    await withOwnerClient((client) => client.query("DELETE FROM research_spend"));
    const ledger = databaseLedger(db, 100);
    expect(await ledger.reserve(80)).toBe(true);
    expect(await ledger.reserve(30)).toBe(false);
    ledger.settle(80, 10);
    await ledger.flushed();
    expect(await ledger.reserve(30)).toBe(true);
  });
});

describe("tek karar noktası (karar 0275)", () => {
  // Yönlendirici her turda sohbetin tamamını görür; sahte karar yalnız son mesaja bakar.
  const inputs: string[] = [];
  const last = (input: string) => input.split("Son mesaj: ")[1] ?? "";
  const director = fake((request) => {
    inputs.push(request.input);
    const said = last(request.input);
    if (said.startsWith("Tefal mi")) {
      return { depth: "full", clarify: "Hangi tür ürün?", options: ["Süpürge", "Fritöz"] };
    }
    if (said.startsWith("Dikey")) {
      return {
        depth: "full",
        clarify: "Aklında bir model var mı?",
        options: [],
        category: "dikey süpürge",
        brands: ["Tefal", "Shark"],
      };
    }
    return {
      depth: "full",
      discover: true,
      reply: "İki markanın uygun modellerini bulup karşılaştırıyorum.",
      category: "dikey süpürge",
      brands: ["Tefal", "Shark"],
      budgetMax: said.startsWith("Maksimum") ? 50000 : 0,
      criteria: ["emiş"],
      queries: ["tefal shark dikey süpürge"],
    };
  });
  // Ayrı defter: tavan testi veritabanındaki günlük harcamayı doldurur.
  const decided: ResearchRuntime = { ...runtime, writer: director, ledger: memoryLedger() };

  async function say(conversationId: string | null, message: string) {
    let id = conversationId;
    if (id === null) {
      const created = await createConversation(db, { userId: user, message });
      if (created.status !== "created") throw new Error(created.status);
      id = created.conversationId;
    } else {
      await submitUserMessage(db, {
        userId: user,
        conversationId: id,
        request: { kind: "text", text: message },
      });
    }
    await processPendingTurn(db, {
      userId: user,
      conversationId: id,
      interpreter,
      researchRuntime: decided,
    });
    const view = await loadConversation(db, { userId: user, conversationId: id });
    return { id, view: view!, reply: view!.messages.at(-1)! };
  }

  it("soru sorarken ürün göstermez; yeterli bilgide araştırmayı başlatır ve koşulları korur", async () => {
    const first = await say(null, "Tefal mi Shark mı almalıyım?");
    expect([first.reply.kind, first.view.pendingQuestion?.options.length]).toEqual(["clarify", 2]);

    const second = await say(first.id, "Dikey süpürge.");
    // Açık uçlu soru: kart yok, serbest cevap.
    expect([second.reply.kind, second.view.pendingQuestion]).toEqual(["clarify", null]);
    expect(await loadResearchRuns(db, { userId: user, conversationId: first.id })).toEqual([]);

    const third = await say(first.id, "Belirli bir model düşünmüyorum.");
    expect([third.reply.kind, third.reply.content]).toEqual([
      "search",
      "İki markanın uygun modellerini bulup karşılaştırıyorum.",
    ]);
    expect(inputs.at(-1)).toContain("Tefal mi Shark mı almalıyım?");
    expect(inputs.at(-1)).toContain("Sorulan soru sayısı: 2");

    const fourth = await say(first.id, "Maksimum 50.000 TL.");
    const runs = await loadResearchRuns(db, { userId: user, conversationId: first.id });
    expect(runs.map((r) => r.status)).toEqual(["queued", "queued"]);
    expect(runs[1]?.constraints).toMatchObject({
      category: "dikey süpürge",
      brands: ["Tefal", "Shark"],
      budgetMax: 50000,
    });
    expect(fourth.view.currentIntent?.priceMax).toBe(50000);
    // Önceki mesajlar aynen durur.
    expect(fourth.view.messages.slice(0, 2).map((m) => m.content)).toEqual([
      "Tefal mi Shark mı almalıyım?",
      "Hangi tür ürün?",
    ]);
  });
});
