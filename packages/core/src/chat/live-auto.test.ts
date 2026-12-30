import type { Database } from "@arilla/db";
import { describe, expect, it, vi } from "vitest";
import type { SearchIntent } from "./contract.ts";
import {
  AUTO_LIMIT_CEILING,
  type AutoCounters,
  type AutoShoppingInput,
  type AutoStore,
  autoLimits,
  isExternalAutoEnabled,
  readAutoShopping,
  runAutoShopping,
} from "./live-auto.ts";
import {
  type ChatLivePayload,
  type LiveSessionStore,
  type LiveTurnPlan,
  liveChatRef,
} from "./live-chat.ts";
import type { IntentSearchResult } from "./search-adapter.ts";

const ENV = {
  CHAT_EXTERNAL_AUTO: "on",
  CHAT_EXTERNAL_AUTO_USERS: "7",
  CHAT_LIVE_SEARCH: "on",
  CHAT_LIVE_USERS: "7",
  LIVE_SHOPPING_ENABLED: "true",
  SERPAPI_API_KEY: "serp_test_key_0123456789",
  CHAT_LIVE_TTL_SECONDS: "1800",
} as const;

const DB = {} as Database;
const NOW = new Date("2026-12-30T10:00:00Z");

function intent(over: Partial<SearchIntent> = {}): SearchIntent {
  return {
    query: "klavye",
    category: null,
    brand: null,
    excludeBrands: [],
    colors: [],
    size: null,
    priceMin: null,
    priceMax: null,
    attributes: {},
    sort: null,
    ...over,
  };
}

function result(titles: { title: string; brandName?: string | null }[]): IntentSearchResult {
  return {
    outcome: {
      mode: titles.length === 0 ? "empty" : "results",
      items: titles.map((t, i) => ({
        productId: i + 1,
        title: t.title,
        brandName: t.brandName ?? null,
        minPrice: 100_000,
        inStock: true,
        match: { tier: "exact", relaxed: [] },
      })),
      total: titles.length,
      sort: "balanced",
      trace: { truncated: false },
    },
    droppedForPrice: 0,
    notes: [],
    relaxed: [],
  } as unknown as IntentSearchResult;
}

const SIMILAR_ONLY = result([
  { title: "Logitech K480 Bluetooth Klavye", brandName: "Logitech" },
  { title: "Logitech MK270 Klavye Mouse Seti", brandName: "Logitech" },
]);
const EXACT_FOUND = result([{ title: "Logitech K380 Bluetooth Klavye", brandName: "Logitech" }]);

function memoryState(): AutoStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    async get(key) {
      return data.get(key) ?? null;
    },
    async setNx(key, value) {
      if (data.has(key)) return false;
      data.set(key, value);
      return true;
    },
    async set(key, value) {
      data.set(key, value);
    },
  };
}

function memoryCounters(): AutoCounters & { data: Map<string, number> } {
  const data = new Map<string, number>();
  return {
    data,
    async incr(key) {
      const next = (data.get(key) ?? 0) + 1;
      data.set(key, next);
      return next;
    },
    async decr(key) {
      data.set(key, (data.get(key) ?? 0) - 1);
    },
  };
}

/** Kart başlıklarını anahtardan çözen sahte oturum deposu (yalnız `get` kullanılır). */
function cardStore(conversationId: string, titles: Record<string, string>): LiveSessionStore {
  return {
    async put() {},
    async take() {
      return null;
    },
    async purge() {
      return 0;
    },
    async get(key) {
      const ref = Object.keys(titles).find((r) => key.includes(r));
      if (!ref) return null;
      return JSON.stringify({
        productId: "lp_x",
        provider: "serpapi",
        exp: NOW.getTime() + 600_000,
        card: { ref, source: "live_web", title: titles[ref], sellers: [], offerCount: 1 },
        offers: [],
      });
    },
  };
}

function livePlan(over: Partial<ChatLivePayload> = {}): LiveTurnPlan {
  return {
    content: "ok",
    live: {
      v: 1,
      requestKey: "abcd".repeat(4),
      status: "ok",
      query: "q",
      refs: [],
      shown: 0,
      found: 3,
      expiresAt: null,
      ...over,
    },
  };
}

