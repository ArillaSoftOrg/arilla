/**
 * Facet adlari (karar 0283). Facet serbest bir dizgedir (model uretir); burada yalniz AYNI anlama
 * gelen genel adlar tek kanonik ada indirilir. Kategoriye ozel hicbir sey icermez.
 */
const GROUPS: readonly (readonly string[])[] = [
  ["use_case", "usage", "purpose", "model_use_case", "kullanim"],
  ["type", "product_type", "form_factor", "platform", "model_type", "tur"],
  ["budget", "price", "butce", "fiyat"],
  ["style", "taste", "model_style", "stil"],
  ["recipient", "who_for", "model_recipient", "alici"],
  ["occasion", "event", "model_occasion", "vesile"],
  ["brand", "marka"],
  ["color", "colour", "renk"],
  ["size", "beden", "olcu"],
];

export function canonicalFacet(facet: string): string {
  const key = facet.trim().toLowerCase();
  return GROUPS.find((group) => group.includes(key))?.[0] ?? key;
}
