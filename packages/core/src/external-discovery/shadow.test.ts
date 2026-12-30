import { describe, expect, it, vi } from "vitest";
import type { SearchIntent } from "../chat/contract.ts";
import type { Need } from "../chat/need/need.ts";
import type { IntentSearchResult } from "../chat/search-adapter.ts";
import {
  buildExternalShadowRecord,
  EXTERNAL_SHADOW_LOG_TAG,
  type ExternalShadowInput,
  isExternalShadowEnabled,
  runExternalShadow,
} from "./shadow.ts";

const ENV = {
  CHAT_EXTERNAL_SHADOW: "on",
  CHAT_EXTERNAL_SHADOW_USERS: "7",
  CHAT_LIVE_SEARCH: "on",
  CHAT_LIVE_USERS: "7",
  LIVE_SHOPPING_ENABLED: "true",
  SERPAPI_API_KEY: "serp_test_key_0123456789",
  WEB_SEARCH_ENABLED: "true",
  GEMINI_API_KEY: "gemini-test-key",
  WEB_SEARCH_USERS: "7",
} as const;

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

const sig = (
  need: Need | null = null,
  imageConfidence: "high" | "medium" | "low" | null = null,
  imageTargets: string[] = [],
) => ({
  need,
  imageConfidence,
  imageTargets,
});

const base = (over: Partial<ExternalShadowInput> = {}): ExternalShadowInput => ({
  userId: 7,
  conversationId: "c-1",
  messageSeq: 2,
  source: "text",
  intent: intent(),
  userText: "klavye",
  result: result([]),
  legacy: { grounding: true, shopping: false },
  ...over,
});

const FIVE_KEYBOARDS = [
  { title: "Mekanik Klavye RGB Kablolu" },
  { title: "Kablosuz Klavye Mouse Seti" },
  { title: "Bluetooth Klavye Şarjlı" },
  { title: "Oyuncu Klavyesi Mekanik" },
  { title: "Ofis Klavyesi Kablolu" },
];

describe("bayrak ve hesap listesi", () => {
  it("varsayılan kapalı; liste yoksa kimseye açılmaz", () => {
    expect(isExternalShadowEnabled(7, {})).toBe(false);
    expect(isExternalShadowEnabled(7, { CHAT_EXTERNAL_SHADOW: "on" })).toBe(false);
    expect(isExternalShadowEnabled(7, ENV)).toBe(true);
    expect(isExternalShadowEnabled(8, ENV)).toBe(false);
    expect(isExternalShadowEnabled(null, ENV)).toBe(false);
    expect(isExternalShadowEnabled(null, { ...ENV, CHAT_EXTERNAL_SHADOW_USERS: "*" })).toBe(true);
  });

  it("kapalıyken hiçbir şey yapmaz: log yok, tek-seferlik anahtar bile üretilmez", async () => {
    const log = vi.fn();
    const once = vi.fn(async () => true);
    const out = await runExternalShadow(base(), { env: {}, log, once });
    expect(out).toBeNull();
    expect(log).not.toHaveBeenCalled();
    expect(once).not.toHaveBeenCalled();
  });
});

describe("gölge kaydı", () => {
  it("genel katalog sorgusu: dış arama gerekmez, bugünkü grounding gereksiz sayılır", () => {
    const record = buildExternalShadowRecord(
      base({ result: result(FIVE_KEYBOARDS) }),
      sig("product_search"),
      ENV,
    );
    expect(record.identity).toMatchObject({ wanted: false, kind: null });
    expect(record.decision).toMatchObject({
      trigger: "none",
      provider: "none",
      purpose: "product",
    });
    expect(record.delta).toMatchObject({
      groundingNotNeeded: true,
      groundingReplacedByShopping: false,
      shoppingAdded: false,
    });
  });

  it("model kodu istendi, katalogda yalnız benzerler: Shopping adayı, grounding yerine", () => {
    const record = buildExternalShadowRecord(
      base({
        intent: intent({ query: "logitech k380 klavye", brand: "Logitech" }),
        userText: "logitech k380 klavye",
        result: result([
          { title: "Logitech K480 Bluetooth Klavye", brandName: "Logitech" },
          { title: "Logitech MK270 Klavye Mouse Seti", brandName: "Logitech" },
        ]),
      }),
      sig("product_search"),
      ENV,
    );
    expect(record.identity).toMatchObject({
      wanted: true,
      origin: "text",
      kind: "similar_only",
      found: false,
    });
    expect(record.decision).toMatchObject({
      trigger: "identity_miss",
      candidateProvider: "shopping",
      provider: "shopping",
      similarOnly: true,
    });
    expect(record.delta).toMatchObject({ groundingReplacedByShopping: true, shoppingAdded: true });
  });

  it("fotoğraf: yüksek güvenli kimlik katalogda var → dış arama yok", () => {
    const record = buildExternalShadowRecord(
      base({
        source: "photo",
        intent: intent({ query: "klavye", exactQuery: "Logitech MX Keys S" }),
        userText: null,
        result: result([{ title: "Logitech MX Keys S Kablosuz Klavye", brandName: "Logitech" }]),
      }),
      sig("product_search"),
      ENV,
    );
    expect(record.identity).toMatchObject({ origin: "photo", kind: "exact", found: true });
    expect(record.decision.trigger).toBe("none");
  });

  it("fotoğraf: kimlik yok (düşük güven) → genel kural, kimlik kaçırma iddia edilmez", () => {
    const record = buildExternalShadowRecord(
      base({ source: "photo", intent: intent(), userText: null, result: result(FIVE_KEYBOARDS) }),
      sig("product_search"),
      ENV,
    );
    expect(record.identity.wanted).toBe(false);
    expect(record.decision.trigger).toBe("none");
  });

  it("link: kimlik kanıtı çözümleme listelerinden gelir", () => {
    const miss = buildExternalShadowRecord(
      base({
        source: "link",
        intent: null,
        result: null,
        link: { same: 0, variants: 0, similar: 6 },
      }),
      sig(),
      ENV,
    );
    expect(miss.identity).toMatchObject({ origin: "link_lists", kind: "similar_only" });
    expect(miss.decision).toMatchObject({ trigger: "identity_miss", provider: "shopping" });
    const hit = buildExternalShadowRecord(
      base({
        source: "link",
        intent: null,
        result: null,
        link: { same: 1, variants: 0, similar: 6 },
      }),
      sig(),
      ENV,
    );
    expect(hit.decision.trigger).toBe("none");
  });

  it("açık internet talebi korunur ve bugünkü grounding ile çift çağrı sayılır", () => {
    const record = buildExternalShadowRecord(
      base({
        userText: "internette logitech k380 ara",
        result: result(FIVE_KEYBOARDS),
        legacy: { grounding: true, shopping: true },
      }),
      sig("web_product_search"),
      ENV,
    );
    expect(record.explicit).toBe(true);
    expect(record.decision).toMatchObject({ trigger: "user_request", provider: "shopping" });
    expect(record.delta.doubleCallToday).toBe(true);
  });

  it("araştırma niyeti grounding'de kalır", () => {
    const record = buildExternalShadowRecord(
      base({ userText: "k380 yorumları nasıl", result: result(FIVE_KEYBOARDS) }),
      sig("web_research"),
      ENV,
    );
    expect(record.decision).toMatchObject({ purpose: "research", provider: "grounding" });
    expect(record.delta.groundingReplacedByShopping).toBe(false);
  });

  it("kapalı Shopping hesabında sağlayıcı kullanılabilirliği doğru yansır", () => {
    const record = buildExternalShadowRecord(base({ result: result(FIVE_KEYBOARDS) }), sig(), {
      ...ENV,
      LIVE_SHOPPING_ENABLED: "false",
    });
    expect(record.availability).toEqual({ shopping: false, grounding: true });
    expect(record.guardsEvaluated).toBe(false);
  });
});