const base = (over: Partial<AutoShoppingInput> = {}): AutoShoppingInput => ({
  userId: 7,
  conversationId: "c-1",
  messageSeq: 2,
  source: "text",
  intent: intent({ query: "logitech k380 klavye", brand: "Logitech" }),
  userText: "logitech k380 klavye",
  result: SIMILAR_ONLY,
  need: "product_search",
  ...over,
});

function harness(planImpl?: () => Promise<LiveTurnPlan | null>) {
  const state = memoryState();
  const counters = memoryCounters();
  const plan = vi.fn(planImpl ?? (async () => livePlan()));
  const log = vi.fn();
  const deps = {
    env: ENV,
    now: () => NOW,
    state,
    counters,
    store: cardStore("c-1", {}),
    plan: plan as never,
    log,
  };
  return { state, counters, plan, log, deps };
}

describe("bayrak", () => {
  it("varsayılan kapalı; liste yoksa kimseye açılmaz", async () => {
    expect(isExternalAutoEnabled(7, {})).toBe(false);
    expect(isExternalAutoEnabled(7, { CHAT_EXTERNAL_AUTO: "on" })).toBe(false);
    expect(isExternalAutoEnabled(7, ENV)).toBe(true);
    expect(isExternalAutoEnabled(8, ENV)).toBe(false);
    const h = harness();
    const out = await runAutoShopping(DB, base(), { ...h.deps, env: {} });
    expect(out).toEqual({ state: "off" });
    expect(h.plan).not.toHaveBeenCalled();
  });
});

describe("otomatik Shopping: kimlik kaçırma", () => {
  it("katalogda yalnız benzerler var → Shopping tam 1 kez aranır; aynı mesaj yenilenince YENİ çağrı yok", async () => {
    const h = harness();
    const first = await runAutoShopping(DB, base(), h.deps);
    expect(first.state).toBe("shown");
    expect(h.plan).toHaveBeenCalledTimes(1);
    const refresh = await runAutoShopping(DB, base(), h.deps);
    expect(refresh).toMatchObject({ state: "shown", fresh: false });
    expect(h.plan).toHaveBeenCalledTimes(1);
    expect(await readAutoShopping("c-1", 2, h.deps)).not.toBeNull();
  });

  it("birebir ürün katalogda var → dış çağrı yok", async () => {
    const h = harness();
    const out = await runAutoShopping(DB, base({ result: EXACT_FOUND }), h.deps);
    expect(out).toMatchObject({ state: "none" });
    expect(h.plan).not.toHaveBeenCalled();
    expect([...h.counters.data.values()].every((v) => v === 0)).toBe(true);
  });

  it("açık internet talebi bu yolun işi değildir (mevcut canlı arama turu çalışır)", async () => {
    const h = harness();
    const out = await runAutoShopping(
      DB,
      base({ userText: "internette logitech k380 ara", need: "web_product_search" }),
      h.deps,
    );
    expect(out).toMatchObject({ state: "none" });
    expect(h.plan).not.toHaveBeenCalled();
  });

  it("genel ürün isteği (model işareti yok) katalog yeterliyken dış çağrı yapmaz", async () => {
    const h = harness();
    const out = await runAutoShopping(
      DB,
      base({ intent: intent(), userText: "klavye", result: SIMILAR_ONLY }),
      h.deps,
    );
    expect(out.state).toBe("none");
    expect(h.plan).not.toHaveBeenCalled();
  });

  it("araştırma niyeti (inceleme/bilgi) Shopping çağırmaz", async () => {
    const h = harness();
    const out = await runAutoShopping(DB, base({ need: "web_research" }), h.deps);
    expect(out.state).toBe("none");
    expect(h.plan).not.toHaveBeenCalled();
  });

  it("aynı sohbette aynı istek yeni mesajda tekrar aranmaz", async () => {
    const h = harness();
    await runAutoShopping(DB, base({ messageSeq: 2 }), h.deps);
    const again = await runAutoShopping(DB, base({ messageSeq: 4 }), h.deps);
    expect(again).toMatchObject({ state: "none", blockedBy: ["already_requested"] });
    expect(h.plan).toHaveBeenCalledTimes(1);
  });

  it("eşzamanlı iki istek (çift sekme/yeniden deneme) tek çağrı üretir", async () => {
    const h = harness();
    const [a, b] = await Promise.all([
      runAutoShopping(DB, base(), h.deps),
      runAutoShopping(DB, base(), h.deps),
    ]);
    expect(h.plan).toHaveBeenCalledTimes(1);
    expect([a.state, b.state].sort()).toEqual(["none", "shown"]);
  });
});

