/**
 * Danışman cevap stratejisi (karar 0302): SAF ve deterministik; model YOK. Ne zaman ve ne derinlikte
 * değerlendirme yazılacağı yalnız kullanıcının son mesajına değil, aday kümeye ve kanıt kapsamına göre
 * belirlenir. Sabit soru/cevap akışı ya da sabit kelime sayısı yoktur: derinlik (`maxPicks`, `mode`)
 * kanıt düzeyine ve kararın karmaşıklığına göre değişir.
 */
import type { AdvisorItem, EvidenceTier } from "./evidence.ts";

/** `guide`: sonuç yok; `exact`: kullanıcı belirli bir modeli arıyor, yalnız onun ilanları (karar 0356). */
export type AdvisorMode = "advise" | "compare" | "guide" | "exact";

export interface AdvisorStrategy {
  run: boolean;
  mode: AdvisorMode;
  /** Öne çıkarılabilecek en çok ürün. */
  maxPicks: number;
  /** Kullanıcı kısa cevap istedi: danışman çalışır, yalnız kısa yazar (karar 0356). */
  brief?: boolean;
  /** İzleme için kısa gerekçe (metin saklanmaz). */
  reason: string;
}

const BREVITY_RE =
  /(?<![\p{L}\d])(?:k[ıi]sa(?:ca)?|[öo]zetle|tek c[üu]mle|sadece listele|yaln[ıi]zca listele|a[cç][ıi]klama(?:sız| yok)|sadece [üu]r[üu]n(?:leri)?)(?![\p{L}\d])/iu;
const COMPARE_RE =
  /(?<![\p{L}\d])(?:kar[sş][ıi]la[sş]t[ıi]r\p{L}*|hangisi|fark(?:[ıi]|lar[ıi])?|aras[ıi]ndaki fark)(?![\p{L}\d])/iu;

function foldWord(text: string): string {
  return text
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .replace(/ş/g, "s")
    .replace(/ç/g, "c")
    .replace(/ğ/g, "g")
    .replace(/ö/g, "o")
    .replace(/ü/g, "u");
}

/** Sayı + birim (16gb, 27inc, 144hz): model adı değildir. */
const UNIT_TOKEN = /^\d+(?:gb|tb|mb|hz|inc|inch|mm|cm|ml|lt|l|g|kg|w|mah|k|li|lu|lik|luk|tl)$/;
/** Sayıdan hemen sonra gelirse ayrı bir model demektir ("15 Pro", "S24 Ultra"). */
const VARIANT_WORDS = new Set(["pro", "max", "plus", "mini", "ultra", "lite", "fe", "se", "air"]);

const tokensOf = (text: string): string[] =>
  foldWord(text)
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

/**
 * Sorguda belirli bir model adı var mı? "k270", "ps5" ya da "iphone 15" gibi: harf+rakam jetonu ya da
 * bir sözcükten sonra gelen sayı. Birimler ve uzun cümleler model sayılmaz. Yoksa `null`.
 */
export function modelTermsOf(query: string): string[] | null {
  const tokens = tokensOf(query);
  if (tokens.length === 0 || tokens.length > 8) return null;
  const terms = new Set<string>();
  tokens.forEach((token, index) => {
    if (!/\d/.test(token) || UNIT_TOKEN.test(token)) return;
    const previous = tokens[index - 1];
    if (/[a-z]/.test(token)) {
      if (token.length >= 2) terms.add(token);
    } else if (previous && /^[a-z]{2,}$/.test(previous) && !/^(tl|en|az)$/.test(previous)) {
      const next = tokens[index + 1];
      if (next && /^(tl|alt|alti|altinda|ust|ustu|civari|adet|numara|beden)$/.test(next)) return;
      terms.add(previous);
      terms.add(token);
    }
  });
  if (terms.size === 0) return null;
  // Sorguda istenen varyant ("15 pro") ilanda da olmalı.
  for (const token of tokens) if (VARIANT_WORDS.has(token)) terms.add(token);
  return [...terms];
}

/** Aranan modelin ilanları: tüm model jetonlarını taşır ve farklı bir varyant sözcüğüyle devam etmez. */
export function sameModelItems<T extends { title: string }>(
  query: string,
  items: readonly T[],
): T[] | null {
  const terms = modelTermsOf(query);
  if (!terms) return null;
  const asked = new Set(tokensOf(query));
  return items.filter((item) => {
    const tokens = tokensOf(item.title);
    return terms.every((term) => {
      const at = tokens.indexOf(term);
      if (at < 0) return false;
      const next = tokens[at + 1];
      return !(/\d/.test(term) && next && VARIANT_WORDS.has(next) && !asked.has(next));
    });
  });
}

export const wantsBrief = (query: string): boolean => BREVITY_RE.test(query);

export interface StrategyInput {
  query: string;
  /** Yalnız başlık ve sayı okunur: katalog kimliği gerekmez (harici ürünler `productId` taşımaz). */
  items: readonly Pick<AdvisorItem, "title">[];
  tier: EvidenceTier;
  /** Yalnız serbest metin turunda (filtre/sıralama aksiyonu değerlendirme yazmaz). */
  freeText: boolean;
  /** Adaylar zaten yalnız aranan modelin ilanları. */
  exact?: boolean;
}

export function chooseStrategy(input: StrategyInput): AdvisorStrategy {
  if (!input.freeText) {
    return { run: false, mode: "advise", maxPicks: 0, reason: "not_free_text" };
  }
  // Karar 0308 ek 2: ürün sayısı az diye danışmanlık kesilmez. 0 ürün: yalnız genel rehber.
  if (input.items.length === 0) {
    return { run: true, mode: "guide", maxPicks: 0, reason: "guide_no_results" };
  }
  // Karar 0356: tam model araması ve "kısa söyle" danışmanı kapatmaz; derinliği belirler.
  const brief = wantsBrief(input.query);
  const compare = COMPARE_RE.test(input.query);
  const mode: AdvisorMode = input.exact ? "exact" : compare ? "compare" : "advise";
  const tierPicks = input.tier === "rich" ? 4 : input.tier === "partial" ? 3 : 2;
  const wanted = brief ? 1 : mode === "compare" ? tierPicks + 1 : mode === "exact" ? 3 : 2;
  return {
    run: true,
    mode,
    maxPicks: Math.min(wanted, 4, input.items.length),
    ...(brief ? { brief: true } : {}),
    reason: `${mode}${brief ? "_brief" : ""}_${input.tier}`,
  };
}
