/**
 * Web arama adaptörleri (karar 0273). Sağlayıcıdan bağımsız sözleşme; `fetch` enjekte edilir.
 * Hata mesajı yalnız sağlayıcı adı ve HTTP durumu taşır: anahtar, sorgu ya da gövde girmez.
 */
import type { SearchHit } from "./types.ts";

export interface SearchProvider {
  readonly name: string;
  /** Bir istek başına USD milyonda biri (liste fiyatı; bütçe tahmini için). */
  readonly usdMicrosPerRequest: number;
  /** Bu kadar sorgu kaç ücretli istek eder. */
  requestCount(queries: number): number;
  search(queries: readonly string[], signal?: AbortSignal): Promise<SearchHit[]>;
}

const text = (value: unknown, max: number): string =>
  typeof value === "string" ? value.slice(0, max) : "";

function hit(url: unknown, title: unknown, snippet: unknown, date: unknown): SearchHit[] {
  if (typeof url !== "string" || !url.startsWith("https://")) return [];
  return [
    {
      url,
      title: text(title, 300),
      snippet: text(snippet, 4000),
      date: typeof date === "string" && /^\d{4}-\d{2}-\d{2}/.test(date) ? date.slice(0, 10) : null,
    },
  ];
}

const dedupe = (hits: SearchHit[]): SearchHit[] => [
  ...new Map(hits.map((h) => [h.url, h])).values(),
];

async function post(
  fetchImpl: typeof fetch,
  name: string,
  url: string,
  apiKey: string,
  body: unknown,
  signal?: AbortSignal,
): Promise<Record<string, unknown>> {
  const response = await fetchImpl(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify(body),
    signal: signal ?? AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`search ${name}: HTTP ${response.status}`);
  return (await response.json()) as Record<string, unknown>;
}

export function perplexityProvider(
  apiKey: string,
  fetchImpl: typeof fetch = fetch,
): SearchProvider {
  return {
    name: "perplexity",
    usdMicrosPerRequest: 5_000,
    // En fazla 5 sorgu tek istektir.
    requestCount: () => 1,
    async search(queries, signal) {
      const payload = await post(
        fetchImpl,
        "perplexity",
        "https://api.perplexity.ai/search",
        apiKey,
        { query: queries.slice(0, 5), max_results: 20, country: "TR", max_tokens_per_page: 512 },
        signal,
      );
      const results = Array.isArray(payload.results) ? payload.results : [];
      return dedupe(
        results.flatMap((r: Record<string, unknown>) => hit(r.url, r.title, r.snippet, r.date)),
      );
    },
  };
}

export function linkupProvider(apiKey: string, fetchImpl: typeof fetch = fetch): SearchProvider {
  return {
    name: "linkup",
    // Standart derinlik, ham sonuç: çağrı başına 0,005 USD (docs.linkup.so, 2026-12-11).
    usdMicrosPerRequest: 5_000,
    requestCount: (queries) => Math.min(queries, 5),
    async search(queries, signal) {
      const payloads = await Promise.all(
        queries
          .slice(0, 5)
          .map((q) =>
            post(
              fetchImpl,
              "linkup",
              "https://api.linkup.so/v1/search",
              apiKey,
              { q, depth: "standard", outputType: "searchResults", maxResults: 10 },
              signal,
            ),
          ),
      );
      return dedupe(
        payloads.flatMap((p) =>
          (Array.isArray(p.results) ? p.results : []).flatMap((r: Record<string, unknown>) =>
            hit(r.url, r.name, r.content, r.publishedAt),
          ),
        ),
      );
    },
  };
}

/** Yerel deneme: arama servisi yerine elle verilen adresler. */
export function fixedUrlProvider(urls: readonly string[]): SearchProvider {
  return {
    name: "fixed",
    usdMicrosPerRequest: 0,
    requestCount: () => 0,
    async search() {
      return urls.flatMap((url) => hit(url, url, "", null));
    },
  };
}
