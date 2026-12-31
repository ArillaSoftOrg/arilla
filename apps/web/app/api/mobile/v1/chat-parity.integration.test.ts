/**
 * Web ve mobil parite testi (karar 0386): aynı kullanıcı, aynı tur, aynı veri; web sayfası sunucuda
 * gerçekten çizilir, mobil uç çağrılır. Sahte yorumlayıcı, gerçek yerel Postgres ve Redis.
 *
 * `PERF_RUNS=30` ile aynı senaryolar ölçülür ve p50/p95 tablosu basılır (yalnız yerel karşılaştırma
 * tabanı: model gecikmesi sabittir, gerçek süre değildir).
 */
import { randomBytes } from "node:crypto";
import {
  type ChatInterpreter,
  createConversation,
  createSessionForUser,
  processPendingTurn,
} from "@arilla/core";
import { CHAT_LIVE_AUTO_COPY } from "@arilla/core/chat-auto-sections";
import { SEARCH_TURN_COPY } from "@arilla/core/chat-turn-copy";
import { createDatabase, getDatabase } from "@arilla/db";
import { createElement } from "react";
import { renderToReadableStream } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ConversationView } from "../../../sohbet/conversation-view.tsx";
import { GET, POST } from "./[...path]/route.ts";

const session = vi.hoisted(() => ({ token: "" }));
/** Sağlayıcı çağrılmaz: ortak adımın döndürdüğü sonuç sabitlenir, iki sunumun onu dizişi sınanır. */
const auto = vi.hoisted(() => ({ payload: null as unknown, calls: [] as { computed: boolean }[] }));
vi.mock("../../../../../../packages/core/src/chat/live-auto.ts", async (original) => ({
  ...(await original<object>()),
  ensureAutoShopping: async (_db: unknown, input: { computed: boolean }) => {
    auto.calls.push({ computed: input.computed });
    return auto.payload;
  },
}));
/** Kurucunun sonucu bir senaryoda değiştirilir: iki sunumun aynı kararı çizdiği sınanır. */
const composed = vi.hoisted(() => ({ change: null as null | ((turn: object) => object) }));
vi.mock("../../../../../../packages/core/src/chat/turn/compose-search.ts", async (original) => {
  const real =
    await original<
      typeof import("../../../../../../packages/core/src/chat/turn/compose-search.ts")
    >();
  return {
    ...real,
    composeSearchTurn: async (...args: Parameters<typeof real.composeSearchTurn>) => {
      const turn = await real.composeSearchTurn(...args);
      return composed.change ? (composed.change(turn) as typeof turn) : turn;
    },
  };
});
vi.mock("next/server", () => ({ after: () => {} }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: () => ({ value: session.token }),
    getAll: () => [],
    set: () => {},
    delete: () => {},
  }),
  headers: async () => new Headers(),
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("notFound");
  },
  redirect: () => {
    throw new Error("redirect");
  },
  useRouter: () => ({ push() {}, replace() {}, refresh() {}, prefetch() {} }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

function assertLocal(name: string): string {
  const url = process.env[name];
  if (!url || !["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname)) {
    throw new Error(`${name} yerel değil; bu test yalnızca yerel veritabanında çalışır.`);
  }
  return url;
}

const RUNS = Number(process.env.PERF_RUNS ?? "1");
const MODEL_MS = 200;
const AGENT = "ManiCepte/1.0.0 (android 36) Mobile";
const USAGE = { inputTokens: 5, outputTokens: 5, thoughtTokens: 0, totalTokens: 10 };

const SCENARIOS = [
  { name: "arama", message: "deri ceket", query: "deri ceket" },
  { name: "bos", message: "zzqx bulunmayan nesne", query: "zzqx bulunmayan nesne" },
] as const;

let modelCalls = 0;
function interpreterFor(query: string): ChatInterpreter {
  return {
    modelVersion: "test-model",
    async interpret(_request, opts) {
      modelCalls += 1;
      await new Promise((resolve) => setTimeout(resolve, MODEL_MS));
      opts?.onCall?.({ modelVersion: "test-model", httpStatus: 200, usage: USAGE });
      const value = {
        action: "search",
        message: "Bakıyorum.",
        question: null,
        intent: { reset: false, remove: [], query },
      };
      return { value, usage: USAGE, modelVersion: "test-model" };
    },
  };
}

let queries = 0;
/** Havuzdan açılan her bağlantının sorgusu sayılır (işlem içi sorgular dahil). */
function countQueries(): void {
  const pool = getDatabase().$client;
  pool.on("connect", (client) => {
    const original = client.query.bind(client) as (...args: unknown[]) => unknown;
    (client as unknown as { query: unknown }).query = (...args: unknown[]) => {
      queries += 1;
      return original(...args);
    };
  });
}

async function measured<T>(work: () => Promise<T>): Promise<[T, number, number]> {
  const before = queries;
  const started = performance.now();
  const value = await work();
  return [value, performance.now() - started, queries - before];
}

async function renderWeb(userId: number, conversationId: string) {
  const started = performance.now();
  const stream = await renderToReadableStream(
    createElement(ConversationView, { userId, conversationId }) as never,
  );
  const shellMs = performance.now() - started;
  await stream.allReady;
  const html = await new Response(stream).text();
  return { html, shellMs, readyMs: performance.now() - started };
}

const webSlugs = (html: string) =>
  [...html.matchAll(/data-result-card=""[\s\S]*?href="\/urun\/([^"?]+)/g)].map((m) => m[1]);

