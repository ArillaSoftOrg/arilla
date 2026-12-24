import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WebSearchFlight } from "../web-search/guard.ts";
import { reserveLiveCredits, settleLiveCredits } from "../web-search/live-budget.ts";
import type { PlanGate } from "../web-search/live-plan.ts";
import { fakeLiveRedis } from "../web-search/live-test-helpers.ts";
import { createSerpApiProvider } from "../web-search/serpapi/provider.ts";
import { parseChatAction } from "./actions.ts";
import { emptyIntent } from "./intent.ts";
import {
  asksLiveProductSearch,
  type ChatLivePayload,
  isChatLiveEnabled,
  isChatLiveEnabledFor,
  isChatLiveOutboundEnabled,
  isChatLiveUserAllowed,
  LIVE_CHAT_CAPABILITIES,
  type LiveSessionStore,
  type LiveTurnDeps,
  type LiveTurnMessage,
  liveChatRef,
  liveEvidenceOf,
  loadLiveChatCards,
  parseChatLivePayload,
  parseLiveRequestText,
  planLiveTurn,
  resolveLiveChatLink,
  stripApostropheSuffixes,
} from "./live-chat.ts";
import { planLiveFollowUp } from "./live-followup-turn.ts";
import { type MemoryLiveStore, memoryLiveStore } from "./live-test-store.ts";

const KEY = "SENTETIKANAHTAR0123456789abcdef";
const ENV = {
  LIVE_SHOPPING_ENABLED: "true",
  SERPAPI_API_KEY: KEY,
  CHAT_LIVE_SEARCH: "on",
  CHAT_LIVE_USERS: "*",
};
const CONV = "11111111-1111-4111-8111-111111111111";
const OTHER_CONV = "22222222-2222-4222-8222-222222222222";
const fixture = (name: string): string =>
  readFileSync(new URL(`../web-search/serpapi/__fixtures__/${name}`, import.meta.url), "utf8");

const intent = (
  query = "kablosuz kulaklık",
  extra: Partial<ReturnType<typeof emptyIntent>> = {},
) => ({
  ...emptyIntent(query),
  ...extra,
});
const userMsg = (content: string) => ({ role: "user" as const, content });

describe("asksLiveProductSearch", () => {
  it("açık internet ürün araması istekleri", () => {
    for (const text of [
      "internette de ara",
      "Bunu internetten ara lütfen",
      "başka mağazalarda da bak",
      "internette ürün araştırması yapar mısın, bul",
      "katalog dışında da ürün ara",
    ]) {
      expect(asksLiveProductSearch(text), text).toBe(true);
    }
  });

  it("yorum/inceleme, belirsiz ve katalog soruları eşleşmez", () => {
    for (const text of [
      "internette yorumlarına bak",
      "bu ürünün incelemelerini internette ara",
      "internet hızı nasıl",
      "daha ucuz göster",
      "siyah olsun",
      "ilk ürün neden iyi",
      "ara",
    ]) {
      expect(asksLiveProductSearch(text), text).toBe(false);
    }
  });
});

describe("chat live bayrakları: varsayılan kapalı", () => {
  it("boş ortamda ikisi de kapalı", () => {
    expect(isChatLiveEnabled({})).toBe(false);
    expect(isChatLiveOutboundEnabled({})).toBe(false);
    expect(isChatLiveEnabled({ CHAT_LIVE_SEARCH: "on" })).toBe(true);
  });

  it("kullanıcı izin listesi: bayrak tek başına kimseye açmaz (fail-closed); '*' yalnız açıkça", () => {
    const on = { CHAT_LIVE_SEARCH: "on" };
    expect(isChatLiveEnabledFor(7, on)).toBe(false);
    expect(isChatLiveEnabledFor(7, { ...on, CHAT_LIVE_USERS: "" })).toBe(false);
    expect(isChatLiveEnabledFor(7, { ...on, CHAT_LIVE_USERS: "70,17" })).toBe(false);
    expect(isChatLiveEnabledFor(7, { ...on, CHAT_LIVE_USERS: "1, 7" })).toBe(true);
    expect(isChatLiveEnabledFor(7, { ...on, CHAT_LIVE_USERS: "*" })).toBe(true);
    // liste doğru olsa da sohbet bayrağı kapalıysa kapalı
    expect(isChatLiveEnabledFor(7, { CHAT_LIVE_USERS: "7" })).toBe(false);
    expect(isChatLiveUserAllowed(7, { CHAT_LIVE_USERS: "7" })).toBe(true);
  });
});