describe("gizlilik ve güvenlik", () => {
  it("kayıt sorgu metni, başlık, marka, model ya da kimlik içermez", async () => {
    const lines: string[] = [];
    const record = await runExternalShadow(
      base({
        userId: 7,
        conversationId: "conv-ZZSENTINELC",
        intent: intent({
          query: "zzsentinelq k380 klavye",
          brand: "ZZSENTINELB",
          exactQuery: "ZZSENTINELB K380",
        }),
        userText: "zzsentinelq k380 klavye",
        result: result([
          { title: "ZZSENTINELT K380 Bluetooth Klavye", brandName: "ZZSENTINELB" },
          { title: "ZZSENTINELT K480 Klavye", brandName: "ZZSENTINELB" },
        ]),
        link: { same: 0, variants: 0, similar: 1 },
      }),
      { env: ENV, log: (_tag, line) => lines.push(line), once: async () => true },
    );
    expect(record).not.toBeNull();
    expect(lines).toHaveLength(1);
    const text = lines[0]?.toLowerCase() ?? "";
    for (const secret of ["zzsentinel", "k380", "k480", "logitech", "conv-", '"7"']) {
      expect(text).not.toContain(secret);
    }
    expect(text).not.toContain("userid");
  });

  it("aynı sohbet mesajı için tek kayıt (tek-seferlik anahtar)", async () => {
    const seen = new Set<string>();
    const once = async (key: string) => {
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    };
    const log = vi.fn();
    const deps = { env: ENV, log, once };
    expect(await runExternalShadow(base({ result: result(FIVE_KEYBOARDS) }), deps)).not.toBeNull();
    expect(await runExternalShadow(base({ result: result(FIVE_KEYBOARDS) }), deps)).toBeNull();
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0]?.[0]).toBe(EXTERNAL_SHADOW_LOG_TAG);
  });

  it("hata çağıranı ASLA etkilemez (Redis hatası, bozuk girdi)", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const failing = await runExternalShadow(base(), {
      env: ENV,
      log: vi.fn(),
      once: async () => {
        throw new Error("redis down");
      },
    });
    expect(failing).toBeNull();
    const broken = await runExternalShadow(base({ result: { outcome: null } as never }), {
      env: ENV,
      log: vi.fn(),
      once: async () => true,
    });
    expect(broken).toBeNull();
    quiet.mockRestore();
  });

  it("modelden okunan `need` yalnız girdide yoksa istenir", async () => {
    const readSignals = vi.fn(async () => sig("web_research", "medium"));
    const withNeed = await runExternalShadow(
      base({ need: "product_search", imageConfidence: null, result: result(FIVE_KEYBOARDS) }),
      {
        env: ENV,
        log: vi.fn(),
        once: async () => true,
        readSignals,
      },
    );
    expect(withNeed?.need).toBe("product_search");
    expect(readSignals).not.toHaveBeenCalled();
    const without = await runExternalShadow(
      base({ conversationId: "c-2", result: result(FIVE_KEYBOARDS) }),
      {
        env: ENV,
        log: vi.fn(),
        once: async () => true,
        readSignals,
      },
    );
    expect(without?.need).toBe("web_research");
    expect(without?.imageConfidence).toBe("medium");
  });
});
