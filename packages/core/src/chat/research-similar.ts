/**
 * Araştırma bir ürün modelini anlattı ama o model katalogda yok: yakın ürünler (karar 0414). Sorgu ürün ADI ya da
 * karakter/film adı değildir; araştırmanın doğrulanmış özellikleri (kaynak alıntılı `spec` bilgileri) ve turun ürün
 * türüdür. Özellikler aramayı DARALTMAZ (zorunlu kelime olursa sonuç kalmaz); yalnız gelen adayların sırasını belirler.
 * Tür/kategori ya da karaktere özel kural yoktur. Saf kısım (`similarIntent`, `featureTerms`, `rankByFeatures`) DB'siz
 * testlidir; `findResearchSimilar` mevcut katalog aramasını (`searchByIntent`) ve tür denetimini kullanır.
 */
import type { Database } from "@arilla/db";
import type { SearchResultItem } from "../search/result-types.ts";
import { foldForMatch } from "../search/text-match.ts";
import type { SearchIntent } from "./contract.ts";
import { emptyIntent } from "./intent.ts";
import type { ResearchRunView } from "./research.ts";
import { searchByIntent } from "./search-adapter.ts";

export const SIMILAR_MAX_TERMS = 6;
export const SIMILAR_SHOWN = 6;
/** Yeniden sıralama için çekilen aday sayısı. */
export const SIMILAR_POOL = 30;

type RunLike = Pick<ResearchRunView, "status" | "entities" | "constraints" | "claims" | "texts"> & {
  report: { showProducts?: boolean } | null;
};

const words = (text: string): string[] =>
  foldForMatch(text)
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

/** Ürün adını oluşturan sözcükler (marka, model): özellik sayılmaz. */
function nameWords(entities: readonly string[]): Set<string> {
  return new Set(entities.flatMap(words));
}

/**
 * Araştırmanın doğrulanmış özellik sözcükleri. Yalnız kaynak alıntılı `spec` bilgilerinin DEĞERLERİ; rakam içeren
 * (ölçü, model kodu), çok kısa ve ürün adında geçen sözcükler atılır. Sıra: en sık geçen önce.
 */
export function featureTerms(run: Pick<RunLike, "entities" | "claims">): string[] {
  const own = nameWords(run.entities);
  const entities = new Set(run.entities.map((e) => foldForMatch(e)));
  const counts = new Map<string, number>();
  for (const claim of run.claims) {
    if (claim.kind !== "spec" || !entities.has(foldForMatch(claim.entity))) continue;
    for (const word of words(claim.value)) {
      if (word.length < 4 || /\d/.test(word) || own.has(word)) continue;
      counts.set(word, (counts.get(word) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([word]) => word)
    .slice(0, SIMILAR_MAX_TERMS);
}

/** Aranacak tür yalnız turun kategorisidir; yoksa tahmin edilmez (yakın ürün gösterilmez). */
export function similarIntent(run: RunLike): SearchIntent | null {
  if (run.status !== "done" || run.texts.length === 0) return null;
  if (run.report?.showProducts === false || run.entities.length === 0) return null;
  const type = run.constraints?.category?.trim();
  if (!type) return null;
  return { ...emptyIntent(type), priceMax: run.constraints?.budgetMax ?? null };
}

/**
 * Başlığında en çok özellik sözcüğü geçen önce; eşitlikte arama sırası korunur (kararlı). Sözcük kökü eşleşir
 * ("kirmizi" ~ "kirmizisi"). Hiçbir başlık özelliği taşımıyorsa sıra değişmez.
 */
export function rankByFeatures<T extends { title: string }>(
  items: readonly T[],
  terms: readonly string[],
): T[] {
  if (terms.length === 0) return [...items];
  const score = (title: string) => {
    const titleWords = words(title);
    return terms.filter((term) => {
      const stem = term.slice(0, Math.max(4, term.length - 2));
      return titleWords.some((w) => w.startsWith(stem));
    }).length;
  };
  return items
    .map((item, index) => ({ item, index, hit: score(item.title) }))
    .sort((a, b) => b.hit - a.hit || a.index - b.index)
    .map((x) => x.item);
}

export async function findResearchSimilar(
  db: Database,
  run: RunLike,
  limit = SIMILAR_SHOWN,
): Promise<SearchResultItem[]> {
  const intent = similarIntent(run);
  if (intent === null) return [];
  const result = await searchByIntent(db, intent, { pageSize: SIMILAR_POOL });
  if (result.outcome.mode !== "results") return [];
  return rankByFeatures(result.outcome.items, featureTerms(run)).slice(0, limit);
}
