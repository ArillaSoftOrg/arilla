/**
 * Karşılaştırma yönlendirmesi (karar 0271; saf: DB/ağ/MODEL yok, arama dışarıdan verilir).
 *
 * "A mı B mi" mesajında niyet metni iki seçeneği tek sorguda birleştirir ("MacBook Air M4 M5"); hiçbir
 * ürün ikisini birden taşımaz ve gevşetme ayırt edici belirteçleri atar. Burada seçenekler AYRI aranır,
 * yalnız o seçeneğin kendisi olan ürünler alınır ve sırayla karıştırılır (ilk sonuçlarda her seçenek bulunur).
 * Yalnız `CHAT_COMPARE_SAFE=on` iken.
 */
import type { SearchIntent } from "./contract.ts";
import {
  areProductOptions,
  isComparisonQuery,
  isOptionProduct,
  isSafeCompareEnabled,
  parseOptions,
  sameKindAsFirst,
} from "./safe-compare.ts";
import type { IntentSearchResult } from "./search-adapter.ts";

/** Aynı anda en fazla bu kadar seçenek araması (bağlantı havuzu küçüktür). */
const CONCURRENCY = 2;

const NAME_WORD = /^\p{L}{3,}$/u;

/** Aranacak seçenekler; karşılaştırma değilse ya da bayrak kapalıysa `null`. */
export function comparisonOptions(
  message: string | null | undefined,
  intent: Pick<SearchIntent, "query">,
  env: Readonly<Record<string, string | undefined>> = process.env,
): string[] | null {
  if (!message || !isSafeCompareEnabled(env) || !isComparisonQuery(message)) return null;
  const options = parseOptions(message);
  if (!areProductOptions(options)) return null;
  if (options.some((o) => o.split(" ").some((w) => NAME_WORD.test(w)))) return options;
  // Hiçbir seçenekte ürün adı yok ("m4 mü m5 mi?"): ortak aile niyet metninden gelir.
  const own = new Set(options.flatMap((o) => o.split(" ")));
  const family = intent.query
    .toLocaleLowerCase("tr-TR")
    .split(/\s+/)
    .filter((w) => NAME_WORD.test(w) && !own.has(w));
  return family.length > 0 ? options.map((o) => [...family, o].join(" ")) : null;
}

/**
 * Her seçeneği ayrı arar. Hiçbiri eşleşmezse `null` (çağıran bugünkü aramayı yapar). Kısmi eşleşme yalnız
 * model/kapasite içeren seçeneklerde gösterilir ve eksik olan açıkça bildirilir; sözcük seçeneklerinde
 * ("siyah mı beyaz mı") kısmi eşleşme yanlış anlama sayılır ve `null` döner.
 */
export async function searchComparison(
  intent: SearchIntent,
  options: readonly string[],
  search: (intent: SearchIntent) => Promise<IntentSearchResult>,
  limit: number,
): Promise<IntentSearchResult | null> {
  const results: IntentSearchResult[] = [];
  for (let i = 0; i < options.length; i += CONCURRENCY) {
    results.push(
      ...(await Promise.all(
        // Marka seçenek metninden gelir: niyetteki tek marka diğer seçeneği elemesin.
        options.slice(i, i + CONCURRENCY).map((query) => search({ ...intent, query, brand: null })),
      )),
    );
  }
  const matched = results.map((result, i) =>
    sameKindAsFirst(
      result.outcome.items.filter((item) => isOptionProduct(options[i] as string, item.title)),
      (item) => item.categoryPath,
    ),
  );
  const missing = matched.flatMap((items, i) => (items.length === 0 ? [i] : []));
  if (missing.length === options.length) return null;
  if (missing.length > 0 && !options.every((o) => /\d/.test(o))) return null;

  const seen = new Set<number>();
  const items: IntentSearchResult["outcome"]["items"] = [];
  for (let rank = 0; matched.some((list) => rank < list.length); rank++) {
    for (const list of matched) {
      const item = list[rank];
      if (!item || seen.has(item.productId) || items.length >= limit) continue;
      seen.add(item.productId);
      items.push({ ...item, match: { ...item.match, tier: "exact", relaxed: [], missing: [] } });
    }
  }
  const first = results[0] as IntentSearchResult;
  // Seçeneklerin kendi belirteçleri atılmadı; yalnız filtre gevşetmeleri bildirilir.
  const relaxed = [
    ...new Set(
      results.flatMap((r) =>
        r.relaxed.filter((x) => x === "color" || x === "size" || x === "category"),
      ),
    ),
  ];
  return {
    outcome: {
      mode: "results",
      items,
      total: items.length,
      sort: first.outcome.sort,
      trace: {
        ...first.outcome.trace,
        mode: "results",
        resultCount: items.length,
        fallbackReason: null,
        relaxed,
        truncated: results.some((r) => r.outcome.trace.truncated),
      },
    },
    droppedForPrice: results.reduce((sum, r) => sum + r.droppedForPrice, 0),
    notes: first.notes,
    relaxed,
    ...(missing.length > 0 ? { compareMissing: missing } : {}),
  };
}
