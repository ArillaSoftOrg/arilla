/**
 * Karşılaştırma yönlendirmesi (karar 0271; saf: DB/ağ/MODEL yok, arama dışarıdan verilir).
 *
 * "A mı B mi" mesajında niyet metni iki seçeneği tek sorguda birleştirir ("MacBook Air M4 M5"); hiçbir
 * ürün ikisini birden taşımaz ve gevşetme ayırt edici belirteçleri atar. Burada seçenekler AYRI aranır,
 * yalnız o seçeneğin kendisi olan ürünler alınır ve sırayla karıştırılır (ilk sonuçlarda her seçenek bulunur).
 * Yalnız `CHAT_COMPARE_SAFE=on` iken.
 */
import { type ComparisonContext, resolveComparison } from "./compare-context.ts";
import { queryWantsAccessoryNoun } from "./compare-fit-guard.ts";
import { hasModel } from "./compare-intent.ts";
import type { SearchIntent } from "./contract.ts";
import {
  isOptionProduct,
  isSafeCompareEnabled,
  sameKindAsFirst,
  titleCondition,
} from "./safe-compare.ts";
import type { IntentSearchResult } from "./search-adapter.ts";

/** Aynı anda en fazla bu kadar seçenek araması (bağlantı havuzu küçüktür). */
const CONCURRENCY = 2;

/** Aranacak seçenekler; karşılaştırma değilse ya da bayrak kapalıysa `null`. */
export function comparisonOptions(
  message: string | null | undefined,
  context: ComparisonContext,
  env: Readonly<Record<string, string | undefined>> = process.env,
): string[] | null {
  if (!message || !isSafeCompareEnabled(env)) return null;
  return resolveComparison(message, context);
}

/** Kategori yolunda aksesuar düğümü ("telefon/aksesuar", "elektronik-aksesuarlar"). */
const inAccessoryCategory = (path: string | null | undefined): boolean =>
  /aksesuar/u.test(path ?? "");

/**
 * Her seçeneği ayrı arar. Model/kapasite adlandıran karşılaştırma başarısız olsa da sonuç döner (boş
 * olabilir) ve eksikler bildirilir: ilgisiz birleşik aramaya DÜŞÜLMEZ. Yalnız sözcük seçeneklerinde
 * ("siyah mı beyaz mı") eksik taraf yanlış anlama sayılır ve `null` döner.
 */
export async function searchComparison(
  intent: SearchIntent,
  options: readonly string[],
  search: (intent: SearchIntent) => Promise<IntentSearchResult>,
  limit: number,
  condition: "new" | "used" | null = null,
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
  let matched = results.map((result, i) =>
    result.outcome.items.filter(
      (item) =>
        isOptionProduct(options[i] as string, item.title) &&
        // Açıkça istenen durum korunur ("sıfır" isteyene yenilenmiş gösterilmez).
        (condition === null || (titleCondition(item.title) === null) === (condition === "new")),
    ),
  );
  // Cihaz karşılaştırmasında aksesuar kategorisi cihazın yerine geçmez; aksesuar isteniyorsa dokunulmaz.
  if (
    !options.some(queryWantsAccessoryNoun) &&
    matched.flat().some((item) => !inAccessoryCategory(item.categoryPath))
  ) {
    matched = matched.map((list) => list.filter((i) => !inAccessoryCategory(i.categoryPath)));
  }
  matched = matched.map((list) => sameKindAsFirst(list, (item) => item.categoryPath));
  const missing = matched.flatMap((items, i) => (items.length === 0 ? [i] : []));
  if (missing.length > 0 && !options.every(hasModel)) return null;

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
      mode: items.length > 0 ? "results" : "empty",
      items,
      total: items.length,
      sort: first.outcome.sort,
      trace: {
        ...first.outcome.trace,
        mode: items.length > 0 ? "results" : "empty",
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
