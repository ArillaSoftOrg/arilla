/**
 * Karar 0344 — niyet yönlendirmesi uçtan uca: gerçek yerel Postgres, SAHTE model ve SAHTE ilan/alışveriş sağlayıcısı.
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Database } from "@arilla/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { deleteAccount } from "../../account/delete-account.ts";
import { fixedUrlProvider } from "../../research/providers.ts";
import { getTestDb, withOwnerClient } from "../../test-db.ts";
import type { WebSearchFlight } from "../../web-search/guard.ts";
import { reserveLiveCredits, settleLiveCredits } from "../../web-search/live-budget.ts";
import { fakeLiveRedis } from "../../web-search/live-test-helpers.ts";
import { createSerpApiProvider } from "../../web-search/serpapi/provider.ts";
import type { ChatInterpreter, InterpretRequest } from "../interpreter.ts";
import type { LiveSessionStore, LiveTurnDeps } from "../live-chat.ts";
import { type MemoryLiveStore, memoryLiveStore } from "../live-test-store.ts";
import type { ResearchRuntime } from "../research.ts";
import {
  type ChatMessageView,
  createConversation,
  loadConversation,
  processPendingTurn,
  submitUserMessage,
} from "../service.ts";

process.env.CHAT_TURNS_PER_HOUR = "200";

const run = `nr${Date.now().toString(36)}`;
const KEY = "SENTETIKANAHTAR0123456789abcdef";
const USAGE = { inputTokens: 20, outputTokens: 8, thoughtTokens: 0, totalTokens: 28 };
const fixture = (name: string): string =>
  readFileSync(new URL(`../../web-search/serpapi/__fixtures__/${name}`, import.meta.url), "utf8");

let db: Database;
const users: number[] = [];

async function owner<T = Record<string, unknown>>(text: string, params: unknown[] = []) {
  return withOwnerClient(async (client) => (await client.query(text, params)).rows as T[]);
}

async function newUser(): Promise<number> {
  const rows = await owner<{ id: string }>(
    "INSERT INTO app_user (email) VALUES ($1) RETURNING id",
    [`${run}-${randomUUID().slice(0, 8)}@test.invalid`],
  );
  const id = Number(rows[0]?.id);
  users.push(id);
  return id;
}

function model(values: unknown[] = []): ChatInterpreter & { calls: number } {
  const queue = [...values];
  const state = { calls: 0 };
  return {
    modelVersion: "test-model",
    get calls() {
      return state.calls;
    },
    async interpret(_request: InterpretRequest, opts) {
      state.calls++;
      opts?.onCall?.({ modelVersion: "test-model", httpStatus: 200, usage: USAGE });
      return { value: queue.shift(), usage: USAGE, modelVersion: "test-model" };
    },
  } as ChatInterpreter & { calls: number };
}

const searchReply = (query: string, need = "product_search") => ({
  need,
  action: "search",
  message: "Tercihlerini anladım.",
  question: null,
  intent: { reset: false, remove: [], query },
});

const reply = (need: string, message: string, extra: Record<string, unknown> = {}) => ({
  need,
  action: "reply",
  message,
  question: null,
  intent: null,
  ...extra,
});

let researchRuntime: ResearchRuntime | null = null;
let fetched: string[];
let mem: MemoryLiveStore;
const store: LiveSessionStore = {
  put: (key, value, ttl) => mem.put(key, value, ttl),
  get: (key) => mem.get(key),
  take: (key) => mem.take(key),
  purge: (id) => mem.purge(id),
};

function serve() {
  return (async (input: URL | string) => {
    const url = new URL(String(input));
    const kind =
      url.pathname === "/account.json"
        ? "account"
        : url.searchParams.get("engine") === "google_immersive_product"
          ? "immersive"
          : "search";
    fetched.push(kind);
    const body =
      kind === "account"
        ? fixture("account-free.json")
        : kind === "immersive"
          ? fixture("immersive-multi-store.json")
          : fixture("shopping-tr.json");
    return new Response(body, { status: 200 });
  }) as unknown as typeof fetch;
}

const ENV = {
  LIVE_SHOPPING_ENABLED: "true",
  SERPAPI_API_KEY: KEY,
  CHAT_LIVE_SEARCH: "on",
  CHAT_LIVE_USERS: "*",
  CHAT_LIVE_OUTBOUND: "on",
};

let liveRedis = fakeLiveRedis();
function memoryFlight(): WebSearchFlight {
  const held = new Set<string>();
  return {
    acquire: async (key) => {
      if (held.has(key)) return false;
      held.add(key);
      return true;
    },
    release: async (key) => {
      held.delete(key);
    },
  };
}

function liveDeps(): LiveTurnDeps {
  return {
    env: ENV,
    provider: createSerpApiProvider({ apiKey: KEY, fetch: serve() }),
    planGate: { check: async () => ({ ok: true }) },
    // Bellek içi kredi bütçesi ve kilit: gerçek Redis kotası tüketilmez, testler tekrar koşulabilir.
    flight: memoryFlight(),
    budget: {
      reserve: (input: Parameters<typeof reserveLiveCredits>[0]) =>
        reserveLiveCredits(input, liveRedis.client),
      settle: (r: Parameters<typeof settleLiveCredits>[0], attempts: number) =>
        settleLiveCredits(r, attempts, liveRedis.client),
    },
    store,
  };
}

async function say(
  user: number,
  conversationId: string | null,
  text: string,
  interpreter: ChatInterpreter,
  withLive = true,
): Promise<{
  id: string;
  last: Extract<ChatMessageView, { role: "assistant" }> | undefined;
  messages: ChatMessageView[];
}> {
  let id = conversationId;
  if (id === null) {
    const created = await createConversation(db, { userId: user, message: text });
    if (created.status !== "created") throw new Error(`create failed: ${created.status}`);
    id = created.conversationId;
  } else {
    const sent = await submitUserMessage(db, {
      userId: user,
      conversationId: id,
      request: { kind: "text", text },
    });
    if (sent.status !== "queued") throw new Error(`submit failed: ${sent.status}`);
  }
  const result = await processPendingTurn(db, {
    userId: user,
    conversationId: id,
    interpreter,
    researchRuntime,
    ...(withLive ? { liveDeps: liveDeps() } : {}),
  });
  if (result.status !== "answered") throw new Error(`turn failed: ${JSON.stringify(result)}`);
  const view = await loadConversation(db, { userId: user, conversationId: id });
  const messages = view?.messages ?? [];
  return { id, last: messages.filter((x) => x.role === "assistant").at(-1), messages };
}

beforeAll(() => {
  db = getTestDb();
});
beforeEach(() => {
  fetched = [];
  mem = memoryLiveStore();
  liveRedis = fakeLiveRedis();
  vi.stubEnv("CHAT_DISCOVERY_ENABLED", "true");
  vi.stubEnv("CHAT_LIVE_SEARCH", "on");
  vi.stubEnv("CHAT_LIVE_USERS", "*");
  vi.stubEnv("LIVE_SHOPPING_ENABLED", "true");
  vi.stubEnv("SERPAPI_API_KEY", KEY);
  vi.stubEnv("CHAT_TURN_V3", "true");
  vi.stubEnv("CHAT_NEED_ROUTING", "on");
  vi.stubEnv("CHAT_NEED_ROUTING_USERS", "*");
  vi.stubEnv("CHAT_DIRECTOR", "on");
  vi.stubEnv("CHAT_DIRECTOR_USERS", "*");
  vi.stubEnv("CHAT_GUIDANCE", "on");
  vi.stubEnv("CHAT_GUIDANCE_USERS", "*");
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
afterAll(async () => {
  for (const id of users) await deleteAccount(db, id);
});

const liveOf = (out: { last: ChatMessageView | undefined }) =>
  out.last?.role === "assistant" && out.last.kind === "notice" ? (out.last.live ?? null) : null;

describe("niyet yönlendirmesi", () => {
  const intentOf = async (id: string) =>
    (
      await owner<{ intent: { query?: string } | null }>(
        "SELECT current_search_intent AS intent FROM conversation WHERE id = $1",
        [id],
      )
    )[0]?.intent;

  it("sohbet cevabı aramaz, önceki niyeti korur; sonraki daraltma aynı ürünle sürer", async () => {
    const user = await newUser();
    const m = model([
      searchReply("siyah koşu ayakkabısı"),
      reply("conversation", "Rica ederim, yine beklerim."),
      { ...searchReply(""), intent: { reset: false, remove: [], priceMax: 3000 } },
    ]);
    const first = await say(user, null, "siyah koşu ayakkabısı", m);
    expect(first.last?.kind).toBe("search");
    const before = await intentOf(first.id);

    const thanks = await say(user, first.id, "Teşekkürler", m);
    expect(thanks.last).toMatchObject({ kind: "notice", content: "Rica ederim, yine beklerim." });
    expect(thanks.messages.filter((x) => x.kind === "search")).toHaveLength(1);
    expect(await intentOf(first.id)).toEqual(before);

    const next = await say(user, first.id, "3000 TL altı olsun", m);
    expect(next.last?.kind).toBe("search");
    expect(await intentOf(first.id)).toMatchObject({
      query: "siyah koşu ayakkabısı",
      priceMax: 3000,
    });
    expect(m.calls).toBe(3);
    // Uc gercek tur; yuklu makinede varsayilan 5 sn yetmeyebilir.
  }, 20_000);

  it("bilgi cevabı rehberle gelir, ürün araması başlatmaz", async () => {
    const user = await newUser();
    const m = model([
      reply("information", "Inverter klima kompresör hızını ihtiyaca göre ayarlar.", {
        guidance: [
          {
            kind: "general",
            text: "Kompresör sürekli durup kalkmaz, hızını ortamın ihtiyacına göre değiştirir.",
            volatile: false,
            high_stakes: false,
          },
        ],
      }),
    ]);
    const out = await say(user, null, "Inverter klima nasıl çalışır?", m);
    expect(out.last?.kind).toBe("notice");
    expect(out.messages.some((x) => x.kind === "search")).toBe(false);
    expect(await intentOf(out.id)).toBeNull();
    expect(fetched).toEqual([]);
  });

  it("'internetten' sözü tek başına alışveriş araması açmaz: daire isteği dürüst cevaplanır", async () => {
    const user = await newUser();
    const m = model([reply("unsupported", "Kiralık daire ilanlarına bakamıyorum.")]);
    const out = await say(user, null, "İnternetten Antalya'da kiralık 1+0 daire bul", m);
    expect(out.last).toMatchObject({
      kind: "notice",
      content: "Kiralık daire ilanlarına bakamıyorum.",
    });
    expect(liveOf(out) ?? null).toBeNull();
    expect(fetched).toEqual([]);
    expect(m.calls).toBe(1);
  });

  it("model internette ürün araması dediyse kalıp olmasa da aranır (tek model çağrısı)", async () => {
    const user = await newUser();
    const m = model([searchReply("kablosuz kulaklık", "web_product_search")]);
    const out = await say(user, null, "katalogda değil dışarıda kablosuz kulaklık bulsana", m);
    expect(liveOf(out)?.status).toBe("ok");
    expect(fetched).toEqual(["search"]);
    expect(m.calls).toBe(1);
    const turns = await owner<{ state: string }>(
      "SELECT state FROM chat_turn WHERE conversation_id = $1",
      [out.id],
    );
    expect(turns.map((t) => t.state)).toEqual(["done"]);
  });

  it("ikinci el: pilot hesapta ilan aranır, diğer hesapta aranmaz", async () => {
    const pilot = await newUser();
    const other = await newUser();
    vi.stubEnv("CHAT_SECONDHAND", "on");
    vi.stubEnv("CHAT_SECONDHAND_USERS", String(pilot));
    Object.assign(ENV, { CHAT_SECONDHAND: "on", CHAT_SECONDHAND_USERS: String(pilot) });
    const text = "sahibinden az kullanılmış iphone 13";
    const a = await say(pilot, null, text, model([searchReply("iphone 13", "second_hand")]));
    expect(liveOf(a)?.kind).toBe("secondhand");
    expect(fetched.length).toBeGreaterThan(0);
    fetched = [];
    const b = await say(other, null, text, model([searchReply("iphone 13", "second_hand")]));
    expect(liveOf(b) ?? null).toBeNull();
    expect(b.last?.kind).toBe("notice");
    expect(fetched).toEqual([]);
  });

  it("ikinci el: 'bunun' sohbetteki ürünü arar; belli değilse sorar ve cevapla arar", async () => {
    const pilot = await newUser();
    vi.stubEnv("CHAT_SECONDHAND", "on");
    vi.stubEnv("CHAT_SECONDHAND_USERS", String(pilot));
    Object.assign(ENV, { CHAT_SECONDHAND: "on", CHAT_SECONDHAND_USERS: String(pilot) });
    const ask = "bunun ikinci el ilanlarını göster";

    const first = await say(
      pilot,
      null,
      "Sony WH-1000XM5 kulaklık",
      model([searchReply("Sony WH-1000XM5 kulaklık")]),
    );
    const a = await say(pilot, first.id, ask, model([searchReply("bunun", "second_hand")]));
    expect(liveOf(a)).toMatchObject({ kind: "secondhand", query: "Sony WH-1000XM5 kulaklık" });

    const vague = await say(
      pilot,
      null,
      "iphone 15 mi galaxy s24 mü",
      model([searchReply("iPhone 15 mi Galaxy S24")]),
    );
    fetched = [];
    const b = await say(
      pilot,
      vague.id,
      ask,
      model([searchReply("iPhone 15 mi Galaxy S24", "second_hand")]),
    );
    expect(liveOf(b)).toMatchObject({ kind: "secondhand", status: "no_context" });
    expect(fetched).toEqual([]);
    const c = await say(pilot, vague.id, "iPhone 15", model([searchReply("iPhone 15")]));
    expect(liveOf(c)).toMatchObject({ kind: "secondhand", query: "iPhone 15" });
  });

  it("araştırma ürün araması açmadan başlar; ürün kararı araştırmaya bırakılır", async () => {
    vi.stubEnv("CHAT_RESEARCH", "true");
    vi.stubEnv("CHAT_RESEARCH_USERS", "*");
    const llm = {
      modelVersion: "gemini-3.5-flash-lite",
      generateJson: async () => ({
        value: {},
        usage: USAGE,
        modelVersion: "gemini-3.5-flash-lite",
      }),
    };
    researchRuntime = {
      writer: llm,
      reader: llm,
      search: fixedUrlProvider(["https://a.example.com/x"]),
      readPage: async () => ({ ok: false, reason: "test" }),
    } as ResearchRuntime;
    const user = await newUser();
    const m = model([
      reply("web_research", "Bağımsız testlere bakıyorum.", {
        moves: [{ move: "research", depth: "light", reason: "inceleme", question: "" }],
      }),
    ]);
    const out = await say(user, null, "Sony WH-1000XM5 bağımsız testlerini araştır", m);
    researchRuntime = null;
    expect(out.last?.kind).toBe("notice");
    const runs = await owner<{ plan: unknown }>(
      "SELECT plan FROM research_run WHERE conversation_id = $1",
      [out.id],
    );
    expect(runs).toHaveLength(1);
    expect(runs[0]?.plan).toMatchObject({ decided: { depth: "light", assessProducts: true } });
    expect(await intentOf(out.id)).toBeNull();
  });
});
