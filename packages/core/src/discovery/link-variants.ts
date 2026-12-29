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

/** Gramaj/hacim de seçenektir; internet aramasının kapasite kalıbı bunları okumaz. */
const AMOUNT_RE = /(\d+(?:[.,]\d+)?)\s*(kg|gr|g|ml|lt|l)(?![\p{L}\p{N}])/gu;

function amounts(title: string): Set<string> {
  return new Set(
    [...foldForMatch(title).matchAll(AMOUNT_RE)].map(
      (m) => `${m[1]?.replace(",", ".")}${m[2] === "g" ? "gr" : m[2] === "l" ? "lt" : m[2]}`,
    ),
  );
}

/** İki tarafta da miktar var ve hiçbiri ortak değil. */
function differentAmount(a: string, b: string): boolean {
  const left = amounts(a);
  const right = amounts(b);
  return left.size > 0 && right.size > 0 && ![...left].some((value) => right.has(value));
}

function coreTokens(title: string): Set<string> {
  const features = extractFeatures(title);
  const options = new Set([...features.capacities, ...features.sizes]);
  const tokens = foldForMatch(title)
    .replace(AMOUNT_RE, " ")
    .replace(/(\d+)\s+(gb|tb)\b/g, "$1$2")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => token.length > 0 && !options.has(token))
    // Renk sözcüğü de seçenektir.
    .filter((token) => extractFeatures(token).colors.length === 0)
    .filter((token) => !/^\d+(gb|tb)$/.test(token));
  return new Set(tokens);
}

function isVariantOf(source: string, candidate: string): boolean {
  if (
    sameVariant(extractFeatures(source), extractFeatures(candidate)) &&
    !differentAmount(source, candidate)
  ) {
    return false;
  }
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