describe("planLiveTurn / resolveLiveChatLink (sahte sağlayıcı, ağ yok)", () => {
  let redis: ReturnType<typeof fakeLiveRedis>;
  let fetched: string[];
  let inserted: Record<string, unknown>[][];
  let mem: MemoryLiveStore;
  let puts: number;

  const db = {
    insert: () => ({
      values: async (rows: Record<string, unknown>[]) => {
        inserted.push(rows);
      },
    }),
  } as never;

  const store: LiveSessionStore = {
    async put(key, value, ttl) {
      puts++;
      return mem.put(key, value, ttl);
    },
    get: (key) => mem.get(key),
    take: (key) => mem.take(key),
    purge: (id) => mem.purge(id),
  };

  function serve(status = 200, searchFixture = "shopping-tr.json") {
    return (async (input: URL | string) => {
      const url = new URL(String(input));
      const kind =
        url.pathname === "/account.json"
          ? "account"
          : url.searchParams.get("engine") === "google_immersive_product"
            ? "immersive"
            : "search";
      fetched.push(kind);
      if (status !== 200) return new Response(JSON.stringify({ error: "x" }), { status });
      const body =
        kind === "account"
          ? fixture("account-free.json")
          : kind === "immersive"
            ? fixture("immersive-multi-store.json")
            : fixture(searchFixture);
      return new Response(body, { status: 200 });
    }) as unknown as typeof fetch;
  }

  const okGate: PlanGate = { check: async () => ({ ok: true }) };

  function deps(over: Partial<LiveTurnDeps> = {}, env: Record<string, string> = ENV): LiveTurnDeps {
    const held = new Set<string>();
    const flight: WebSearchFlight = {
      acquire: async (key) => {
        if (held.has(key)) return false;
        held.add(key);
        return true;
      },
      release: async (key) => {
        held.delete(key);
      },
    };
    return {
      env,
      provider: createSerpApiProvider({ apiKey: KEY, fetch: serve() }),
      planGate: okGate,
      flight,
      store,
      budget: {
        reserve: (input: Parameters<typeof reserveLiveCredits>[0]) =>
          reserveLiveCredits(input, redis.client),
        settle: (r: Parameters<typeof settleLiveCredits>[0], attempts: number) =>
          settleLiveCredits(r, attempts, redis.client),
      },
      ...over,
    };
  }

  const turn = (text: string, i = intent(), messages: LiveTurnMessage[] = [userMsg(text)]) => ({
    userId: 7,
    conversationId: CONV,
    messages,
    intent: i,
  });

  beforeEach(() => {
    redis = fakeLiveRedis();
    fetched = [];
    inserted = [];
    mem = memoryLiveStore();
    puts = 0;
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it("sohbet bayrağı kapalıyken null: normal akış değişmez, sağlayıcıya gidilmez", async () => {
    const plan = await planLiveTurn(
      db,
      turn("internette de ara"),
      deps({}, { ...ENV, CHAT_LIVE_SEARCH: "off" }),
    );
    expect(plan).toBeNull();
    expect(fetched).toEqual([]);
    expect(puts).toBe(0);
  });

  it("açık talep olmayan mesaj null: otomatik tetik yok", async () => {
    expect(await planLiveTurn(db, turn("daha ucuz göster"), deps())).toBeNull();
    expect(fetched).toEqual([]);
  });

  it("ilk mesajda yeni ürün: bağlam olmadan 'internette iPhone 17 ara' aramayı başlatır", async () => {
    const plan = await planLiveTurn(db, turn("İnternette iPhone 17 ara", null as never), deps());
    expect(plan?.live.status).toBe("ok");
    expect(plan?.live.query).toBe("iphone 17");
    expect(fetched).toEqual(["search"]);
  });

  describe("model / nesil / varyant (gerçek E2E 2026-12-22)", () => {
    const iphoneDeps = () =>
      deps({
        provider: createSerpApiProvider({
          apiKey: KEY,
          fetch: serve(200, "shopping-iphone15-recorded.json"),
        }),
      });

    it("\"iPhone 15'i internette de ara\": sorgu 'iphone 15'; ana sonuçta yalnız baz 15, 6 alternatif ayrı", async () => {
      const plan = await planLiveTurn(
        db,
        turn("iPhone 15'i internette de ara", null as never),
        iphoneDeps(),
      );
      expect(plan?.live.status).toBe("ok");
      expect(plan?.live.query).toBe("iphone 15");
      expect(fetched).toEqual(["search"]);
      expect(plan?.live.shown).toBe(2);
      expect(plan?.live.refs).toHaveLength(2);
      expect(plan?.live.alt).toHaveLength(6);
      expect(plan?.content).toContain("alternatif modelleri göster");
      // Mesaja ürün adı/fiyat yazılmaz (karar 0323).
      expect(JSON.stringify(plan)).not.toMatch(/Pro Max|₺|Getmobil/);

      const main = await loadLiveChatCards(store, CONV, plan?.live.refs ?? []);
      expect(main.state === "ok" && main.cards.map((c) => c.title)).toEqual([
        "APPLE iPhone 15",
        "Apple iPhone 15 - Pembe / 128GB / Çevre dostu",
      ]);
      const alt = await loadLiveChatCards(store, CONV, plan?.live.alt ?? []);
      expect(alt.state === "ok" && alt.cards.every((c) => c.fit === "alternative")).toBe(true);
      expect(alt.state === "ok" && alt.cards.every((c) => c.note !== null)).toBe(true);
    });

    it("yenilenmiş ürünler kartta AÇIKÇA etiketlenir: Myrefurbished (mağaza adı) ve 'Yenilenmiş' (başlık); yeni ürün etiketsiz", async () => {
      const plan = await planLiveTurn(
        db,
        turn("iPhone 15'i internette de ara", null as never),
        iphoneDeps(),
      );
      const main = await loadLiveChatCards(store, CONV, plan?.live.refs ?? []);
      const alt = await loadLiveChatCards(store, CONV, plan?.live.alt ?? []);
      expect(main.state === "ok" && main.cards.map((c) => [c.priceSeller, c.condition])).toEqual([
        ["n11", null],
        ["Myrefurbished", "refurbished"],
      ]);
      const refurb = alt.state === "ok" ? alt.cards.find((c) => /Yenilenmiş/.test(c.title)) : null;
      expect(refurb?.condition).toBe("refurbished");
      const pro =
        alt.state === "ok" ? alt.cards.find((c) => c.title === "Apple iPhone 15 Pro") : null;
      expect(pro?.condition).toBeNull();
    });

    it('"alternatif modelleri göster": sağlayıcıya GİTMEZ; alternatifler ayrı görünümde, ana görünüm bozulmaz', async () => {
      const d = iphoneDeps();
      const first = await planLiveTurn(db, turn("iPhone 15'i internette de ara", null as never), d);
      const fetchedAfterSearch = fetched.length;
      const messages: LiveTurnMessage[] = [
        userMsg("iPhone 15'i internette de ara"),
        { role: "assistant", content: first?.content ?? "", live: first?.live ?? null },
        userMsg("alternatif modelleri göster"),
      ];
      const follow = await planLiveFollowUp(
        { userId: 7, conversationId: CONV, messages },
        { ...d },
      );
      expect(fetched).toHaveLength(fetchedAfterSearch);
      expect(follow?.live.view).toBe("filtered");
      expect(follow?.live.refs).toEqual(first?.live.alt);
      expect(follow?.live.alt).toBeUndefined();
      expect(follow?.content).toContain("alternatif");
      const cards = await loadLiveChatCards(store, CONV, follow?.live.refs ?? []);
      expect(cards.state).toBe("ok");
      expect(cards.state === "ok" && cards.cards).toHaveLength(6);

      // Alternatif görünümden sonra tekrar istenirse yine asıl aramanın alternatifleri gelir.
      const again = await planLiveFollowUp(
        {
          userId: 7,
          conversationId: CONV,
          messages: [
            ...messages,
            { role: "assistant", content: follow?.content ?? "", live: follow?.live ?? null },
            userMsg("diğer modelleri göster"),
          ],
        },
        { ...d },
      );
      expect(again?.live.refs).toEqual(first?.live.alt);
      expect(fetched).toHaveLength(fetchedAfterSearch);
    });

    it("model söylemeyen sorguda alternatif ayrılmaz; alternatif yoksa dürüst yanıt", async () => {
      const d = iphoneDeps();
      const first = await planLiveTurn(db, turn("internette iphone ara", null as never), d);
      expect(first?.live.alt).toBeUndefined();
      const follow = await planLiveFollowUp(
        {
          userId: 7,
          conversationId: CONV,
          messages: [
            userMsg("internette iphone ara"),
            { role: "assistant", content: first?.content ?? "", live: first?.live ?? null },
            userMsg("alternatif modelleri göster"),
          ],
        },
        { ...d },
      );
      expect(follow?.content).toContain("gösterecek alternatif yok");
      expect(follow?.live.refs).toEqual([]);
    });

    it("yalnız alternatif bulunursa 'empty' + alt; aynı istek ikinci krediyi harcamaz", async () => {
      const d = iphoneDeps();
      const first = await planLiveTurn(db, turn("internette iphone 14 ara", null as never), d);
      expect(first?.live.status).toBe("empty");
      expect(first?.live.alt?.length).toBeGreaterThan(0);
      expect(first?.content).toContain("aradığın modelde ürün bulamadım");
      const searches = fetched.filter((f) => f === "search").length;
      const second = await planLiveTurn(
        db,
        turn("internette iphone 14 ara", null as never, [
          userMsg("internette iphone 14 ara"),
          { role: "assistant", content: first?.content ?? "", live: first?.live ?? null },
          userMsg("internette iphone 14 ara"),
        ]),
        d,
      );
      expect(second?.live.status).toBe("already_requested");
      expect(second?.live.alt).toEqual(first?.live.alt);
      expect(fetched.filter((f) => f === "search")).toHaveLength(searches);
    });
  });

  it("'3000 TL altı kulaklık' mesajdan bütçe ve ürün çıkarır; bütçe dışı kart yok", async () => {
    const plan = await planLiveTurn(
      db,
      turn("İnternetten 3000 TL altı kulaklık araştır", null as never),
      deps(),
    );
    expect(plan?.live.status).toBe("ok");
    expect(plan?.live.query).toBe("kulaklık");
    const cards = await loadLiveChatCards(store, CONV, plan?.live.refs ?? []);
    if (cards.state !== "ok") throw new Error("kart yok");
    expect(cards.cards.every((c) => c.priceKurus !== null && c.priceKurus <= 300_000)).toBe(true);
  });

  it("önce 'kulaklık arıyorum', sonra 'internette de ara': bağlamdaki ürün kullanılır", async () => {
    const plan = await planLiveTurn(
      db,
      turn("internette de ara", intent("kulaklık", { priceMax: 3000 })),
      deps(),
    );
    expect(plan?.live.query).toBe("kulaklık");
    expect(plan?.live.status).toBe("ok");
  });

  it("yeni ürün belirtilince önceki ürün ve bütçe bağlamı KULLANILMAZ", async () => {
    // bağlam: kulaklık, ≤ 50 TL (hiçbir şey uymaz); mesaj: yeni ürün, bütçe yok
    const plan = await planLiveTurn(
      db,
      turn("internette iPhone 17 ara", intent("kulaklık", { priceMax: 50 })),
      deps(),
    );
    expect(plan?.live.query).toBe("iphone 17");
    expect(plan?.live.query).not.toMatch(/kulaklık/);
    expect(plan?.live.status).toBe("ok");
  });

  it("yalnız renk niteleyicisi bağlamı daraltır: ürün bağlamdan kalır, yeni ürün sayılmaz", async () => {
    const plan = await planLiveTurn(
      db,
      turn("internette siyah olanı ara", intent("kablosuz kulaklık")),
      deps(),
    );
    expect(plan?.live.query).toBe("kablosuz kulaklık siyah");
  });

  it("bağlam yoksa soru sorar; sağlayıcıya gidilmez, kredi harcanmaz", async () => {
    const plan = await planLiveTurn(db, { ...turn("internette ara"), intent: null }, deps());
    expect(plan?.live.status).toBe("no_context");
    expect(plan?.content).toMatch(/ne aradığını/);
    expect(fetched).toEqual([]);
    expect(inserted).toEqual([]);
  });

  it("başarılı arama: kartlar oturum deposunda, yük yalnız referans ve durum taşır (içerik yok)", async () => {
    const plan = await planLiveTurn(db, turn("internette de ara"), deps());
    expect(plan?.live.status).toBe("ok");
    expect(plan?.live.refs.length).toBeGreaterThan(0);
    expect(fetched).toEqual(["search"]);
    const payload = JSON.stringify(plan?.live);
    expect(payload).not.toMatch(/Ornek|Magaza|1949|https?:/);
    expect(Buffer.byteLength(payload)).toBeLessThan(4096);
    expect(parseChatLivePayload(JSON.parse(payload))).toEqual(plan?.live);
    // api_usage: 1 arama satırı, kredi sayıldı
    expect(inserted[0]?.[0]).toMatchObject({ operation: "live_shopping_search", units: 1 });
    expect(mem.keys().every((k) => k.startsWith(`chatlive:${CONV}:lr_`))).toBe(true);

    const cards = await loadLiveChatCards(store, CONV, plan?.live.refs ?? []);
    expect(cards.state).toBe("ok");
    if (cards.state !== "ok") return;
    const x100 = cards.cards.find((c) => /X100/.test(c.title));
    expect(x100).toMatchObject({ source: "live_web", priceTrust: "listed", priceKurus: 194_900 });
    // kimlik ayrımı: katalog sayısal kimliği değil; başka sohbetin anahtarıyla okunamaz
    expect(x100?.ref).toMatch(/^lr_[0-9a-f]{20}$/);
    expect(Number.isNaN(Number(x100?.ref))).toBe(true);
    const foreign = await loadLiveChatCards(store, OTHER_CONV, plan?.live.refs ?? []);
    expect(foreign.state).toBe("expired");
  });

  it("bütçe uygunluk kontrolü yeniden kullanılır: bütçe dışı ürünler kartlara girmez", async () => {
    const plan = await planLiveTurn(
      db,
      turn("internette de ara", intent("kablosuz kulaklık", { priceMax: 1000 })),
      deps(),
    );
    expect(plan?.live.status).toBe("ok");
    const cards = await loadLiveChatCards(store, CONV, plan?.live.refs ?? []);
    if (cards.state !== "ok") throw new Error("kartlar yok");
    expect(cards.cards.length).toBeGreaterThan(0);
    expect(cards.cards.every((c) => c.priceKurus !== null && c.priceKurus <= 100_000)).toBe(true);
    expect(cards.cards.some((c) => /X100/.test(c.title))).toBe(false);

    const none = await planLiveTurn(
      db,
      turn("internette de ara", intent("kablosuz kulaklık", { priceMax: 50 }), [
        userMsg("internette de ara"),
      ]),
      deps(),
    );
    expect(none?.live.status).toBe("empty");
    expect(none?.live.found).toBeGreaterThan(0);
    expect(none?.live.refs).toEqual([]);
    expect(none?.content).toMatch(/uymadı/);
  });

  it("aynı istek aynı sohbette tekrar edilmez: yeni kredi yok, önceki referanslar yeniden kullanılır", async () => {
    const first = await planLiveTurn(db, turn("internette de ara"), deps());
    expect(first?.live.status).toBe("ok");
    const before = fetched.length;
    const again = await planLiveTurn(
      db,
      turn("internette tekrar ara", intent(), [
        userMsg("internette de ara"),
        { role: "assistant", content: first?.content ?? "x", live: first?.live ?? null },
        userMsg("internette tekrar ara"),
      ]),
      deps(),
    );
    expect(again?.live.status).toBe("already_requested");
    expect(again?.live.refs).toEqual(first?.live.refs);
    expect(fetched.length).toBe(before);
  });

  it("sohbet başına tavan: dördüncü farklı arama reddedilir", async () => {
    const prior: ChatLivePayload[] = ["a", "b", "c"].map((k, i) => ({
      v: 1,
      requestKey: `${i}`.repeat(16),
      status: "ok",
      query: k,
      refs: [],
      shown: 0,
      found: 0,
      expiresAt: null,
    }));
    const plan = await planLiveTurn(
      db,
      turn("internette ara", intent(), [
        ...prior.map((live) => ({ role: "assistant" as const, content: "x", live })),
        userMsg("internette ara"),
      ]),
      deps(),
    );
    expect(plan?.live.status).toBe("conversation_cap");
    expect(fetched).toEqual([]);
  });

  it("dürüst hata durumları: kota, sağlayıcı hatası, kapalı özellik; sahte başarı yok", async () => {
    const limited = await planLiveTurn(
      db,
      turn("internette ara"),
      deps({ provider: createSerpApiProvider({ apiKey: KEY, fetch: serve(429) }) }),
    );
    expect(limited?.live.status).toBe("limited");
    expect(limited?.live.refs).toEqual([]);

    const broken = await planLiveTurn(
      db,
      turn("internette ara", intent("telefon")),
      deps({ provider: createSerpApiProvider({ apiKey: KEY, fetch: serve(500) }) }),
    );
    expect(broken?.live.status).toBe("error");
    expect(broken?.content).toMatch(/başarısız/);

    const off = await planLiveTurn(
      db,
      turn("internette ara"),
      deps({}, { CHAT_LIVE_SEARCH: "on", CHAT_LIVE_USERS: "*" }),
    );
    expect(off?.live.status).toBe("disabled");
    expect(off?.content).toMatch(/kullanılamıyor/);

    const exhausted = await planLiveTurn(
      db,
      turn("internette ara", intent("ayakkabı")),
      deps({
        planGate: { check: async () => ({ ok: false, reason: "quota_exhausted" }) as never },
      }),
    );
    expect(exhausted?.live.status).toBe("plan_blocked");
    expect(exhausted?.content).toMatch(/kota/);
  });

  it("oturum deposu yoksa/yazılamıyorsa başarı taklit edilmez", async () => {
    const noStore = await planLiveTurn(db, turn("internette ara"), deps({ store: undefined }));
    expect(noStore?.live.status).toBe("unavailable");
    const failing: LiveSessionStore = {
      put: async () => {
        throw new Error("redis");
      },
      get: async () => null,
      take: async () => null,
      purge: async () => 0,
    };
    const plan = await planLiveTurn(
      db,
      turn("internette ara", intent("kulaklık")),
      deps({ store: failing }),
    );
    expect(plan?.live.status).toBe("unavailable");
    expect(plan?.live.refs).toEqual([]);
  });

  it("süresi dolan oturum: kartlar 'expired' döner", async () => {
    const plan = await planLiveTurn(db, turn("internette ara"), deps());
    mem.clear();
    expect((await loadLiveChatCards(store, CONV, plan?.live.refs ?? [])).state).toBe("expired");
  });

  describe("tıklama anında bağlantı çözümleme", () => {
    async function seeded() {
      const plan = await planLiveTurn(db, turn("internette ara"), deps());
      const cards = await loadLiveChatCards(store, CONV, plan?.live.refs ?? []);
      const card = cards.state === "ok" ? cards.cards.find((c) => /X100/.test(c.title)) : undefined;
      return { plan, card };
    }

    it("çıkış kapalıyken (varsayılan) sağlayıcıya gidilmez ve bağlantı verilmez", async () => {
      const { card } = await seeded();
      const before = fetched.length;
      const out = await resolveLiveChatLink(
        db,
        { userId: 7, conversationId: CONV, ref: card?.ref ?? "" },
        deps(),
      );
      expect(out.status).toBe("link_disabled");
      expect(out.goPath).toBeNull();
      expect(fetched.length).toBe(before);
    });

    it("çıkış açıkken: tıklamada 1 çözümleme çağrısı, güncel fiyat ve etiketli alternatifler; ikinci tıklama kredi harcamaz", async () => {
      const { card } = await seeded();
      const env = { ...ENV, CHAT_LIVE_OUTBOUND: "on" };
      const first = await resolveLiveChatLink(
        db,
        { userId: 7, conversationId: CONV, ref: card?.ref ?? "" },
        deps({}, env),
      );
      expect(first.status).toBe("ok");
      // mağaza adresi tarayıcıya verilmez: yalnız kayıtlı çıkış yolu
      expect(first.goPath).toMatch(new RegExp(`^/git/x/${CONV}/[A-Za-z0-9_-]{24}$`));
      expect(JSON.stringify(first)).not.toContain("ornekmagaza.example");
      expect(first.seller).toBe("Ornek Magaza");
      expect(first.currentPriceKurus).toBe(194_900);
      expect(first.alternatives.every((a) => a.seller !== "Ornek Magaza")).toBe(true);
      expect(fetched.filter((k) => k === "immersive")).toHaveLength(1);
      expect(inserted.at(-1)?.[0]).toMatchObject({ operation: "live_shopping_resolve", units: 1 });

      const second = await resolveLiveChatLink(
        db,
        { userId: 7, conversationId: CONV, ref: card?.ref ?? "" },
        deps({}, env),
      );
      expect(second.status).toBe("ok");
      expect(fetched.filter((k) => k === "immersive")).toHaveLength(1);
    });

    it("kart ile yönlendirilen teklif AYNI: fiyatı veren mağaza kartta ilk sırada ve çözümlenen mağazadır", async () => {
      const { card } = await seeded();
      const env = { ...ENV, CHAT_LIVE_OUTBOUND: "on" };
      const link = await resolveLiveChatLink(
        db,
        { userId: 7, conversationId: CONV, ref: card?.ref ?? "" },
        deps({}, env),
      );
      expect(link.status).toBe("ok");
      expect(card?.priceSeller).toBe(link.seller);
      expect(card?.sellers[0]).toBe(card?.priceSeller);
      expect(card?.priceKurus).toBe(link.currentPriceKurus);
    });

    it("tekrar tıklama / sayfa yenileme: önbellekten YENİ jeton, sağlayıcıya gidilmez, ek api_usage yok", async () => {
      const { card } = await seeded();
      const env = { ...ENV, CHAT_LIVE_OUTBOUND: "on" };
      const input = { userId: 7, conversationId: CONV, ref: card?.ref ?? "" };
      const first = await resolveLiveChatLink(db, input, deps({}, env));
      const usageAfterFirst = inserted.length;
      const fetchedAfterFirst = fetched.length;
      const again = await resolveLiveChatLink(db, input, deps({}, env));
      const third = await resolveLiveChatLink(db, input, deps({}, env));
      expect(first.status).toBe("ok");
      expect(again.status).toBe("ok");
      expect(third.status).toBe("ok");
      // her çağrı kendi tek kullanımlık jetonunu üretir (tüketilmiş jetonun yerine geçer)
      expect(new Set([first.goPath, again.goPath, third.goPath]).size).toBe(3);
      expect(again.seller).toBe(first.seller);
      expect(again.currentPriceKurus).toBe(first.currentPriceKurus);
      // kredi harcanmaz: ne ağ ne `api_usage`
      expect(fetched).toHaveLength(fetchedAfterFirst);
      expect(inserted).toHaveLength(usageAfterFirst);
      expect(fetched.filter((k) => k === "immersive")).toHaveLength(1);
    });

    it("kullanıcı izin listesi: listede olmayan hesap sağlayıcıya GİDEMEZ; listedeki gider", async () => {
      const { card } = await seeded();
      const input = { userId: 7, conversationId: CONV, ref: card?.ref ?? "" };
      const before = fetched.length;
      for (const users of [undefined, "", "1,2,3", "70"]) {
        const env = {
          ...ENV,
          CHAT_LIVE_OUTBOUND: "on",
          ...(users === undefined ? { CHAT_LIVE_USERS: "" } : { CHAT_LIVE_USERS: users }),
        };
        const out = await resolveLiveChatLink(db, input, deps({}, env));
        expect(out.status, `liste=${String(users)}`).toBe("disabled");
        expect(out.goPath).toBeNull();
      }
      expect(fetched).toHaveLength(before);
      const ok = await resolveLiveChatLink(
        db,
        input,
        deps({}, { ...ENV, CHAT_LIVE_OUTBOUND: "on", CHAT_LIVE_USERS: "3, 7 ,9" }),
      );
      expect(ok.status).toBe("ok");
    });

    it("başka sohbetin referansı ya da biçimsiz referans çözülmez", async () => {
      const { card } = await seeded();
      const env = { ...ENV, CHAT_LIVE_OUTBOUND: "on" };
      const before = fetched.length;
      const other = await resolveLiveChatLink(
        db,
        { userId: 7, conversationId: OTHER_CONV, ref: card?.ref ?? "" },
        deps({}, env),
      );
      expect(other.status).toBe("expired");
      const bad = await resolveLiveChatLink(
        db,
        { userId: 7, conversationId: CONV, ref: "12345" },
        deps({}, env),
      );
      expect(bad.status).toBe("not_found");
      expect(fetched.length).toBe(before);
    });

    it("kota tükendiyse dürüst durum; bağlantı verilmez", async () => {
      const { card } = await seeded();
      const env = { ...ENV, CHAT_LIVE_OUTBOUND: "on" };
      const out = await resolveLiveChatLink(
        db,
        { userId: 7, conversationId: CONV, ref: card?.ref ?? "" },
        deps(
          { planGate: { check: async () => ({ ok: false, reason: "quota_exhausted" }) as never } },
          env,
        ),
      );
      expect(out.status).toBe("plan_blocked");
      expect(out.goPath).toBeNull();
      expect(out.message).toMatch(/kota/);
    });
  });
});

describe("kimlik ve veri sözleşmesi", () => {
  it("harici referans katalog kimliği değildir ve sohbete bağlıdır", () => {
    const pid = "lp_00000000000000000000" as never;
    const a = liveChatRef(CONV, pid);
    expect(a).toMatch(/^lr_/);
    expect(a).not.toBe(liveChatRef(OTHER_CONV, pid));
  });

  it("karşılaştırma aksiyonu yalnız sayısal katalog kimliği kabul eder; harici referans reddedilir", () => {
    expect(
      parseChatAction({ kind: "compare", productIds: ["lr_" + "a".repeat(20), 5] }),
    ).toBeNull();
    expect(parseChatAction({ kind: "similar_to", productId: "lr_" + "a".repeat(20) })).toBeNull();
    expect(parseChatAction({ kind: "compare", productIds: [1, 2] })).not.toBeNull();
  });

  it("yetenekler: çalışanlar açık, tamamlanmayanlar kapalı", () => {
    expect(LIVE_CHAT_CAPABILITIES).toMatchObject({
      compare: true,
      filter: true,
      advice: true,
      similar: false,
    });
  });

  it("danışman kanıt sözleşmesi yalnız doğrulanabilir liste alanlarını taşır", () => {
    const evidence = liveEvidenceOf({
      ref: "lr_" + "b".repeat(20),
      source: "live_web",
      title: "X",
      sellers: ["A"],
      offerCount: 2,
      priceKurus: 100,
      priceTrust: "listed",
      fit: "fit",
      note: null,
    });
    expect(Object.keys(evidence).sort()).toEqual(
      ["fit", "priceKurus", "priceTrust", "ref", "sellers", "source", "title"].sort(),
    );
  });

  it("yük ayrıştırıcı bozuk ya da fazla alanlı girdiyi reddeder", () => {
    expect(parseChatLivePayload(null)).toBeNull();
    expect(parseChatLivePayload({ v: 2 })).toBeNull();
    expect(
      parseChatLivePayload({
        v: 1,
        requestKey: "zz",
        status: "ok",
        query: "",
        refs: [],
        shown: 0,
        found: 0,
      }),
    ).toBeNull();
    expect(
      parseChatLivePayload({
        v: 1,
        requestKey: "a".repeat(16),
        status: "ok",
        query: "x",
        refs: ["https://evil.example"],
        shown: 1,
        found: 1,
      }),
    ).toBeNull();
  });
});

describe("parseLiveRequestText: mesajın kendisinden ürün ve bütçe", () => {
  const cases: [string, string, string, number | null, number | null][] = [
    ["İnternette iPhone 17 ara", "iphone 17", "", null, null],
    ["İnternetten 3000 TL altı kulaklık araştır", "kulaklık", "", null, 3000],
    ["internette de ara", "", "", null, null],
    ["başka mağazalarda da bak", "", "", null, null],
    ["internette ürün ara", "", "", null, null],
    ["internette siyah olanı ara", "", "siyah", null, null],
    ["internette 2000-3000 TL arası robot süpürge bul", "robot süpürge", "", 2000, 3000],
    ["Internette su ısıtıcısı ara", "su ısıtıcısı", "", null, null],
    ["internetten etek ara", "etek", "", null, null],
    // Türkçe kesme işareti + çekim ekleri (gerçek E2E 2026-12-22: "iphone 15 i" çıkıyordu).
    ["iPhone 15'i internette de ara", "iphone 15", "", null, null],
    ["iPhone 15’i internette de ara", "iphone 15", "", null, null],
    ["iPhone 15'in fiyatını internette ara", "iphone 15 fiyatını", "", null, null],
    ["Galaxy S24'ü internetten bul", "galaxy s24", "", null, null],
    ["iPhone'u internette ara", "iphone", "", null, null],
    ["İnternette iPhone 15'e bak", "iphone 15", "", null, null],
    ["iPhone 15'leri internette göster", "iphone 15", "", null, null],
    ["iPhone 15'I internette ara", "iphone 15", "", null, null],
    ["internette 3000 TL altı kulaklık'ı ara", "kulaklık", "", null, 3000],
  ];
  for (const [text, product, refinement, min, max] of cases) {
    it(text, () => {
      expect(parseLiveRequestText(text)).toEqual({
        product,
        refinement,
        priceMinTl: min,
        priceMaxTl: max,
      });
    });
  }

  it("marka yazımındaki kesme işareti bozulmaz (yalnız Türkçe çekim ekleri atılır)", () => {
    expect(stripApostropheSuffixes("L'Oréal ruj")).toBe("L'Oréal ruj");
    expect(stripApostropheSuffixes("Levi's kot")).toBe("Levi's kot");
    expect(stripApostropheSuffixes("iPhone 15'i")).toBe("iPhone 15");
    expect(stripApostropheSuffixes("kesme işaretsiz iPhone 15")).toBe("kesme işaretsiz iPhone 15");
  });

  it("açık talep tespiti araştır fiilini de tanır", () => {
    expect(asksLiveProductSearch("İnternetten 3000 TL altı kulaklık araştır")).toBe(true);
    expect(asksLiveProductSearch("İnternette iPhone 17 ara")).toBe(true);
  });
});
