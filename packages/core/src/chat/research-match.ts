/**
 * Araştırılan model ile katalog başlığı eşleşmesi (saf; karar 0273). Yanlış kart göstermektense
 * "kataloğumuzda yok" denir: aksesuar, yedek parça, uyumluluk listesi, set ve çoklu paket elenir,
 * başka sürüm (S24 FE, Eau Forte) gösterilmez.
 */
import { mentionsModel } from "../research/claims.ts";
import { foldTitle, isPartOrAccessory } from "./accessory.ts";
import { isOptionProduct, titleCondition } from "./safe-compare.ts";

const BUNDLE =
  /(?<!\p{L})(set|seti|ikili|uclu|paket|hediye\p{L}*|bundle|kit)(?!\p{L})|(?<!\p{L})x ?[2-9](?!\d)|(?<!\d)[2-9] ?(x|li|lu)(?!\p{L})|(?<![\d(])\+\s*\p{L}{3,}/u;

/** Parfümde ayrı koku sayılan yan seriler. */
const FLANKER = /(?<!\p{L})(eau forte|elixir|intense|absolu|extrait|extreme)(?!\p{L})/u;

export function isResearchProduct(
  entity: string,
  item: { title: string; categoryPath?: string | null },
): boolean {
  const title = foldTitle(item.title);
  const asked = foldTitle(entity);
  const unwanted = (pattern: RegExp) => pattern.test(title) && !pattern.test(asked);
  if (isPartOrAccessory(entity, item.title)) return false;
  if (unwanted(BUNDLE) || unwanted(FLANKER)) return false;
  if (/aksesuar/u.test(item.categoryPath ?? "") && !/aksesuar|kilif|case/u.test(asked)) {
    return false;
  }
  return isOptionProduct(entity, item.title) && mentionsModel(entity, item.title);
}

/** Durum belirtmeyen başlıklar önce; yenilenmiş/teşhir ürün etiketiyle sona kalır. */
export function rankResearchProducts<T extends { title: string; categoryPath?: string | null }>(
  entity: string,
  items: readonly T[],
  limit: number,
): (T & { condition: string | null })[] {
  return items
    .filter((item) => isResearchProduct(entity, item))
    .map((item) => ({ ...item, condition: titleCondition(item.title) }))
    .sort((a, b) => Number(a.condition !== null) - Number(b.condition !== null))
    .slice(0, limit);
}
