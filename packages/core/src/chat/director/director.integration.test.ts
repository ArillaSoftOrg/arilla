/**
 * Karar 0312 — Director: tek karar noktası. Gerçek yerel Postgres, sahte model. Yorumlayıcı çağrısı
 * hamleleri bildirir; ayrı yönlendirici çağrısı YOKTUR; araştırma yalnız geçerli `research` hamlesiyle
 * kuyruğa alınır ve Director'ın kapsamı motora aktarılır.
 */
import type { Database } from "@arilla/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { LlmClient } from "../../llm/client.ts";
import { fixedUrlProvider } from "../../research/providers.ts";
import { getTestDb, withOwnerClient } from "../../test-db.ts";
import type { ChatInterpreter, InterpretRequest } from "../interpreter.ts";
import type { ResearchRuntime } from "../research.ts";
import { createConversation, processPendingTurn } from "../service.ts";

const USAGE = { inputTokens: 30, outputTokens: 20, thoughtTokens: 0, totalTokens: 50 };
let db: Database;
let user = 0;
let researchModelCalls = 0;

const counting: LlmClient = {
  modelVersion: "gemini-3.5-flash-lite",
  async generateJson() {
    researchModelCalls++;
    return { value: {}, usage: USAGE, modelVersion: "gemini-3.5-flash-lite" };
  },
};
const runtime: ResearchRuntime = {
  writer: counting,
  reader: counting,
  search: fixedUrlProvider(["https://a.example.com/x"]),
  readPage: async () => ({ ok: false, reason: "test" }),
};

const search = (moves: unknown[]) => ({
  action: "search",
  message: "Bağımsız incelemelere bakıyorum.",
  question: null,
  intent: { reset: false, clear: false, remove: [], query: "xiaomi s10" },
  moves,
});

function scripted(value: unknown) {
  const seen: InterpretRequest[] = [];
  const interpreter: ChatInterpreter = {
    modelVersion: "test-model",
    async interpret(request, opts) {
      seen.push(request);
      opts?.onCall?.({ modelVersion: "test-model", httpStatus: 200, usage: USAGE });
      return { value, usage: USAGE, modelVersion: "test-model" };
    },
  };
  return { interpreter, seen };
}

async function turn(value: unknown, rt: ResearchRuntime | null = runtime) {
  const created = await createConversation(db, {
    userId: user,
    message: "xiaomi s10 incelemeleri",
  });
  if (created.status !== "created") throw new Error(created.status);
  const model = scripted(value);
  await processPendingTurn(db, {
    userId: user,
    conversationId: created.conversationId,
    interpreter: model.interpreter,
    researchRuntime: rt,
  });
  const runs = await withOwnerClient((c) =>
    c.query("SELECT question, floor, plan FROM research_run WHERE conversation_id = $1", [
      created.conversationId,
    ]),
  );
  const usage = await withOwnerClient((c) =>
    c.query("SELECT operation FROM api_usage WHERE user_id = $1", [user]),
  );
  return { ...model, runs: runs.rows, usage: usage.rows.map((r) => r.operation as string) };
}

/** Kullanıcının son asistan mesajının kaydı. */
async function lastPayload(): Promise<Record<string, unknown>> {
  const { rows } = await withOwnerClient((c) =>
    c.query(
      `SELECT m.payload FROM chat_message m JOIN conversation c ON c.id = m.conversation_id
        WHERE c.user_id = $1 AND m.role = 'assistant' ORDER BY m.id DESC LIMIT 1`,
      [user],
    ),
  );
  return rows[0]?.payload ?? {};
}

beforeAll(async () => {
  db = getTestDb();
  user = await withOwnerClient(async (client) => {
    const { rows } = await client.query<{ id: string }>(
      "INSERT INTO app_user (email) VALUES ($1) RETURNING id",
      [`director-${Date.now()}@example.com`],
    );
    return Number(rows[0]?.id);
  });
});

beforeEach(async () => {
  researchModelCalls = 0;
  vi.stubEnv("CHAT_TURNS_PER_HOUR", "200");
  vi.stubEnv("CHAT_DISCOVERY_ENABLED", "true");
  vi.stubEnv("CHAT_RESEARCH", "true");
  vi.stubEnv("CHAT_RESEARCH_USERS", String(user));
  vi.stubEnv("CHAT_DIRECTOR", "on");
  vi.stubEnv("CHAT_DIRECTOR_USERS", String(user));
  await withOwnerClient((c) => c.query("DELETE FROM api_usage WHERE user_id = $1", [user]));
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await withOwnerClient(async (client) => {
    await client.query("DELETE FROM api_usage WHERE user_id = $1", [user]);
    await client.query("DELETE FROM app_user WHERE id = $1", [user]);
  });
});