describe("fotoğraf", () => {
  const photo = (over: Partial<AutoShoppingInput> = {}) =>
    base({
      source: "photo",
      intent: intent({
        query: "klavye",
        exactQuery: "Logitech MX Keys S",
        colors: ["siyah"],
        brand: "Logitech",
      }),
      userText: null,
      result: result([{ title: "Logitech K480 Klavye", brandName: "Logitech" }]),
      imageConfidence: "high",
      ...over,
    });

  it("yüksek güvenli kimlik katalogda yok → kimlik metniyle aranır (tahmin edilen renk/marka sorguya girmez)", async () => {
    const h = harness();
    await runAutoShopping(DB, photo(), h.deps);
    expect(h.plan).toHaveBeenCalledTimes(1);
    const planned = (h.plan.mock.calls[0] as unknown[])[1] as {
      intent: SearchIntent;
      requested: boolean;
    };
    expect(planned.requested).toBe(true);
    expect(planned.intent.query).toBe("Logitech MX Keys S");
    expect(planned.intent.colors).toEqual([]);
    expect(planned.intent.brand).toBeNull();
    expect(planned.intent.exactQuery).toBeUndefined();
  });

  it("düşük/orta güvenli kimlik kesin kimlik sayılmaz → dış çağrı yok", async () => {
    for (const imageConfidence of ["medium", "low"] as const) {
      const h = harness();
      const out = await runAutoShopping(DB, photo({ imageConfidence }), h.deps);
      expect(out.state, imageConfidence).toBe("none");
      expect(h.plan).not.toHaveBeenCalled();
    }
  });

  it("kimlik okunamadı (exactQuery yok) → dış çağrı yok", async () => {
    const h = harness();
    const out = await runAutoShopping(
      DB,
      photo({ intent: intent({ query: "klavye" }), imageConfidence: "low" }),
      h.deps,
    );
    expect(out.state).toBe("none");
    expect(h.plan).not.toHaveBeenCalled();
  });

  it("fotoğraftaki ürün katalogda var → dış çağrı yok", async () => {
    const h = harness();
    const out = await runAutoShopping(
      DB,
      photo({
        result: result([{ title: "Logitech MX Keys S Kablosuz Klavye", brandName: "Logitech" }]),
      }),
      h.deps,
    );
    expect(out.state).toBe("none");
    expect(h.plan).not.toHaveBeenCalled();
  });
});

