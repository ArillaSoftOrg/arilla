/**
 * "Benzer" adaylar içinden aynı ürünün FARKLI SEÇENEKLERİNİ ayırır (karar 0334):
 * aynı seri/model, farklı renk, kapasite ya da beden. Saf; model yok. Başlığa
 * dayanır, bu yüzden "aynı ürün" iddiası değildir — yalnız ayrı başlık altında
 * gösterilir.
 */

import { foldForMatch } from "../search/text-match.ts";
import { sameProductLine, sameVariant } from "../web-search/merge.ts";
import { extractFeatures } from "../web-search/query.ts";

/** Seçenek sözcükleri atıldıktan sonra kalan ad bu oranda örtüşmeli. */
const MIN_OVERLAP = 0.6;

function coreTokens(title: string): Set<string> {
  const features = extractFeatures(title);
  const options = new Set([...features.capacities, ...features.sizes]);
  const tokens = foldForMatch(title)
    .replace(/(\d+)\s+(gb|tb|ml|lt|kg|gr|g)\b/g, "$1$2")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => token.length > 0 && !options.has(token))
    // Renk sözcüğü de seçenektir.
    .filter((token) => extractFeatures(token).colors.length === 0)
    .filter((token) => !/^\d+(gb|tb|ml|lt|kg|gr|g)$/.test(token));
  return new Set(tokens);
}

function isVariantOf(source: string, candidate: string): boolean {
  if (sameVariant(extractFeatures(source), extractFeatures(candidate))) return false;
  const a = coreTokens(source);
  const b = coreTokens(candidate);
  const left = [...a].join(" ");
  const right = [...b].join(" ");
  if (!sameProductLine(left, right) || !sameProductLine(right, left)) return false;
  const shared = [...a].filter((token) => b.has(token)).length;
  const smaller = Math.min(a.size, b.size);
  return smaller >= 2 && shared / smaller >= MIN_OVERLAP;
}

export function splitVariants<T extends { title: string }>(
  sourceTitle: string | null,
  items: readonly T[],
): { variants: T[]; similar: T[] } {
  const variants: T[] = [];
  const similar: T[] = [];
  for (const item of items) {
    (sourceTitle && isVariantOf(sourceTitle, item.title) ? variants : similar).push(item);
  }
  return { variants, similar };
}
