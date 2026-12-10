/**
 * Plan modelinin ürettiği adları sorudaki ada bağlar (saf). Soruda olmayan kod, kapasite, sürüm eki
 * ya da tür sözcüğü kimlik kapısında her bilgiyi düşürür; bu yüzden atılır.
 */

const fold = (value: string): string => value.toLocaleLowerCase("tr-TR").replace(/ı/g, "i");
const DESCRIPTORS = new Set(
  (
    "edt edp parfum parfüm bedding base size kg lt ml serie series çamaşır makinesi bebek arabasi " +
    "arabası mama sandalyesi masa koltuk yatak biberon temizleyici yükseklik ayarli ayarlı"
  )
    .replace(/ı/g, "i")
    .split(" "),
);

const parts = (value: string): string[] => fold(value).match(/[\p{L}\p{N}]+/gu) ?? [];
const CAPACITY = /\b\d+(?:[.,]\d+)?\s*(?:kg|lt|l|ml|gb|tb|mah)\b/giu;

export function groundEntities(entities: readonly string[], question: string): string[] {
  const asked = parts(question);
  // Türkçe ek: "s25'i" ayrı parçalanır; "sandalyesi" gibi çekimler önekle eşleşir.
  const inQuestion = (token: string) =>
    asked.some((q) => q === token || (token.length >= 4 && q.startsWith(token)));

  const grounded = entities.map((entity) => {
    const words = entity.replace(CAPACITY, " ").split(/\s+/).filter(Boolean);
    // Soruda adı hiç geçmeyen aday (açık uçlu soru) olduğu gibi kalır.
    if (!parts(entity).some(inQuestion)) return { name: entity.trim(), lostCode: false };
    let lostCode = false;
    const kept = words.filter((word, index) => {
      if (index === 0) return true;
      const tokens = parts(word);
      // Tür sözcüğü soruda geçse de model adı değildir ("çamaşır makinesi").
      if (tokens.every((t) => DESCRIPTORS.has(t))) return false;
      if (tokens.some(inQuestion)) return true;
      const code = tokens.some((t) => /\d/.test(t));
      lostCode ||= code;
      const capitals = word.length >= 2 && word === word.toLocaleUpperCase("en-US");
      return !(code || capitals || tokens.every((t) => t.length <= 1 || DESCRIPTORS.has(t)));
    });
    // Sondaki soruda olmayan sözcükler ("V15 Detect", "Pro Air Fryer") atılır.
    while (kept.length > 1 && !parts(kept.at(-1) as string).some(inQuestion)) kept.pop();
    return { name: kept.join(" "), lostCode };
  });

  // Uydurulan sürüm ("iPad Air M2"), sorulan model dururken ayrı aday sayılmaz.
  const complete = grounded.filter((g) => !g.lostCode);
  const names = (complete.length > 0 ? complete : grounded).map((g) => g.name);
  return [...new Map(names.map((n) => [fold(n), n])).values()].filter((n) => n !== "");
}
