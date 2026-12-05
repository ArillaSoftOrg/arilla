/**
 * Metinden netlestirme sinyalleri (plan F2, C). Saf; model yok. Sohbet kapisi (`chat/clarify-gate.ts`)
 * bunlari modelin arama yamasiyla birlestirir; misafir akisi (`conversational-search/plan.ts`) yalniz
 * bunlari kullanir. Iki akis ayni politikayla (`decideClarification`) karar verir.
 */
export const URGENCY = /\b(göster|goster|listele|hemen|direkt|direk)\b/i;
export const PURPOSE = /\b(için|icin)\b/i;
/** Harf + rakam karisimi model kodu (or. "15iah8", "xm5") ya da 8+ haneli barkod. */
export const MODEL_CODE = /\b(?=[a-z0-9-]*[a-z])(?=[a-z0-9-]*\d)[a-z0-9-]{3,}\b|\b\d{8,14}\b/i;
/** Marka bilinirken seri + numara ("iphone 15", "galaxy s24", "redmi note 13"): belirli model. */
export const SERIES_NUMBER = /\b[a-z]{2,}\s+[a-z]?\d{1,4}\b/i;
/** Kapasite/olcu birimi ("128 gb", "65 w", "55 inc"): ayirt edici oznitelik sayilir. */
export const MEASURE = /\b\d+(?:[.,]\d+)?\s?(?:gb|tb|mah|w|watt|hz|inç|inch|ml|lt|litre)(?![a-z])/i;

export interface TextSignals {
  modelCode: boolean;
  seriesNumber: boolean;
  measure: boolean;
  purpose: boolean;
  urgency: boolean;
  /** Tek harfli parcalar ("s", "l" bedeni haric) sayilmaz; rakam iceren parca sayilir. */
  wordCount: number;
}

export function textSignals(text: string): TextSignals {
  return {
    modelCode: MODEL_CODE.test(text),
    seriesNumber: SERIES_NUMBER.test(text),
    measure: MEASURE.test(text),
    purpose: PURPOSE.test(text),
    urgency: URGENCY.test(text),
    wordCount: text
      .trim()
      .split(/\s+/)
      .filter((word) => word.length > 1 || /\d/.test(word)).length,
  };
}