describe("fotoğrafta birden çok ürün (karar 0357)", () => {
  const TARGETS = ["Logitech MX Keys Mini", "Logitech MX Anywhere 3"];
  const multi = (over: Partial<AutoShoppingInput> = {}) =>
    base({
      source: "photo",
      intent: intent({ query: "klavye", exactQuery: TARGETS[0], brand: "Logitech" }),
      userText: null,
      imageConfidence: "high",
      imageTargets: TARGETS,
      result: result([{ title: "Logitech K480 Bluetooth Klavye", brandName: "Logitech" }]),
      ...over,
    });
  const queriesOf = (h: ReturnType<typeof harness>) =>
    h.plan.mock.calls.map(
      (call) => ((call as unknown[])[1] as { intent: SearchIntent }).intent.query,
    );

  it("katalogda ikisi de yok: HER ÜRÜN ayrı aranır, birleşik sorgu kurulmaz", async () => {
    const h = harness();
    const out = await runAutoShopping(DB, multi(), h.deps);
    expect(queriesOf(h)).toEqual(TARGETS);
    if (out.state !== "shown") throw new Error("shown");
    expect(out.payload.groups.map((g) => g.target)).toEqual(TARGETS);
    for (const query of queriesOf(h)) expect(query).not.toMatch(/\bve\b/i);
  });

  it("biri katalogda var: yalnız eksik olan aranır", async () => {
    const h = harness();
    await runAutoShopping(
      DB,
      multi({
        result: result([
          { title: "Logitech MX Keys Mini Kablosuz Klavye", brandName: "Logitech" },
          { title: "Logitech K480 Klavye", brandName: "Logitech" },
        ]),
      }),
      h.deps,
    );
    expect(queriesOf(h)).toEqual(["Logitech MX Anywhere 3"]);
  });

  it("ikisi de katalogda var: dış çağrı yok", async () => {
    const h = harness();
    const out = await runAutoShopping(
      DB,
      multi({
        result: result([
          { title: "Logitech MX Keys Mini Klavye", brandName: "Logitech" },
          { title: "Logitech MX Anywhere 3 Kablosuz Mouse", brandName: "Logitech" },
        ]),
      }),
      h.deps,
    );
    expect(out.state).toBe("none");
    expect(h.plan).not.toHaveBeenCalled();
  });

  it("kota yalnız birine yetiyorsa ilk ürün aranır, kalanı aranmaz; sayaç aşılmaz", async () => {
    const h = harness();
    const out = await runAutoShopping(DB, multi(), {
      ...h.deps,
      env: { ...ENV, CHAT_EXTERNAL_AUTO_USER_DAY: "1" },
    });
    expect(queriesOf(h)).toEqual([TARGETS[0]]);
    if (out.state !== "shown") throw new Error("shown");
    expect(out.payload.groups).toHaveLength(1);
    const userKey = [...h.counters.data.keys()].find((k) => k.includes(":u:7:"));
    expect(h.counters.data.get(userKey as string)).toBe(1);
  });

  it("yenileme ikinci kez aramaz (iki ürün de tek mesajın sonucudur)", async () => {
    const h = harness();
    await runAutoShopping(DB, multi(), h.deps);
    const again = await runAutoShopping(DB, multi(), h.deps);
    expect(again).toMatchObject({ state: "shown", fresh: false });
    expect(h.plan).toHaveBeenCalledTimes(2);
  });

  it("metinde birden çok model ('k380 ve k480') belirsizdir: birleşik arama yapılmaz", async () => {
    const h = harness();
    const out = await runAutoShopping(
      DB,
      base({
        intent: intent({ query: "logitech k380 ve k480 klavye", brand: "Logitech" }),
        userText: "logitech k380 ve k480 klavye",
      }),
      h.deps,
    );
    expect(out).toMatchObject({ state: "none" });
    expect((out as { reasons: string[] }).reasons).toContain("multiple_targets");
    expect(h.plan).not.toHaveBeenCalled();
  });

  it("tek ürün adındaki 've' birden çok ürün sayılmaz", async () => {
    const h = harness();
    await runAutoShopping(
      DB,
      base({
        intent: intent({ query: "bosch gsb 13 re darbeli matkap", brand: "Bosch" }),
        userText: "bosch gsb 13 re darbeli ve vidalama matkap",
        result: result([{ title: "Bosch GSB 18V Matkap", brandName: "Bosch" }]),
      }),
      h.deps,
    );
    expect(h.plan).toHaveBeenCalledTimes(1);
  });
});