async function mobileView(token: string, id: string) {
  const response = await GET(
    new Request(`http://localhost/api/mobile/v1/chats/${id}`, {
      headers: { authorization: `Bearer ${token}`, "user-agent": AGENT },
    }),
    { params: Promise.resolve({ path: ["chats", id] }) },
  );
  return (await response.json()) as {
    messages: { role: string; blocks?: { type: string; products?: { slug: string }[] }[] }[];
  };
}

const samples = new Map<string, number[]>();
const sample = (key: string, value: number) =>
  samples.set(key, [...(samples.get(key) ?? []), value]);
const percentile = (values: number[], p: number) => {
  const sorted = [...values].sort((a, b) => a - b);
  return Math.round(sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)] ?? 0);
};

describe("web and mobile chat parity (decision 0386)", () => {
  let owner: ReturnType<typeof createDatabase>["$client"];
  const users: number[] = [];

  beforeAll(() => {
    assertLocal("DATABASE_URL");
    assertLocal("REDIS_URL");
    owner = createDatabase(assertLocal("DATABASE_URL_OWNER")).$client;
    vi.stubEnv("MOBILE_API_ENABLED", "true");
    vi.stubEnv("CHAT_DISCOVERY_ENABLED", "true");
    vi.stubEnv("CHAT_TURN_V3", "true");
    vi.stubEnv("CHAT_UX_V2", "true");
    vi.stubEnv("CHAT_DAILY_CALL_CAP", "100000");
    countQueries();
  });

  afterAll(async () => {
    if (RUNS > 1) {
      const rows = [...samples].map(([key, values]) => ({
        metric: key,
        p50: percentile(values, 0.5),
        p95: percentile(values, 0.95),
        n: values.length,
      }));
      process.stdout.write(`\nPERF ${JSON.stringify(rows)}\n`);
    }
    vi.unstubAllEnvs();
    await owner.query("DELETE FROM conversation WHERE user_id = ANY($1)", [users]);
    await owner.query("DELETE FROM api_usage WHERE user_id = ANY($1)", [users]);
    await owner.query("DELETE FROM app_user WHERE id = ANY($1)", [users]);
    await owner.end();
  });

  async function newUser() {
    const email = `parity-${randomBytes(6).toString("hex")}@example.test`;
    const { rows } = await owner.query(
      "INSERT INTO app_user (email) VALUES ($1) RETURNING id::int AS id",
      [email],
    );
    const id = rows[0].id as number;
    users.push(id);
    const token = await getDatabase().transaction((tx) =>
      createSessionForUser(tx, {
        userId: id,
        role: "user",
        isNewUser: false,
        provider: "email",
        ip: null,
        userAgent: AGENT,
      }),
    );
    return { id, token };
  }

  it("shows the automatic internet search on both platforms (decision 0357)", async () => {
    const user = await newUser();
    session.token = user.token;
    const created = await createConversation(getDatabase(), {
      userId: user.id,
      message: "zzqx bulunmayan nesne",
    });
    if (created.status !== "created") throw new Error(created.status);
    await processPendingTurn(getDatabase(), {
      userId: user.id,
      conversationId: created.conversationId,
      interpreter: interpreterFor("zzqx bulunmayan nesne"),
    });
    auto.payload = {
      v: 2,
      groups: [
        {
          target: null,
          live: { status: "empty", refs: [], shown: 0, found: 0 },
          exactRefs: [],
          similarRefs: [],
        },
      ],
    };
    try {
      const web = await renderWeb(user.id, created.conversationId);
      const mobile = JSON.stringify(await mobileView(user.token, created.conversationId));
      for (const line of [CHAT_LIVE_AUTO_COPY.intro, CHAT_LIVE_AUTO_COPY.noneFound]) {
        expect(web.html).toContain(line);
        expect(mobile).toContain(line);
      }
      // Arama ilk okuyanda hesaplanır; ikinci platform yalnız kayıtlı sonucu okur.
      expect(auto.calls.map((c) => c.computed)).toEqual([true, false]);
    } finally {
      auto.payload = null;
      auto.calls.length = 0;
    }
  });

  it("says the same about an unfinished search and its guidance on both platforms", async () => {
    const user = await newUser();
    session.token = user.token;
    const created = await createConversation(getDatabase(), {
      userId: user.id,
      message: "zzqx bulunmayan nesne",
    });
    if (created.status !== "created") throw new Error(created.status);
    await processPendingTurn(getDatabase(), {
      userId: user.id,
      conversationId: created.conversationId,
      interpreter: interpreterFor("zzqx bulunmayan nesne"),
    });
    const partner = SEARCH_TURN_COPY.comparePartnerUnknown("Model A");
    composed.change = (turn) => ({
      ...turn,
      incomplete: true,
      compared: ["Model A"],
      noteLines: [partner],
      advisor: {
        summary: "Genel olarak kumaşa bakmak işine yarar.",
        picks: [],
        notes: [],
        advice: null,
        followUps: [],
        tier: "title",
        scope: 0,
      },
    });
    const expected = [
      partner,
      "Genel olarak kumaşa bakmak işine yarar.",
      SEARCH_TURN_COPY.incompleteTitle,
    ];
    try {
      const web = await renderWeb(user.id, created.conversationId);
      const mobile = JSON.stringify(await mobileView(user.token, created.conversationId));
      for (const line of expected) {
        expect(web.html).toContain(line);
        expect(mobile).toContain(line);
      }
      vi.stubEnv("MOBILE_COMPOSER", "legacy");
      const before = JSON.stringify(await mobileView(user.token, created.conversationId));
      for (const line of expected) expect(before).not.toContain(line);
      expect(before).toContain(SEARCH_TURN_COPY.noResultsTitle);
    } finally {
      composed.change = null;
      vi.stubEnv("MOBILE_COMPOSER", "");
    }
  });

  it("lets only the owner retry a search, and never calls the model", async () => {
    const owningUser = await newUser();
    const stranger = await newUser();
    const created = await createConversation(getDatabase(), {
      userId: owningUser.id,
      message: "deri ceket",
    });
    if (created.status !== "created") throw new Error(created.status);
    await processPendingTurn(getDatabase(), {
      userId: owningUser.id,
      conversationId: created.conversationId,
      interpreter: interpreterFor("deri ceket"),
    });
    await mobileView(owningUser.token, created.conversationId);
    const calls = modelCalls;
    const retry = async (token: string) => {
      const path = `chats/${created.conversationId}/searches/2/retry`;
      const response = await POST(
        new Request(`http://localhost/api/mobile/v1/${path}`, {
          method: "POST",
          headers: { authorization: `Bearer ${token}`, "user-agent": AGENT },
          body: "{}",
        }),
        { params: Promise.resolve({ path: path.split("/") }) },
      );
      return (await response.json()) as { status: string };
    };
    expect((await retry(stranger.token)).status).toBe("not_found");
    // Başarılı arama yeniden denenmez.
    expect((await retry(owningUser.token)).status).not.toBe("accepted");
    expect(modelCalls).toBe(calls);
  });

  it.each(SCENARIOS)(
    "shows the same products in the same order: $name",
    async (scenario) => {
      for (let run = 0; run < RUNS; run += 1) {
        const user = await newUser();
        session.token = user.token;
        const created = await createConversation(getDatabase(), {
          userId: user.id,
          message: scenario.message,
        });
        if (created.status !== "created") throw new Error(created.status);
        const id = created.conversationId;
        const callsBefore = modelCalls;

        const [turn, turnMs, turnQueries] = await measured(() =>
          processPendingTurn(getDatabase(), {
            userId: user.id,
            conversationId: id,
            interpreter: interpreterFor(scenario.query),
          }),
        );
        expect(turn.status).toBe("answered");
        const [web, webMs, webQueries] = await measured(() => renderWeb(user.id, id));
        const [mobile, mobileMs, mobileQueries] = await measured(() => mobileView(user.token, id));
        // Yenileme ve iki platformdan okuma yeni model çağrısı üretmez.
        await renderWeb(user.id, id);
        await mobileView(user.token, id);
        expect(modelCalls - callsBefore).toBe(1);

        const mobileSlugs = mobile.messages
          .flatMap((m) => m.blocks ?? [])
          .flatMap((b) => (b.type === "products" ? (b.products ?? []).map((p) => p.slug) : []));
        expect(mobileSlugs).toEqual(webSlugs(web.html));
        if (scenario.name === "arama") expect(mobileSlugs.length).toBeGreaterThan(0);

        const key = (metric: string) => `${scenario.name}.${metric}`;
        sample(key("turn_ms"), turnMs);
        sample(key("turn_queries"), turnQueries);
        sample(key("web_first_text_ms"), turnMs + web.shellMs);
        sample(key("web_products_ms"), turnMs + web.readyMs);
        sample(key("web_view_ms"), webMs);
        sample(key("web_view_queries"), webQueries);
        sample(key("mobile_view_ms"), mobileMs);
        sample(key("mobile_total_ms"), turnMs + mobileMs);
        sample(key("mobile_view_queries"), mobileQueries);
        sample(key("model_calls"), modelCalls - callsBefore);
      }
    },
    600_000,
  );
});
