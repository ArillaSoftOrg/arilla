/**
 * Renklerin iki dildeki yuzeyleri. Anlamsal aday denetimi, acik kriter dogrulamasi (karar 0346) ve metin
 * kapisi (karar 0351) ayni listeyi kullanir; `lexicon`da renk satiri yoktur.
 */
export const COLOR_GROUPS: readonly (readonly string[])[] = [
  ["kirmizi", "red", "crimson", "burgundy", "bordo", "wine red"],
  ["siyah", "black"],
  ["beyaz", "white"],
  ["mavi", "blue", "navy", "lacivert"],
  ["yesil", "green"],
  ["pembe", "pink", "rose"],
  ["gri", "grey", "gray"],
  ["sari", "yellow"],
  ["mor", "purple", "violet"],
  ["kahverengi", "brown"],
  ["turuncu", "orange"],
  ["altin", "gold", "golden"],
  ["gumus", "silver"],
];

/** Grubun icindeki ozel tonlar: "lacivert" isteyen "mavi"yi kabul etmis sayilmaz (tersi sayilir). */
const SHADES: readonly (readonly string[])[] = [
  ["bordo", "burgundy", "wine red"],
  ["lacivert", "navy"],
  ["crimson"],
];

/** Rengin iki dildeki yuzeyleri ("siyah" ~ "black"); renk degilse bos. Girdi katlanmis olmali. */
export function colorSurfaces(folded: string): readonly string[] {
  return (
    SHADES.find((group) => group.includes(folded)) ??
    COLOR_GROUPS.find((group) => group.includes(folded)) ??
    []
  );
}

/**
 * Renk slotlarindan esdegerleri cikarir: kullanicinin yazdigi kelime kalir. Cikarilacak bir sey yoksa `null`.
 * Arama once bu dar slotlarla kosulur; esdegerler yalniz sonuc az kalinca devreye girer (karar 0351 eki).
 */
export function withoutColorEquivalents(slots: readonly (readonly string[])[]): string[][] | null {
  let removed = false;
  const narrow = slots.map((slot) => {
    const [word, ...rest] = slot;
    if (word === undefined) return [];
    const colors = colorSurfaces(word);
    const kept = rest.filter((alt) => !colors.includes(alt));
    if (kept.length !== rest.length) removed = true;
    return [word, ...kept];
  });
  return removed ? narrow : null;
}