describe("Director: tek karar noktası", () => {
  it("research hamlesi: tek yorumlayıcı çağrısı, ayrı yönlendirici YOK, kapsam motora aktarılır", async () => {
    const out = await turn(
      search([
        {
          move: "research",
          depth: "light",
          reason: "bağımsız inceleme isteniyor",
          question: "Xiaomi S10 için bağımsız testler ve kullanıcı yorumları ne diyor?",
        },
      ]),
    );
    expect(out.seen).toHaveLength(1);
    expect(out.seen[0]?.director).toMatchObject({ researchAvailable: true });
    expect(out.runs).toHaveLength(1);
    expect(out.runs[0]?.plan).toMatchObject({ decided: { depth: "light" } });
    expect(out.runs[0]?.question).toContain("Xiaomi S10");
    // Yönlendirici çağrısı yok: araştırma modeline tur içinde dokunulmadı, `chat.research` satırı yok.
    expect(researchModelCalls).toBe(0);
    expect(out.usage).not.toContain("chat.research");
  });

  it("hamle yoksa (bütçe/alternatif) araştırma başlamaz; model çağrısı yalnız yorumlayıcı", async () => {
    const out = await turn(
      search([{ move: "search", depth: null, reason: "bütçe", question: "" }]),
    );
    expect(out.runs).toHaveLength(0);
    expect(researchModelCalls).toBe(0);
    expect(out.usage).not.toContain("chat.research");
  });

  it("amaç `similar`: örnek ürün ve koşullar koşuya, `evaluate: false` mesaja yazılır (karar 0344)", async () => {
    const goal = {
      reason: "örnek ürünün benzeri isteniyor",
      kind: "similar",
      depth: null,
      question: "Acme Court benzeri siyah ayakkabılar hangileri?",
      reference: "Acme Court",
      models: [],
      criteria: ["malzeme"],
      queries: ["Acme Court alternatives"],
    };
    const base = search([]);
    const out = await turn({
      ...base,
      intent: { reset: false, clear: false, remove: [], query: "Acme Court", colors: ["siyah"] },
      goal,
    });
    expect(out.runs).toHaveLength(1);
    expect(out.runs[0]?.plan.decided).toMatchObject({
      depth: "full",
      focus: "alternatives",
      reference: "Acme Court",
      queries: ["Acme Court alternatives"],
      constraints: { requirements: ["siyah"] },
    });
    expect(await lastPayload()).toMatchObject({ evaluate: false });
  });

  it("amaç `advice`: araştırma yok, danışman istendi; `find`: ikisi de yok", async () => {
    const goal = { reason: "t", depth: null, question: "", reference: "" };
    const advice = await turn({ ...search([]), goal: { ...goal, kind: "advice" } });
    expect(advice.runs).toHaveLength(0);
    expect(await lastPayload()).toMatchObject({ evaluate: true });
    const find = await turn({ ...search([]), goal: { ...goal, kind: "find" } });
    expect(find.runs).toHaveLength(0);
    expect(await lastPayload()).toMatchObject({ evaluate: false });
  });

  it("aynı turda soru sorulurken research hamlesi düşer (önce soru)", async () => {
    const out = await turn({
      action: "clarify",
      message: "Hangi modeli?",
      question: {
        id: "model",
        title: "Hangi model?",
        options: [
          { label: "S10", description: null, value: "s10" },
          { label: "S10+", description: null, value: "s10plus" },
        ],
      },
      intent: null,
      moves: [
        { move: "ask", depth: null, reason: "model belirsiz", question: "" },
        { move: "research", depth: "full", reason: "x", question: "" },
      ],
    });
    expect(out.runs).toHaveLength(0);
  });

  it("araştırma kullanılamıyorsa (çalışma zamanı yok) research hamlesi düşer; sohbet sürer", async () => {
    const out = await turn(
      search([{ move: "research", depth: "full", reason: "x", question: "" }]),
      null,
    );
    expect(out.seen[0]?.director).toMatchObject({ researchAvailable: false });
    expect(out.runs).toHaveLength(0);
  });

  it("bayrak kapalıyken Director alanı modele gitmez (eski yol aynen)", async () => {
    vi.stubEnv("CHAT_DIRECTOR", "off");
    const out = await turn(
      search([{ move: "research", depth: "full", reason: "x", question: "" }]),
    );
    expect(out.seen[0]?.director).toBeUndefined();
  });
});