describe("link", () => {
  it("aynı ürün katalogda yok → kaynak başlığıyla aranır; aynı ürün varsa aranmaz", async () => {
    const miss = harness();
    await runAutoShopping(
      DB,
      {
        userId: 7,
        conversationId: "c-1",
        messageSeq: 2,
        source: "link",
        intent: null,
        link: { same: 0, variants: 0, similar: 6 },
        linkSource: { title: "Sony WH-1000XM5 Kablosuz Kulaklık", brand: "Sony" },
        need: null,
      },
      miss.deps,
    );
    expect(miss.plan).toHaveBeenCalledTimes(1);
    const planned = (miss.plan.mock.calls[0] as unknown[])[1] as { intent: SearchIntent };
    expect(planned.intent.query).toBe("Sony WH-1000XM5 Kablosuz Kulaklık");

    const hit = harness();
    const out = await runAutoShopping(
      DB,
      {
        userId: 7,
        conversationId: "c-1",
        messageSeq: 2,
        source: "link",
        intent: null,
        link: { same: 1, variants: 0, similar: 6 },
        linkSource: { title: "Sony WH-1000XM5", brand: "Sony" },
        need: null,
      },
      hit.deps,
    );
    expect(out.state).toBe("none");
    expect(hit.plan).not.toHaveBeenCalled();
  });
});

describe("kredi korumaları", () => {
  it("env sınırları yalnız DÜŞÜRÜR, tavanı aşamaz", () => {
    expect(autoLimits({})).toEqual(AUTO_LIMIT_CEILING);
    expect(autoLimits({ CHAT_EXTERNAL_AUTO_SYSTEM_MONTH: "9999" }).systemMonth).toBe(
      AUTO_LIMIT_CEILING.systemMonth,
    );
    expect(autoLimits({ CHAT_EXTERNAL_AUTO_USER_DAY: "1" }).userDay).toBe(1);
    expect(autoLimits({ CHAT_EXTERNAL_AUTO_USER_DAY: "-3" }).userDay).toBe(
      AUTO_LIMIT_CEILING.userDay,
    );
    expect(autoLimits({ CHAT_EXTERNAL_AUTO_SYSTEM_DAY: "abc" }).systemDay).toBe(
      AUTO_LIMIT_CEILING.systemDay,
    );
  });

  it("otomatik pay açık talebe yer bırakır: sistem aylık otomatik tavan toplam kotanın altında", () => {
    expect(AUTO_LIMIT_CEILING.systemMonth).toBeLessThan(200);
    expect(AUTO_LIMIT_CEILING.systemDay).toBeLessThan(20);
    expect(200 - AUTO_LIMIT_CEILING.systemMonth).toBeGreaterThanOrEqual(100);
  });

  it("kişi günlük otomatik tavanı dolunca Shopping çağrılmaz, katalog etkilenmez, sayaçlar sızmaz", async () => {
    const h = harness();
    const run = (n: number) =>
      runAutoShopping(
        DB,
        base({
          messageSeq: n * 2,
          conversationId: `c-${n}`,
          intent: intent({ query: `logitech k${n}00 klavye`, brand: "Logitech" }),
          userText: `logitech k${n}00 klavye`,
        }),
        h.deps,
      );
    expect((await run(1)).state).toBe("shown");
    expect((await run(2)).state).toBe("shown");
    const third = await run(3);
    expect(third).toMatchObject({ state: "none", blockedBy: ["auto_quota_user_day"] });
    expect(h.plan).toHaveBeenCalledTimes(2);
    const userKey = [...h.counters.data.keys()].find((k) => k.includes(":u:7:"));
    expect(h.counters.data.get(userKey as string)).toBe(2);
  });

  it("sohbet başına otomatik tavan", async () => {
    const h = harness();
    const run = (n: number) =>
      runAutoShopping(
        DB,
        base({
          messageSeq: n * 2,
          intent: intent({ query: `logitech k${n}00 klavye`, brand: "Logitech" }),
          userText: `logitech k${n}00 klavye`,
        }),
        { ...h.deps, env: { ...ENV, CHAT_EXTERNAL_AUTO_CONVERSATION: "1" } },
      );
    await run(1);
    const second = await run(2);
    expect(second).toMatchObject({ blockedBy: ["auto_quota_conversation"] });
    expect(h.plan).toHaveBeenCalledTimes(1);
  });

  it("sağlayıcıya gidilmediyse (limit, plan kapısı, meşgul) otomatik sayaç iade edilir", async () => {
    for (const status of ["limited", "plan_blocked", "busy", "unavailable", "disabled"] as const) {
      const h = harness(async () => livePlan({ status, found: 0 }));
      const out = await runAutoShopping(DB, base(), h.deps);
      expect(out, status).toMatchObject({ state: "failed", status });
      expect(
        [...h.counters.data.values()].every((v) => v === 0),
        status,
      ).toBe(true);
    }
  });

  it("sağlayıcı hatası kredi sayılır ama sohbeti bozmaz; tekrar yenilemede yeniden denenmez", async () => {
    const h = harness(async () => livePlan({ status: "error", found: 0 }));
    const out = await runAutoShopping(DB, base(), h.deps);
    expect(out.state).toBe("shown");
    await runAutoShopping(DB, base(), h.deps);
    expect(h.plan).toHaveBeenCalledTimes(1);
    expect([...h.counters.data.values()].some((v) => v === 1)).toBe(true);
  });

  it("planlayıcı fırlatırsa sayaç iade edilir ve çağıran etkilenmez", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const h = harness(async () => {
      throw new Error("boom");
    });
    const out = await runAutoShopping(DB, base(), h.deps);
    expect(out).toMatchObject({ state: "failed" });
    expect([...h.counters.data.values()].every((v) => v === 0)).toBe(true);
    quiet.mockRestore();
  });

  it("kota sayacı (Redis) okunamazsa Shopping ÇAĞRILMAZ (fail-closed)", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const h = harness();
    const broken: AutoCounters = {
      async incr() {
        throw new Error("redis down");
      },
      async decr() {},
    };
    const out = await runAutoShopping(DB, base(), { ...h.deps, counters: broken });
    expect(out).toMatchObject({ state: "failed" });
    expect(h.plan).not.toHaveBeenCalled();
    quiet.mockRestore();
  });

  it("Shopping bu hesapta kapalıysa otomatik arama yapılmaz (grounding'e düşülmez)", async () => {
    const h = harness();
    const out = await runAutoShopping(DB, base(), {
      ...h.deps,
      env: { ...ENV, LIVE_SHOPPING_ENABLED: "false" },
    });
    expect(out.state).toBe("none");
    expect(h.plan).not.toHaveBeenCalled();
  });
});

