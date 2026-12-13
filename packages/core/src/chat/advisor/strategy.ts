/**
 * Danışman cevap stratejisi (karar 0302): SAF ve deterministik; model YOK. Ne zaman ve ne derinlikte
 * değerlendirme yazılacağı yalnız kullanıcının son mesajına değil, aday kümeye ve kanıt kapsamına göre
 * belirlenir. Sabit soru/cevap akışı ya da sabit kelime sayısı yoktur: derinlik (`maxPicks`, `mode`)
 * kanıt düzeyine ve kararın karmaşıklığına göre değişir.
 */
import type { AdvisorItem, EvidenceTier } from "./evidence.ts";

export type AdvisorMode = "advise" | "compare";

export interface AdvisorStrategy {
  run: boolean;
  mode: AdvisorMode;
  /** Öne çıkarılabilecek en çok ürün. */
  maxPicks: number;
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

/** Sorgudaki model kodu benzeri jeton (harf+rakam, ≥5): aynı kodlu ilanlar birbirinin tekrarıdır. */
function modelCodeOf(query: string): string | null {
  for (const token of foldWord(query).split(/[^a-z0-9]+/)) {
    if (token.length >= 5 && /[a-z]/.test(token) && /\d/.test(token)) return token;
  }
  return null;
}

export interface StrategyInput {
  query: string;
  items: readonly AdvisorItem[];
  tier: EvidenceTier;
  /** Yalnız serbest metin turunda (filtre/sıralama aksiyonu değerlendirme yazmaz). */
  freeText: boolean;
}

export function chooseStrategy(input: StrategyInput): AdvisorStrategy {
  const none = (reason: string): AdvisorStrategy => ({
    run: false,
    mode: "advise",
    maxPicks: 0,
    reason,
  });
  if (!input.freeText) return none("not_free_text");
  if (input.items.length < 3) return none("too_few_items");
  if (BREVITY_RE.test(input.query)) return none("brevity_requested");
  const code = modelCodeOf(input.query);
  if (code) {
    const same = input.items.filter((item) => foldWord(item.title).includes(code)).length;
    if (same / input.items.length >= 0.7) return none("exact_model_listing");
  }
  const mode: AdvisorMode = COMPARE_RE.test(input.query) ? "compare" : "advise";
  const maxPicks = input.tier === "rich" ? 4 : input.tier === "partial" ? 3 : 2;
  return {
    run: true,
    mode,
    maxPicks: mode === "compare" ? Math.min(maxPicks + 1, 4) : maxPicks,
    reason: `${mode}_${input.tier}`,
  };
}
