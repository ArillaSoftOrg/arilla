/**
 * Sohbette canlı internet araştırması (karar 0322, Faz C-2) — gerçek Postgres + Redis (YEREL, izole), SAHTE sağlayıcı
 * ve SAHTE model. Gerçek SerpApi'ye ve Gemini'ye istek ATILMAZ; fixture ile çalışır.
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Database } from "@arilla/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { deleteAccount } from "../account/delete-account.ts";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import type { WebSearchFlight } from "../web-search/guard.ts";
import { reserveLiveCredits, settleLiveCredits } from "../web-search/live-budget.ts";
import { fakeLiveRedis } from "../web-search/live-test-helpers.ts";
import { createSerpApiProvider } from "../web-search/serpapi/provider.ts";
import type { ChatInterpreter, InterpretRequest } from "./interpreter.ts";
import {
  type LiveSessionStore,
  type LiveTurnDeps,
  loadLiveChatCards,
  resolveLiveChatLink,
} from "./live-chat.ts";
import { type MemoryLiveStore, memoryLiveStore } from "./live-test-store.ts";
import {
  type ChatMessageView,
  createConversation,
  loadConversation,
  processPendingTurn,
  submitUserMessage,
} from "./service.ts";

process.env.CHAT_TURNS_PER_HOUR = "200";

const run = `lv${Date.now().toString(36)}`;
const KEY = "SENTETIKANAHTAR0123456789abcdef";
const USAGE = { inputTokens: 20, outputTokens: 8, thoughtTokens: 0, totalTokens: 28 };
const fixture = (name: string): string =>
  readFileSync(new URL(`../web-search/serpapi/__fixtures__/${name}`, import.meta.url), "utf8");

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

const searchReply = (query: string) => ({
  action: "search",
  message: "Tercihlerini anladım.",
  question: null,
  intent: { reset: false, remove: [], query },
});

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
let extraEnv: Record<string, string> = {};
let advisorCalls = 0;
const ADVISOR_OUTPUT = {
  summary: null,
  picks: [
    {
      item: "p1",
      label: "Öne çıkan seçim",
      reason: "Başlığa göre Kablosuz özelliği var.",
      caveat: null,
      evidence: [{ ref: "title", quote: "Kablosuz" }],
    },
  ],
  notes: [],
  advice: null,
  follow_ups: [],
};
const fakeAdvisorClient = {
  modelVersion: "fake-model",
  async generateJson(_req: unknown, options?: { onCall?: (c: never) => void }) {
    advisorCalls++;
    options?.onCall?.({
      modelVersion: "fake-model",
      httpStatus: 200,
      usage: { inputTokens: 10, outputTokens: 5, thoughtTokens: 0, totalTokens: 15 },
    } as never);
    return { value: ADVISOR_OUTPUT, usage: null, modelVersion: "fake-model" };
  },
};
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

function liveDeps(): LiveTurnDeps & { advisor?: { client: never } } {
  return {
    env: { ...ENV, ...extraEnv },
    ...(extraEnv.CHAT_LIVE_ADVISOR ? { advisor: { client: fakeAdvisorClient as never } } : {}),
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
): Promise<{ id: string; last: ChatMessageView | undefined; messages: ChatMessageView[] }> {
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
    ...(withLive ? { liveDeps: liveDeps() } : {}),
  });
  if (result.status !== "answered") throw new Error(`turn failed: ${JSON.stringify(result)}`);
  const view = await loadConversation(db, { userId: user, conversationId: id });
  const messages = view?.messages ?? [];
  return { id, last: messages.at(-1), messages };
}

beforeAll(() => {
  db = getTestDb();
});
beforeEach(() => {
  extraEnv = {};
  advisorCalls = 0;
  fetched = [];
  mem = memoryLiveStore();
  liveRedis = fakeLiveRedis();
  vi.stubEnv("CHAT_DISCOVERY_ENABLED", "true");
  vi.stubEnv("CHAT_LIVE_SEARCH", "on");
  vi.stubEnv("CHAT_LIVE_USERS", "*");
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
afterAll(async () => {
  for (const id of users) await deleteAccount(db, id);
});

/** Rastgele kimlikler (`lr_…`, uuid parcalari) tesadufen "1949" icerebilir; icerik denetimi disidir. */
function withoutRandomIds(value: unknown): string {
  return JSON.stringify(value).replace(/lr_[0-9a-f]+|[0-9a-f]{8,}/g, "");
}