describe("tam eşleşme ve benzerlerin ayrılması", () => {
  it("internet kartları kimlikle eşleşenler ve benzerler olarak ayrılır", async () => {
    const exactRef = liveChatRef("c-1", "lp_a" as never);
    const similarRef = liveChatRef("c-1", "lp_b" as never);
    const h = harness(async () => livePlan({ refs: [similarRef, exactRef], shown: 2, found: 5 }));
    const out = await runAutoShopping(DB, base(), {
      ...h.deps,
      store: cardStore("c-1", {
        [exactRef]: "Logitech K380 Çoklu Cihaz Bluetooth Klavye",
        [similarRef]: "Logitech K480 Bluetooth Klavye",
      }),
    });
    if (out.state !== "shown") throw new Error("shown");
    expect(out.payload.groups[0]?.exactRefs).toEqual([exactRef]);
    expect(out.payload.groups[0]?.similarRefs).toEqual([similarRef]);
  });
});

describe("gizlilik", () => {
  it("log satırı sorgu, başlık, marka ya da kimlik içermez", async () => {
    const h = harness();
    await runAutoShopping(
      DB,
      base({
        intent: intent({ query: "zzsentinelq k380 klavye", brand: "ZZSENTINELB" }),
        userText: "zzsentinelq k380 klavye",
        result: result([{ title: "ZZSENTINELT K480 Klavye", brandName: "ZZSENTINELB" }]),
        conversationId: "conv-ZZSENTINELC",
      }),
      h.deps,
    );
    const lines = h.log.mock.calls.map((c) => String(c[1]).toLowerCase()).join("\n");
    expect(lines).not.toBe("");
    for (const secret of ["zzsentinel", "k380", "k480", "conv-"])
      expect(lines).not.toContain(secret);
  });
});
