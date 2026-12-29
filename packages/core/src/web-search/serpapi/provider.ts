/**
 * SerpApi Google Shopping sağlayıcısı (docs/decisions/0322, Faz A): istemci + normalizasyon.
 *
 * Henüz hiçbir yerden çağrılmaz (`index.ts`e eklenmedi); bayrak, sayaç, bütçe ve `api_usage`
 * orkestratörün (Faz B) işidir. Liste anında yalnız ürünler gelir; mağaza bağlantısı ayrı
 * `resolve` çağrısıyla (ürün başına +1 kredi) ve yalnızca kullanıcı istediğinde çözülür.
 */
import {
  type ExternalProductProvider,
  LIVE_PROVIDER_SERPAPI,
  type LiveOfferSet,
  type LiveSearchPage,
} from "../live-types.ts";
import { createSerpApiClient, type SerpApiClient, type SerpApiClientOptions } from "./client.ts";
import { parseImmersiveResults, parseShoppingResults, providerSeconds } from "./normalize.ts";

export type SerpApiProvider = ExternalProductProvider & {
  /** Plan ve kalan kota (ücretsiz uç nokta; arama sayılmaz). Faz B'deki plan kontrolü için. */
  account: SerpApiClient["account"];
};

export function createSerpApiProvider(
  options: SerpApiClientOptions | { client: SerpApiClient },
): SerpApiProvider {
  const client = "client" in options ? options.client : createSerpApiClient(options);
  return {
    id: LIVE_PROVIDER_SERPAPI,
    capabilities: {
      priceTrust: "listed",
      images: "provider_thumbnail",
      resolve: "on_demand",
      requiresSuggestionsBar: false,
    },

    async search(query, requestOptions): Promise<LiveSearchPage> {
      const raw = await client.search(query, requestOptions);
      const { products, stats } = parseShoppingResults(raw.json);
      return {
        products,
        stats,
        meta: {
          wallMs: raw.wallMs,
          providerSeconds: providerSeconds(raw.json),
          noResults: products.length === 0 && typeof raw.json.error === "string",
        },
      };
    },

    async organic(query, requestOptions) {
      if (!client.organic) throw Object.assign(new Error("organic"), { code: "invalid_request" });
      const raw = await client.organic(query, requestOptions);
      const list = Array.isArray(raw.json.organic_results) ? raw.json.organic_results : [];
      // Yalnız başlık, adres ve küçük görsel çıkar; açıklama metni bu sınırdan İÇERİ ALINMAZ (karar 0342).
      return list.flatMap((row: unknown) => {
        const r = row as { title?: unknown; link?: unknown; thumbnail?: unknown } | null;
        return typeof r?.title === "string" && typeof r.link === "string"
          ? [
              {
                title: r.title.slice(0, 300),
                link: r.link.slice(0, 600),
                ...(typeof r.thumbnail === "string" && r.thumbnail.length <= 2000
                  ? { thumbnail: r.thumbnail }
                  : {}),
              },
            ]
          : [];
      });
    },

    async resolve(request, requestOptions): Promise<LiveOfferSet> {
      const raw = await client.immersive(request.handle, requestOptions);
      return parseImmersiveResults(raw.json, request.productId, { wallMs: raw.wallMs });
    },

    account: (requestOptions) => client.account(requestOptions),
  };
}