describe("sohbette internet araştırması (yerel, sahte sağlayıcı, sahte model)", () => {
  it("açık talep: model çağrılmaz, notice yalnız referans taşır, api_usage canlı arama yazar", async () => {
    const user = await newUser();
    const m = model([searchReply("kablosuz kulaklık")]);
    const first = await say(user, null, "kablosuz kulaklık", m);
    expect(first.last?.kind).toBe("search");
    expect(m.calls).toBe(1);

    const second = await say(user, first.id, "internette de ara", m);
    expect(m.calls).toBe(1); // model YOK
    const last = second.last;
    if (last?.role !== "assistant" || last.kind !== "notice" || !last.live) {
      throw new Error(`live payload yok: ${JSON.stringify(last)}`);
    }
    expect(last.live.status).toBe("ok");
    expect(last.live.refs.length).toBeGreaterThan(0);
    expect(last.content).toMatch(/İnternette \d+ ürün buldum/);
    expect(fetched).toEqual(["search"]);

    // saklama: veritabanında içerik YOK
    const rows = await owner<{ payload: unknown }>(
      "SELECT payload FROM chat_message WHERE conversation_id = $1 AND role = 'assistant' ORDER BY seq DESC LIMIT 1",
      [first.id],
    );
    expect(withoutRandomIds(rows[0]?.payload)).not.toMatch(/Ornek|Magaza|1949|https?:/);

    const usage = await owner<{ operation: string; units: number }>(
      "SELECT operation, units FROM api_usage WHERE user_id = $1 AND operation LIKE 'live_shopping%'",
      [user],
    );
    expect(usage).toEqual([{ operation: "live_shopping_search", units: 1 }]);

    // aynı sohbette yeniden kullanım: kartlar depodan okunur, yeni çağrı yok
    const cards = await loadLiveChatCards(store, first.id, last.live.refs);
    expect(cards.state).toBe("ok");
    const link = await resolveLiveChatLink(
      db,
      { userId: user, conversationId: first.id, ref: last.live.refs[0] as string },
      liveDeps(),
    );
    expect(["ok", "no_link"]).toContain(link.status);
  });

  it("aynı istek tekrarında yeni kredi yok; farklı kullanıcının sohbetine ait referans çözülmez", async () => {
    const user = await newUser();
    const m = model([searchReply("kablosuz kulaklık")]);
    const first = await say(user, null, "kablosuz kulaklık", m);
    const a = await say(user, first.id, "internette de ara", m);
    const before = fetched.length;
    const b = await say(user, first.id, "internetten tekrar ara", m);
    const lastB = b.last;
    if (lastB?.role !== "assistant" || lastB.kind !== "notice") throw new Error("notice yok");
    expect(lastB.live?.status).toBe("already_requested");
    expect(fetched.length).toBe(before);
    const lastA = a.last;
    if (lastA?.role !== "assistant" || lastA.kind !== "notice") throw new Error("notice yok");
    expect(lastB.live?.refs).toEqual(lastA.live?.refs);
  });

  it("normal mesajlar bayrak açıkken bile yorumlayıcıya gider (katalog akışı bozulmaz)", async () => {
    const user = await newUser();
    const m = model([searchReply("kablosuz kulaklık"), searchReply("kablosuz kulaklık siyah")]);
    const first = await say(user, null, "kablosuz kulaklık", m);
    await say(user, first.id, "siyah olsun", m);
    expect(m.calls).toBe(2);
    expect(fetched).toEqual([]);
  });

  it("SerpApi kredisi bitince: canlı arama dürüstçe 'sınır' der, sağlayıcıya gidilmez; AYNI sohbette katalog araması sorunsuz sürer", async () => {
    extraEnv = { LIVE_SHOPPING_MONTHLY_CAP: "1" };
    const user = await newUser();
    const m = model([searchReply("kablosuz kulaklık"), searchReply("kablosuz kulaklık siyah")]);
    const first = await say(user, null, "kablosuz kulaklık", m);
    expect(first.last?.kind).toBe("search");
    // 1. canlı arama tek krediyi harcar.
    const live1 = await say(user, first.id, "kablosuz kulaklığı internette de ara", m);
    const n1 = live1.last;
    if (n1?.role !== "assistant" || n1.kind !== "notice") throw new Error("notice yok");
    expect(n1.live?.status).toBe("ok");
    const searchesAfterFirst = fetched.filter((k) => k === "search").length;
    // 2. canlı arama (başka ürün): sistem aylık tavanı dolu.
    const live2 = await say(user, first.id, "telefon internette ara", m);
    const n2 = live2.last;
    if (n2?.role !== "assistant" || n2.kind !== "notice") throw new Error("notice yok");
    expect(n2.live?.status).toBe("limited");
    expect(fetched.filter((k) => k === "search").length).toBe(searchesAfterFirst);
    // Katalog akışı: normal mesaj yorumlayıcıya gider ve arama sonucu döner.
    const callsBefore = m.calls;
    const catalog = await say(user, first.id, "siyah olsun", m);
    expect(m.calls).toBe(callsBefore + 1);
    expect(catalog.last?.kind).toBe("search");
    expect(fetched.filter((k) => k === "search").length).toBe(searchesAfterFirst);
  });

  it("bayrak kapalıyken aynı mesaj yorumlayıcıya gider ve sağlayıcıya gidilmez", async () => {
    vi.stubEnv("CHAT_LIVE_SEARCH", "off");
    const user = await newUser();
    const m = model([searchReply("kablosuz kulaklık"), searchReply("kablosuz kulaklık")]);
    const first = await say(user, null, "kablosuz kulaklık", m);
    await say(user, first.id, "internette de ara", m, false);
    expect(m.calls).toBe(2);
    expect(fetched).toEqual([]);
  });

  it("senaryo 1: ilk mesajda 'İnternette iPhone 17 ara' doğrudan canlı aramayı başlatır (model yok)", async () => {
    const user = await newUser();
    const m = model();
    const only = await say(user, null, "İnternette iPhone 17 ara", m);
    const last = only.last;
    if (last?.role !== "assistant" || last.kind !== "notice" || !last.live) {
      throw new Error(`live payload yok: ${JSON.stringify(last)}`);
    }
    expect(last.live.query).toBe("iphone 17");
    expect(["ok", "empty"]).toContain(last.live.status);
    expect(m.calls).toBe(0);
    expect(fetched).toEqual(["search"]);
  });

  it("senaryo 2: 'İnternetten 3000 TL altı kulaklık araştır' ürün ve bütçeyi mesajdan alır", async () => {
    const user = await newUser();
    const m = model();
    const only = await say(user, null, "İnternetten 3000 TL altı kulaklık araştır", m);
    const last = only.last;
    if (last?.role !== "assistant" || last.kind !== "notice" || !last.live) {
      throw new Error(`live payload yok: ${JSON.stringify(last)}`);
    }
    expect(last.live.query).toBe("kulaklık");
    expect(last.live.status).toBe("ok");
    const cards = await loadLiveChatCards(store, only.id, last.live.refs);
    if (cards.state !== "ok") throw new Error("kart yok");
    expect(cards.cards.every((c) => c.priceKurus !== null && c.priceKurus <= 300_000)).toBe(true);
    expect(m.calls).toBe(0);
  });

  it("senaryo 4: kulaklık bağlamı varken yeni ürün belirtilirse önceki ürün kullanılmaz", async () => {
    const user = await newUser();
    const m = model([searchReply("kablosuz kulaklık")]);
    const first = await say(user, null, "kulaklık arıyorum", m);
    const second = await say(user, first.id, "internette iPhone 17 ara", m);
    const last = second.last;
    if (last?.role !== "assistant" || last.kind !== "notice" || !last.live) {
      throw new Error(`live payload yok: ${JSON.stringify(last)}`);
    }
    expect(last.live.query).toBe("iphone 17");
    expect(m.calls).toBe(1); // yalnız ilk (katalog) tur modele gitti
  });

  it("senaryo 5: normal ilk mesaj katalog akışında kalır (yorumlayıcı çağrılır, sağlayıcıya gidilmez)", async () => {
    const user = await newUser();
    const m = model([searchReply("iphone 17")]);
    const first = await say(user, null, "iphone 17", m);
    expect(first.last?.kind).toBe("search");
    expect(m.calls).toBe(1);
    expect(fetched).toEqual([]);
  });

  it("takip akışı: karşılaştır, değerlendir, süz; model ve sağlayıcıya gidilmez, yeni kredi yok", async () => {
    const user = await newUser();
    const m = model();
    const first = await say(user, null, "İnternetten kablosuz kulaklık araştır", m);
    const afterSearch = fetched.length;
    const cmp = await say(user, first.id, "ilk ikisini karşılaştır", m);
    const c = cmp.last;
    if (c?.role !== "assistant" || c.kind !== "notice" || !c.live?.follow) {
      throw new Error(`follow yok: ${JSON.stringify(c)}`);
    }
    expect(c.live.follow).toMatchObject({ kind: "compare", outcome: "ok" });
    const adv = await say(user, first.id, "hangisini almalıyım?", m);
    const a = adv.last;
    expect(a?.role === "assistant" && a.kind === "notice" && a.live?.follow?.kind).toBe("advice");
    const flt = await say(user, first.id, "siyah olanları göster", m);
    const f = flt.last;
    expect(f?.role === "assistant" && f.kind === "notice" && f.live?.view).toBe("filtered");
    expect(m.calls).toBe(0);
    expect(fetched.length).toBe(afterSearch);
    const rows = await owner<{ payload: unknown }>(
      "SELECT payload FROM chat_message WHERE conversation_id = $1 AND role = 'assistant' ORDER BY seq",
      [first.id],
    );
    expect(withoutRandomIds(rows)).not.toMatch(/Ornek|Magaza|1949|https?:/);
    const usage = await owner<{ n: number }>(
      "SELECT count(*)::int AS n FROM api_usage WHERE user_id = $1",
      [user],
    );
    expect(usage[0]?.n).toBe(1);
  });

  it("takip: araya katalog mesajı girince 'ilk ikisini karşılaştır' katalog yorumlayıcısına gider", async () => {
    const user = await newUser();
    const m = model([searchReply("samsung telefon"), searchReply("samsung telefon")]);
    const first = await say(user, null, "İnternetten kablosuz kulaklık araştır", m);
    await say(user, first.id, "samsung telefon", m);
    const before = m.calls;
    await say(user, first.id, "ilk ikisini karşılaştır", m);
    expect(m.calls).toBe(before + 1);
  });

  it("AI danışman: 'Hangisini almalıyım?' tek model çağrısı; api_usage chat_analysis; sağlayıcıya gidilmez; mesajda içerik yok", async () => {
    extraEnv = {
      CHAT_LIVE_ADVISOR: "on",
      CHAT_ADVISOR: "on",
      CHAT_ADVISOR_CLAIMS: "off",
    };
    const user = await newUser();
    extraEnv.CHAT_ADVISOR_USERS = String(user);
    const m = model();
    const first = await say(user, null, "İnternetten kablosuz kulaklık araştır", m);
    const afterSearch = fetched.length;
    const adv = await say(user, first.id, "Hangisini almalıyım?", m);
    const a = adv.last;
    if (a?.role !== "assistant" || a.kind !== "notice" || !a.live?.follow) {
      throw new Error(`follow yok: ${JSON.stringify(a)}`);
    }
    expect(a.live.follow).toMatchObject({ kind: "advice", ai: "done" });
    expect(advisorCalls).toBe(1);
    expect(m.calls).toBe(0);
    expect(fetched.length).toBe(afterSearch);
    const usage = await owner<{ operation: string; n: number }>(
      "SELECT operation, count(*)::int AS n FROM api_usage WHERE user_id = $1 GROUP BY operation ORDER BY operation",
      [user],
    );
    expect(usage).toEqual([
      { operation: "chat_analysis", n: 1 },
      { operation: "live_shopping_search", n: 1 },
    ]);
    const rows = await owner<{ payload: unknown }>(
      "SELECT payload FROM chat_message WHERE conversation_id = $1 AND role = 'assistant' ORDER BY seq",
      [first.id],
    );
    expect(withoutRandomIds(rows)).not.toMatch(/Ornek|Magaza|Kablosuz|1949|https?:/);

    // basit fiyat sorusu modeli çağırmaz
    await say(user, first.id, "hangisi daha ucuz", m);
    expect(advisorCalls).toBe(1);
  });

  it("AI danışman bayrakları kapalıyken 'Hangisini almalıyım?' modelsiz özetle cevaplanır", async () => {
    const user = await newUser();
    const m = model();
    const first = await say(user, null, "İnternetten kablosuz kulaklık araştır", m);
    const adv = await say(user, first.id, "Hangisini almalıyım?", m);
    const a = adv.last;
    expect(a?.role === "assistant" && a.kind === "notice" && a.live?.follow?.ai).toBe(
      "unavailable",
    );
    expect(advisorCalls).toBe(0);
  });

  it("bağlam yokken dürüst soru: sağlayıcı ve kredi yok", async () => {
    const user = await newUser();
    const m = model();
    const only = await say(user, null, "internette ürün ara", m);
    const last = only.last;
    if (last?.role !== "assistant" || last.kind !== "notice" || !last.live) {
      throw new Error(`live payload yok: ${JSON.stringify(last)}`);
    }
    expect(last.live.status).toBe("no_context");
    expect(m.calls).toBe(0);
    expect(fetched).toEqual([]);
  });
});
