/**
 * Evcil hayvan icin satilan urun (karar 0351 eki): "Pet Coat" mont adini tasir ama kullanicisi insan
 * degildir ve kategorisi bos olabilir. Sorgu hayvandan soz etmiyorsa boyle urun ELENMEZ, geriye iner.
 * Yalniz hedefi acikca soyleyen yapilar sayilir: tek basina "kedi"/"dog" bir baski ya da desen olabilir.
 * Desenler `normalizeTitle` / `foldForMatch` bicimine, hem JS hem PostgreSQL'de uygulanir.
 */

const ANIMAL = "(dog|pupp(y|ies)|pet|cat)s?";

export const PET_TITLE_PATTERNS: readonly string[] = [
  " evcil hayvan",
  ` for (small |medium |large )?(and )?${ANIMAL}(?=[ ~])`,
  " (dog|puppy|pet)s? (clothes|clothing|apparel|costume|outfit|coat|jacket|vest|sweater|hoodie|pajamas)(?= )",
  " (kopek|kopekler|kedi|kediler)( ve (kedi|kopek))? (giysi(si|leri)?|kiyafet(i|leri)?|mont(u|lari)?|icin)(?= )",
  " (kedi kopek|kopek kedi|cat dog|dog cat)(?= )",
];

const ASKS_FOR_PETS = /(^| )(evcil|kopek|kedi|pati|tasma|pets?( |$)|dogs?( |$)|cats?( |$)|pupp)/;

/** `folded`: `foldForMatch` uygulanmis sorgu. */
export function asksForPets(folded: string): boolean {
  return ASKS_FOR_PETS.test(folded);
}

/** `normalized`: `normalizeTitle` uygulanmis baslik. */
export function isPetProduct(normalized: string): boolean {
  return PET_TITLE_PATTERNS.some((pattern) => new RegExp(pattern).test(normalized));
}
