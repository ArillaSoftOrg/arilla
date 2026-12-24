/**
 * Sağlayıcı sözleşmesi (docs/decisions/0322): orkestrasyon (bayrak, plan kapısı, bütçe, kilit, `api_usage`), eşleştirici
 * ve varyant filtresi SerpApi'ye özgü kod OLMADAN, `ExternalProductProvider` arayüzünü uygulayan ikinci bir
 * sağlayıcıyla çalışmalıdır. Bu test SearchApi.io'yu ETKİNLEŞTİRMEZ: ağ, anahtar ve SearchApi istemcisi yoktur;
 * yalnız aynı arayüzü uygulayan sentetik bir sağlayıcı kullanılır.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WebSearchFlight } from "./guard.ts";
import { reserveLiveCredits, settleLiveCredits } from "./live-budget.ts";
import type { PlanGate } from "./live-plan.ts";
import { resolveLive, searchLive } from "./live-service.ts";
import { fakeLiveRedis } from "./live-test-helpers.ts";
import {
  type ExternalProductProvider,
  type LiveOfferSet,
  LiveResolveHandle,
  type LiveSearchPage,
  liveOfferId,
  liveProductId,
} from "./live-types.ts";

const PROVIDER_ID = "searchapi_google_shopping" as const;
const pid = liveProductId(PROVIDER_ID, "pk-1");
const price = { kurus: 299_900, status: "listed" as const, text: "₺2.999,00" };

class StubError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

function stub(over: Partial<ExternalProductProvider> = {}) {
  const calls: string[] = [];
  const provider: ExternalProductProvider = {
    id: PROVIDER_ID,
    capabilities: {
      priceTrust: "listed",
      images: "provider_thumbnail",
      resolve: "on_demand",
      requiresSuggestionsBar: false,
    },
    async search() {
      calls.push("search");
      const page: LiveSearchPage = {
        products: [
          {
            id: pid,
            provider: PROVIDER_ID,
            providerProductId: "pk-1",
            title: "Zeed Buds Pro Kulaklık Siyah",
            multipleSources: false,
            image: null,
            rating: null,
            reviews: null,
            offers: [
              {
                id: liveOfferId(pid, "n11", "listed"),
                title: "Zeed Buds Pro Kulaklık Siyah",
                seller: "n11",
                price,
                referencePriceKurus: null,
                position: 1,
                promoTag: null,
                secondHandCondition: null,
                extensions: [],
                nearbyStore: false,
                image: null,
                googlePage: null,
                handle: new LiveResolveHandle({ page_id: "abc" }),
              },
            ],
          },
        ],
        stats: {
          received: 1,
          products: 1,
          offers: 1,
          dropped: {},
          withPrice: 1,
          withImage: 0,
          withHandle: 1,
        },
        meta: { wallMs: 1, providerSeconds: null, noResults: false },
      };
      return page;
    },
    async resolve() {
      calls.push("resolve");
      const set: LiveOfferSet = {
        productId: pid,
        title: null,
        brand: null,
        priceRangeText: null,
        offers: [],
        hasMoreStores: true,
        variants: [],
        meta: { wallMs: 1, providerSeconds: null },
      };
      return set;
    },
    ...over,
  };
  return { provider, calls };
}

describe("canlı servis: sağlayıcıdan bağımsız sözleşme (ikinci sağlayıcı, sentetik)", () => {
  let redis: ReturnType<typeof fakeLiveRedis>;
  let inserted: Record<string, unknown>[][];
  let settled: number[];
  const db = {
    insert: () => ({
      values: async (rows: Record<string, unknown>[]) => {
        inserted.push(rows);
      },
    }),
  } as never;
  const okGate: PlanGate = { check: async () => ({ ok: true }) };
  const env = { LIVE_SHOPPING_ENABLED: "true", SERPAPI_API_KEY: "SENTETIKANAHTAR0123456789abcdef" };

  function deps(provider: ExternalProductProvider) {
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
      provider,
      planGate: okGate,
      flight,
      budget: {
        reserve: (input: Parameters<typeof reserveLiveCredits>[0]) =>
          reserveLiveCredits(input, redis.client),
        settle: (r: Parameters<typeof settleLiveCredits>[0], attempts: number) => {
          settled.push(attempts);
          return settleLiveCredits(r, attempts, redis.client);
        },
      },
    };
  }

  beforeEach(() => {
    redis = fakeLiveRedis();
    inserted = [];
    settled = [];
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  const actor = { userId: 7, ip: null };
  const text = { kind: "text", text: "kablosuz kulaklık" } as const;

  it("arama: ikinci sağlayıcı çağrılır, kredi ayrılıp kesinleşir, api_usage sağlayıcı kimliğiyle yazılır", async () => {
    const { provider, calls } = stub();
    const out = await searchLive(db, text, actor, deps(provider));
    expect(out.status).toBe("ok");
    expect(out.page?.products[0]?.provider).toBe(PROVIDER_ID);
    expect(calls).toEqual(["search"]);
    expect(settled).toEqual([1]);
    expect(inserted[0]?.[0]).toMatchObject({
      operation: "live_shopping_search",
      modelVersion: PROVIDER_ID,
      units: 1,
    });
  });

  it("çözümleme: tutamaç sağlayıcıya gider, ayrı işlem olarak kaydedilir", async () => {
    const { provider, calls } = stub();
    const out = await resolveLive(
      db,
      { productId: pid, handle: new LiveResolveHandle({ page_id: "abc" }) },
      actor,
      deps(provider),
    );
    expect(out.status).toBe("ok");
    expect(calls).toEqual(["resolve"]);
    expect(inserted[0]?.[0]).toMatchObject({ operation: "live_shopping_resolve" });
  });

  it("hata kodu sözleşmesi: rate_limited -> limited; invalid_request -> kredi iade, api_usage yok", async () => {
    const limited = await searchLive(
      db,
      text,
      actor,
      deps(
        stub({
          search: async () => {
            throw new StubError("rate_limited");
          },
        }).provider,
      ),
    );
    expect(limited.status).toBe("limited");
    expect(inserted).toHaveLength(1); // ağa çıkıldı: kredi sayıldı ve kaydedildi

    inserted = [];
    settled = [];
    const neverSent = await searchLive(
      db,
      { kind: "text", text: "ayakkabı" },
      actor,
      deps(
        stub({
          search: async () => {
            throw new StubError("invalid_request");
          },
        }).provider,
      ),
    );
    expect(neverSent.status).toBe("error");
    expect(settled).toEqual([0]);
    expect(inserted).toEqual([]);
  });
});
