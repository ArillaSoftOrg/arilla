/**
 * Harici mağaza çıkışı ve geçici oturum verisi (karar 0323) — gerçek YEREL Postgres + Redis, SAHTE sağlayıcı (fixture).
 * Gerçek SerpApi'ye ve Gemini'ye istek ATILMAZ. Bu testler teknik davranışı doğrular; ticari kullanım/önbellekleme
 * hakkının hukuki onayı DEĞİLDİR.
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Database } from "@arilla/db";
import { sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { deleteAccount } from "../account/delete-account.ts";
import { getRedis } from "../redis/client.ts";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import type { WebSearchFlight } from "../web-search/guard.ts";
import { reserveLiveCredits, settleLiveCredits } from "../web-search/live-budget.ts";
import { fakeLiveRedis } from "../web-search/live-test-helpers.ts";
import { createSerpApiProvider } from "../web-search/serpapi/provider.ts";
import { emptyIntent } from "./intent.ts";
import {
  consumeLiveExit,
  defaultLiveSessionStore,
  LIVE_EXIT_TTL_SECONDS,
  type LiveTurnDeps,
  loadLiveChatCards,
  planLiveTurn,
  resolveLiveChatLink,
} from "./live-chat.ts";
import { type MemoryLiveStore, memoryLiveStore } from "./live-test-store.ts";
import { createConversation, purgeExpiredConversations } from "./service.ts";

const KEY = "SENTETIKANAHTAR0123456789abcdef";
const ENV = {
  LIVE_SHOPPING_ENABLED: "true",
  SERPAPI_API_KEY: KEY,
  CHAT_LIVE_SEARCH: "on",
  CHAT_LIVE_USERS: "*",
  CHAT_LIVE_OUTBOUND: "on",
  // Yalnız bu test sürecinin sahte sağlayıcı ortamı: kullanıcı başına saatlik sınır birden çok senaryoyu engellemesin.
  LIVE_SHOPPING_USER_SEARCH_HOUR: "50",
  LIVE_SHOPPING_USER_RESOLVE_HOUR: "50",
};
const run = `lx${Date.now().toString(36)}`;
const fixture = (name: string): string =>
  readFileSync(new URL(`../web-search/serpapi/__fixtures__/${name}`, import.meta.url), "utf8");

let db: Database;
const users: number[] = [];
let fetched: string[];
let clock: number;
let store: MemoryLiveStore;
let liveRedis: ReturnType<typeof fakeLiveRedis>;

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

function deps(over: Partial<LiveTurnDeps> = {}, env: Record<string, string> = ENV): LiveTurnDeps {
  return {
    env,
    provider: createSerpApiProvider({ apiKey: KEY, fetch: serve() }),
    planGate: { check: async () => ({ ok: true as const }) },
    // Kredi bütçesi ve kilit bu testte bellek içi (gerçek Redis kotası tüketilmez); davranış aynı betiktir.
    flight: memoryFlight(),
    budget: {
      reserve: (input: Parameters<typeof reserveLiveCredits>[0]) =>
        reserveLiveCredits(input, liveRedis.client),
      settle: (r: Parameters<typeof settleLiveCredits>[0], attempts: number) =>
        settleLiveCredits(r, attempts, liveRedis.client),
    },
    store,
    now: () => new Date(clock),
    ...over,
  };
}

async function seeded(user: number, conv = randomUUID()) {
  const plan = await planLiveTurn(
    db,
    {
      userId: user,
      conversationId: conv,
      messages: [{ role: "user", content: "internette de ara" }],
      intent: emptyIntent("kablosuz kulaklık"),
    },
    deps(),
  );
  if (plan?.live.status !== "ok") throw new Error(`arama: ${plan?.live.status}`);
  const cards = await loadLiveChatCards(store, conv, plan.live.refs);
  if (cards.state !== "ok") throw new Error("kart yok");
  const x100 = cards.cards.find((c) => /X100/.test(c.title));
  if (!x100) throw new Error("X100 yok");
  return { conv, ref: x100.ref, refs: plan.live.refs };
}

const tokenOf = (goPath: string | null): string => {
  const token = goPath?.split("/").at(-1);
  if (!token) throw new Error("goPath yok");
  return token;
};
const externalRows = (user: number) =>
  owner<Record<string, unknown>>(
    "SELECT * FROM external_click WHERE user_id = $1 ORDER BY created_at",
    [user],
  );

beforeAll(() => {
  db = getTestDb();
});
beforeEach(() => {
  fetched = [];
  clock = Date.parse("2026-12-19T10:00:00Z");
  store = memoryLiveStore(() => clock);
  liveRedis = fakeLiveRedis();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());
afterAll(async () => {
  for (const id of users) await deleteAccount(db, id);
});

describe("kayıtlı çıkış: jeton -> external_click -> yönlendirme", () => {
  it("tam akış: kayıt yazılır, katalog tablolarına dokunulmaz, saklanan alanlar minimum", async () => {
    const user = await newUser();
    const clicksBefore = await owner<{ n: number }>("SELECT count(*)::int AS n FROM click");
    const offersBefore = await owner<{ n: number }>("SELECT count(*)::int AS n FROM offer");
    const { conv, ref } = await seeded(user);
    const link = await resolveLiveChatLink(db, { userId: user, conversationId: conv, ref }, deps());
    expect(link.status).toBe("ok");
    expect(link.goPath).toMatch(new RegExp(`^/git/x/${conv}/[A-Za-z0-9_-]{24}$`));
    // mağaza adresi tarayıcıya giden sonuçta yok
    expect(JSON.stringify(link)).not.toMatch(/ornekmagaza\.example|https?:/);

    const exit = await consumeLiveExit(
      db,
      { conversationId: conv, token: tokenOf(link.goPath), userId: user, sessionId: `s-${run}-1` },
      deps(),
    );
    expect(exit.status).toBe("ok");
    if (exit.status !== "ok") return;
    expect(exit.url).toBe(
      "https://www.ornekmagaza.example/urun/ornek-marka-x100-siyah-1001?variant=77",
    );

    const rows = await externalRows(user);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      user_id: String(user),
      session_id: `s-${run}-1`,
      provider: "serpapi_google_shopping",
      live_ref: ref,
      link_kind: "listed_store",
      seller_host: "ornekmagaza.example",
      price_at_click: "194900",
      surface: "chat_live",
    });
    // KALICI KAYIT: tam URL, başlık, sorgu, tutamaç, anahtar YOK (kolon kümesi sabit)
    const columns = await owner<{ column_name: string }>(
      "SELECT column_name FROM information_schema.columns WHERE table_name = 'external_click' ORDER BY ordinal_position",
    );
    expect(columns.map((c) => c.column_name)).toEqual([
      "id",
      "user_id",
      "session_id",
      "provider",
      "live_ref",
      "link_kind",
      "seller_host",
      "price_at_click",
      "surface",
      "created_at",
    ]);
    expect(JSON.stringify(rows)).not.toMatch(/https?:|X100|kulaklık|page_token|SENTETIK/i);
    // `click` ve `offer` değişmedi; sahte offer_id yok
    expect((await owner<{ n: number }>("SELECT count(*)::int AS n FROM click"))[0]).toEqual(
      clicksBefore[0],
    );
    expect((await owner<{ n: number }>("SELECT count(*)::int AS n FROM offer"))[0]).toEqual(
      offersBefore[0],
    );
  });

  it("jeton tek kullanımlık; etiketli alternatif de ayrı jetonla kayıtlı çıkar (kind=alternative_store)", async () => {
    const user = await newUser();
    const { conv, ref } = await seeded(user);
    const link = await resolveLiveChatLink(db, { userId: user, conversationId: conv, ref }, deps());
    const token = tokenOf(link.goPath);
    const input = { conversationId: conv, token, userId: user, sessionId: `s-${run}-2` };
    expect((await consumeLiveExit(db, input, deps())).status).toBe("ok");
    expect((await consumeLiveExit(db, input, deps())).status).toBe("expired");
    expect(await externalRows(user)).toHaveLength(1);

    expect(link.alternatives.length).toBeGreaterThan(0);
    const alt = link.alternatives[0];
    expect(alt?.goPath).toMatch(new RegExp(`^/git/x/${conv}/`));
    const altExit = await consumeLiveExit(
      db,
      { ...input, token: tokenOf(alt?.goPath ?? null) },
      deps(),
    );
    expect(altExit.status).toBe("ok");
    const rows = await externalRows(user);
    expect(rows.map((r) => r.link_kind)).toEqual(["listed_store", "alternative_store"]);
  });

  it("jeton başka kullanıcıya ait olamaz; bayrak kapalıyken çıkış yok; biçimsiz girdi reddedilir", async () => {
    const owner1 = await newUser();
    const other = await newUser();
    const { conv, ref } = await seeded(owner1);
    const link = await resolveLiveChatLink(
      db,
      { userId: owner1, conversationId: conv, ref },
      deps(),
    );
    const token = tokenOf(link.goPath);
    const base = { conversationId: conv, token, sessionId: `s-${run}-3` };
    expect((await consumeLiveExit(db, { ...base, userId: other }, deps())).status).toBe(
      "forbidden",
    );
    expect(await externalRows(other)).toHaveLength(0);
    expect(
      (
        await consumeLiveExit(
          db,
          { ...base, userId: owner1 },
          deps({}, { ...ENV, CHAT_LIVE_OUTBOUND: "" }),
        )
      ).status,
    ).toBe("disabled");
    expect(
      (await consumeLiveExit(db, { ...base, userId: owner1, token: "kisa" }, deps())).status,
    ).toBe("invalid");
    expect(
      (await consumeLiveExit(db, { ...base, userId: owner1, conversationId: "x" }, deps())).status,
    ).toBe("invalid");
  });

  it("YALNIZ doğrulanmış mağaza adresi: http, kimlik bilgili, arama sayfası ve Google adresi reddedilir", async () => {
    const user = await newUser();
    const conv = randomUUID();
    const ref = `lr_${"a".repeat(20)}`;
    for (const [i, url] of [
      "http://www.ornekmagaza.example/urun/x-1",
      "https://user:pw@www.ornekmagaza.example/urun/x-1",
      "https://www.ornekmagaza.example/search?q=kulaklik",
      "https://www.google.com/search?q=kulaklik",
      "https://127.0.0.1/urun/x-1",
      "https://www.ornekmagaza.example/",
    ].entries()) {
      const token = `${"T".repeat(23)}${i}`;
      await store.put(
        `chatlive:${conv}:x:${token}`,
        JSON.stringify({
          userId: user,
          ref,
          provider: "serpapi_google_shopping",
          seller: "X",
          priceKurus: 1,
          kind: "listed_store",
          url,
        }),
        60,
      );
      const out = await consumeLiveExit(
        db,
        { conversationId: conv, token, userId: user, sessionId: `s-${run}-4` },
        deps(),
      );
      expect(out.status, url).toBe("invalid");
    }
    expect(await externalRows(user)).toHaveLength(0);
  });

  it("FAIL-CLOSED: kayıt yazılamazsa adres döndürülmez", async () => {
    const user = await newUser();
    const { conv, ref } = await seeded(user);
    const link = await resolveLiveChatLink(db, { userId: user, conversationId: conv, ref }, deps());
    const broken = {
      insert: () => ({
        values: () => ({
          returning: async () => {
            throw new Error("db kapalı");
          },
        }),
      }),
    } as never;
    const out = await consumeLiveExit(
      broken,
      { conversationId: conv, token: tokenOf(link.goPath), userId: user, sessionId: `s-${run}-5` },
      deps(),
    );
    expect(out).toEqual({ status: "record_failed" });
    expect(JSON.stringify(out)).not.toMatch(/https?:/);
  });
});

describe("kredi: aynı ürünün tekrar tıklanması ek kredi harcamaz", () => {
  it("ikinci tıklama, başka satıcı teklifi ve çıkış jetonu üretimi sağlayıcıya gitmez", async () => {
    const user = await newUser();
    const { conv, ref } = await seeded(user);
    const input = { userId: user, conversationId: conv, ref };
    const first = await resolveLiveChatLink(db, input, deps());
    expect(first.status).toBe("ok");
    const again = await resolveLiveChatLink(db, input, deps());
    expect(again.status).toBe("ok");
    const second = await resolveLiveChatLink(db, { ...input, offerIndex: 1 }, deps());
    expect(["ok", "no_link"]).toContain(second.status);
    expect(fetched.filter((k) => k === "immersive")).toHaveLength(1);
    const usage = await owner<{ operation: string; n: number }>(
      "SELECT operation, count(*)::int AS n FROM api_usage WHERE user_id = $1 AND operation LIKE 'live_shopping%' GROUP BY operation ORDER BY operation",
      [user],
    );
    expect(usage).toEqual([
      { operation: "live_shopping_resolve", n: 1 },
      { operation: "live_shopping_search", n: 1 },
    ]);
  });
});

describe("tekrar tıklama: tüketilmiş jeton yerine önbellekten yeni jeton (kredi harcanmaz)", () => {
  it("1. jeton tek kullanımlık; çözümleme önbellekten yeni jeton üretir; her çıkış kendi external_click satırını yazar", async () => {
    const user = await newUser();
    const { conv, ref } = await seeded(user);
    const input = { userId: user, conversationId: conv, ref };
    const first = await resolveLiveChatLink(db, input, deps());
    expect(first.status).toBe("ok");
    const out1 = await consumeLiveExit(
      db,
      {
        conversationId: conv,
        token: tokenOf(first.goPath),
        userId: user,
        sessionId: `s-${run}-r1`,
      },
      deps(),
    );
    expect(out1.status).toBe("ok");
    // aynı jetonla ikinci tıklama: yönlendirme YOK, satır YOK
    const dead = await consumeLiveExit(
      db,
      {
        conversationId: conv,
        token: tokenOf(first.goPath),
        userId: user,
        sessionId: `s-${run}-r2`,
      },
      deps(),
    );
    expect(dead).toEqual({ status: "expired" });
    // önbellekten yeni jeton: sağlayıcıya gidilmez
    const fetchedBefore = fetched.length;
    const renewed = await resolveLiveChatLink(db, input, deps());
    expect(renewed.status).toBe("ok");
    expect(renewed.goPath).not.toBe(first.goPath);
    expect(fetched).toHaveLength(fetchedBefore);
    const out2 = await consumeLiveExit(
      db,
      {
        conversationId: conv,
        token: tokenOf(renewed.goPath),
        userId: user,
        sessionId: `s-${run}-r3`,
      },
      deps(),
    );
    expect(out2.status).toBe("ok");
    const clicks = await owner<{ n: number }>(
      "SELECT count(*)::int AS n FROM external_click WHERE user_id = $1",
      [user],
    );
    expect(clicks[0]?.n).toBe(2);
    const usage = await owner<{ operation: string; n: number }>(
      "SELECT operation, count(*)::int AS n FROM api_usage WHERE user_id = $1 AND operation LIKE 'live_shopping%' GROUP BY operation ORDER BY operation",
      [user],
    );
    expect(usage).toEqual([
      { operation: "live_shopping_resolve", n: 1 },
      { operation: "live_shopping_search", n: 1 },
    ]);
  });

  it("izin listesinde olmayan hesap çıkışı kullanamaz: yönlendirme ve satır yok", async () => {
    const user = await newUser();
    const { conv, ref } = await seeded(user);
    const link = await resolveLiveChatLink(db, { userId: user, conversationId: conv, ref }, deps());
    expect(link.status).toBe("ok");
    const closed = { env: { ...ENV, CHAT_LIVE_USERS: "1" } };
    const out = await consumeLiveExit(
      db,
      { conversationId: conv, token: tokenOf(link.goPath), userId: user, sessionId: `s-${run}-n1` },
      deps(closed),
    );
    expect(out).toEqual({ status: "disabled" });
    const clicks = await owner<{ n: number }>(
      "SELECT count(*)::int AS n FROM external_click WHERE user_id = $1",
      [user],
    );
    expect(clicks[0]?.n).toBe(0);
  });
});

describe("geçici veri ömrü: mutlak üst sınır 30 dk", () => {
  it("hiçbir kayıt 30 dk'dan uzun TTL almaz; çözümleme ve jeton ömrü uzatmaz", async () => {
    const user = await newUser();
    const { conv, ref } = await seeded(user);
    expect(store.maxTtl()).toBeLessThanOrEqual(1800);
    clock += 20 * 60 * 1000; // 20 dk sonra
    const link = await resolveLiveChatLink(db, { userId: user, conversationId: conv, ref }, deps());
    expect(link.status).toBe("ok");
    // ürün kaydı kalan ömürle yeniden yazıldı (≈10 dk), 30 dk'ya UZAMADI
    expect(store.maxTtl()).toBeLessThanOrEqual(10 * 60);
    expect(store.maxTtl()).toBeLessThanOrEqual(LIVE_EXIT_TTL_SECONDS);
    clock += 11 * 60 * 1000; // toplam 31 dk
    expect(store.keys()).toEqual([]);
    const late = await resolveLiveChatLink(db, { userId: user, conversationId: conv, ref }, deps());
    expect(late.status).toBe("expired");
    expect(late.goPath).toBeNull();
  });

  it("CHAT_LIVE_TTL_SECONDS 30 dk üstünde bile 30 dk'ya sınırlanır", async () => {
    const user = await newUser();
    const conv = randomUUID();
    const plan = await planLiveTurn(
      db,
      {
        userId: user,
        conversationId: conv,
        messages: [{ role: "user", content: "internette de ara" }],
        intent: emptyIntent("kablosuz kulaklık"),
      },
      deps({}, { ...ENV, CHAT_LIVE_TTL_SECONDS: "86400" }),
    );
    expect(plan?.live.status).toBe("ok");
    expect(store.maxTtl()).toBeLessThanOrEqual(1800);
  });
});

describe("temizlik: sohbet ve hesap silinince geçici veri silinir", () => {
  it("purge: ürün, çözümleme ve çıkış jetonları gider; başka sohbetin kayıtları kalır", async () => {
    const user = await newUser();
    const a = await seeded(user);
    const b = await seeded(user);
    await resolveLiveChatLink(db, { userId: user, conversationId: a.conv, ref: a.ref }, deps());
    expect(store.keys().some((k) => k.startsWith(`chatlive:${a.conv}:x:`))).toBe(true);
    const removed = await store.purge(a.conv);
    expect(removed).toBeGreaterThan(0);
    expect(store.keys().filter((k) => k.includes(a.conv))).toEqual([]);
    expect(store.keys().some((k) => k.includes(b.conv))).toBe(true);
  });

  it("hesap silme (gerçek Redis): sohbet anahtarları silinir, external_click kimliksizleşir ama satır kalır", async () => {
    const user = await newUser();
    const created = await createConversation(db, {
      userId: user,
      message: `${run} deneme sohbeti`,
    });
    if (created.status !== "created") throw new Error("sohbet oluşmadı");
    const conv = created.conversationId;
    const redis = getRedis();
    const keys = [
      `chatlive:${conv}:lr_${"c".repeat(20)}:p`,
      `chatlive:${conv}:x:${"Z".repeat(24)}`,
    ];
    for (const key of keys) await redis.set(key, "{}", "EX", 600);
    await owner(
      "INSERT INTO external_click (user_id, session_id, provider, live_ref, link_kind, seller_host, price_at_click) VALUES ($1, $2, 'serpapi_google_shopping', $3, 'listed_store', 'www.ornekmagaza.example', 100)",
      [user, `s-${run}-del`, `lr_${"c".repeat(20)}`],
    );
    await deleteAccount(db, user);
    users.splice(users.indexOf(user), 1);
    for (const key of keys) expect(await redis.exists(key)).toBe(0);
    const rows = await owner<{ user_id: string | null }>(
      "SELECT user_id FROM external_click WHERE session_id = $1",
      [`s-${run}-del`],
    );
    expect(rows).toEqual([{ user_id: null }]);
  });

  it("saklama temizliği (purgeExpiredConversations): silinen sohbetin Redis anahtarları da silinir", async () => {
    const user = await newUser();
    const created = await createConversation(db, { userId: user, message: `${run} eski sohbet` });
    if (created.status !== "created") throw new Error("sohbet oluşmadı");
    const conv = created.conversationId;
    await owner(
      "UPDATE conversation SET last_message_at = now() - interval '200 days' WHERE id = $1",
      [conv],
    );
    const key = `chatlive:${conv}:lr_${"d".repeat(20)}:p`;
    await getRedis().set(key, "{}", "EX", 600);
    await purgeExpiredConversations(db);
    expect(await getRedis().exists(key)).toBe(0);
  });

  it("Redis deposu: UUID olmayan sohbet kimliğiyle desen genişletilmez", async () => {
    const real = defaultLiveSessionStore();
    const keep = `chatlive:${randomUUID()}:lr_${"e".repeat(20)}:p`;
    await getRedis().set(keep, "{}", "EX", 600);
    expect(await real.purge("*")).toBe(0);
    expect(await real.purge("x:*")).toBe(0);
    expect(await getRedis().exists(keep)).toBe(1);
    await getRedis().del(keep);
  });
});

describe("veritabanı yetkileri: external_click yalnız ekleme", () => {
  it("arilla_app DELETE ve user_id dışında UPDATE yapamaz; user_id kimliksizleştirme çalışır", async () => {
    const user = await newUser();
    await owner(
      "INSERT INTO external_click (user_id, session_id, provider, live_ref, link_kind, seller_host) VALUES ($1, $2, 'serpapi_google_shopping', $3, 'listed_store', 'www.ornekmagaza.example')",
      [user, `s-${run}-perm`, `lr_${"f".repeat(20)}`],
    );
    await expect(
      db.execute(sql`DELETE FROM external_click WHERE session_id = ${`s-${run}-perm`}`),
    ).rejects.toThrow();
    await expect(
      db.execute(
        sql`UPDATE external_click SET seller_host = 'baska.example' WHERE session_id = ${`s-${run}-perm`}`,
      ),
    ).rejects.toThrow();
    await db.execute(
      sql`UPDATE external_click SET user_id = NULL WHERE session_id = ${`s-${run}-perm`}`,
    );
    const rows = await owner<{ user_id: string | null }>(
      "SELECT user_id FROM external_click WHERE session_id = $1",
      [`s-${run}-perm`],
    );
    expect(rows).toEqual([{ user_id: null }]);
  });

  it("CHECK kısıtları: tam URL ve geçersiz referans kabul edilmez", async () => {
    const bad = (host: string, ref: string) =>
      owner(
        "INSERT INTO external_click (session_id, provider, live_ref, link_kind, seller_host) VALUES ($1, 'serpapi_google_shopping', $2, 'listed_store', $3)",
        [`s-${run}-chk`, ref, host],
      );
    await expect(
      bad("https://www.ornekmagaza.example/urun/1", `lr_${"a".repeat(20)}`),
    ).rejects.toThrow();
    await expect(bad("www.ornekmagaza.example", "lr_kisa")).rejects.toThrow();
  });
});
