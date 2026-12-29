import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { matchLiveOffer } from "../live-match.ts";
import { createSerpApiProvider } from "./provider.ts";

const KEY = "SENTETIKANAHTAR0123456789abcdef";
const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`./__fixtures__/${name}`, import.meta.url), "utf8"));

function serve() {
  const urls: URL[] = [];
  const impl = (async (input: URL | string) => {
    const url = new URL(String(input));
    urls.push(url);
    const engine = url.searchParams.get("engine");
    const body =
      url.pathname === "/account.json"
        ? fixture("account-free.json")
        : engine === "google_immersive_product"
          ? fixture("immersive-multi-store.json")
          : url.searchParams.get("q") === "sonucyok"
            ? fixture("error-no-results.json")
            : fixture("shopping-tr.json");
    return new Response(JSON.stringify(body), { status: 200 });
  }) as unknown as typeof fetch;
  return { impl, urls };
}

describe("createSerpApiProvider (çevrimdışı uçtan uca)", () => {
  it("arama -> tıklama anında çözümleme -> eşleşme: liste 1, çözümleme 1 çağrı", async () => {
    const { impl, urls } = serve();
    const provider = createSerpApiProvider({ apiKey: KEY, fetch: impl });
    expect(provider.id).toBe("serpapi_google_shopping");
    expect(provider.capabilities).toEqual({
      priceTrust: "listed",
      images: "provider_thumbnail",
      resolve: "on_demand",
      requiresSuggestionsBar: false,
    });

    const page = await provider.search("kablosuz kulaklık");
    expect(page.products).toHaveLength(10);
    expect(page.stats).toMatchObject({ received: 14, products: 10, offers: 11 });
    expect(page.meta.providerSeconds).toBe(1.42);
    expect(page.meta.noResults).toBe(false);
    expect(urls).toHaveLength(1); // liste anında hiç çözümleme çağrısı yok

    const product = page.products[0];
    const listed = product?.offers[0];
    expect(listed?.handle).not.toBeNull();
    const offers = await provider.resolve({
      productId: product?.id as never,
      handle: listed?.handle as never,
    });
    expect(urls).toHaveLength(2);
    expect(urls[1]?.searchParams.get("engine")).toBe("google_immersive_product");
    expect(urls[1]?.searchParams.get("page_token")).toBe("SYNTHTOKEN_0001");

    const match = matchLiveOffer(listed as never, offers);
    expect(match.status).toBe("exact");
    expect(match.resolved?.url).toMatch(/^https:\/\/www\.ornekmagaza\.example\/urun\//);
  });

  it("sonuç yok: hata değil, boş sayfa ve noResults bayrağı", async () => {
    const provider = createSerpApiProvider({ apiKey: KEY, fetch: serve().impl });
    const page = await provider.search("sonucyok");
    expect(page.products).toEqual([]);
    expect(page.meta.noResults).toBe(true);
  });

  it("hesap ucu planı döner", async () => {
    const provider = createSerpApiProvider({ apiKey: KEY, fetch: serve().impl });
    expect((await provider.account()).planName).toBe("Free Plan");
  });

  it("enjekte istemci kabul eder (orkestratör testleri için)", async () => {
    const provider = createSerpApiProvider({
      client: {
        search: async () => ({ json: { shopping_results: [] }, wallMs: 1, status: 200 }),
        immersive: async () => ({ json: {}, wallMs: 1, status: 200 }),
        account: async () => ({
          planName: null,
          perMonth: null,
          left: null,
          usedThisMonth: null,
          usedThisHour: null,
          hourlyLimit: null,
        }),
      },
    });
    expect((await provider.search("kulaklık")).products).toEqual([]);
  });
});
