/**
 * ORTAK BÜTÇE AYRIŞTIRICI. Katalog soru-cevabı, sohbet takip mesajı ve canlı (internet) arama AYNI
 * fonksiyonu çağırır; yeni bir bütçe ifadesi tek yerde (`clarification/price-language.ts`,
 * `search/price-patterns.ts`) tanımlanır ve her yolda geçerli olur.
 *
 * Sıra (eskiden `extract.ts`/`parse-query.ts`/`link-preference-text.ts` içinde ayrı ayrı yazılıydı):
 *   1. konuşma dili: "en fazla 5000", "5 bine kadar", "5000'i geçmesin", "yaklaşık 20 bin", "1000 ile 2000 arası";
 *   2. arama kalıpları: "3000 altında", "3000 TL üstü", "2000-3000 arası", "-3000₺";
 *   3. (yalnız istenirse) çıplak "N TL'ye / N liraya / N liralık" -> tavan (netleştirme konuşması).
 *
 * Değişmezler (testle kilitli, `budget.test.ts`):
 *  - Fiyat ifadesi eklerinin TAMAMIYLA tüketilir; ürün metninde "nda", "ndaki", "bin" gibi artık kalmaz.
 *  - `text`, girdinin YALNIZ fiyat aralıkları boşaltılmış hâlidir: ürün adı, model numarası, beden, kapasite ve ölçü
 *    sözcükleri bire bir korunur (binlik normalizasyonu ya da başka dönüşüm uygulanmaz).
 *  - Ürün adındaki sayılar fiyat sayılmaz ("altın", "altılı", "16 gb", "55 inç", "iphone 15"); bkz. `price-patterns.ts`.
 *  - Tahmin yok: tutarsız/belirsiz ifade fiyat sayılmaz ve metinde kalır.
 */
import { type BudgetSpan, extractConversationalBudget } from "../clarification/price-language.ts";
import { extractPricePatterns } from "./price-patterns.ts";

export interface ParsedBudget {
  minKurus: number | null;
  maxKurus: number | null;
  found: boolean;
  /**
   * Eski sözleşme: konuşma dili binlikleri normalize edilmiş ("5 bin" -> "5000") ve fiyat aralıkları boşaltılmış metin.
   * Uzunluk girdiyle aynıdır (indeksler kaymaz). Sözlük/aksesuar eşleşmesi yapan çağıranlar içindir.
   */
  rest: string;
  /** Girdinin yalnız fiyat aralıkları boşlukla değiştirilmiş hâli (ürün metnini korur). Uzunluk korunur. */
  text: string;
  /** Tüketilen aralıklar (girdi indeksleri), başlangıca göre sıralı. */
  spans: BudgetSpan[];
}

export interface ParseBudgetOptions {
  /**
   * "1000 liraya", "500 tl'ye", "750 liralık" -> tavan. Yalnız netleştirme konuşması kullanır (kısa cevap bağlamı);
   * ürün adı içeren aramada "500 TL" tek başına bütçe sayılmaz.
   */
  ceilingFromBareAmount?: boolean;
}

/** "N TL'ye / N liraya / N liralık": tavan; alt sınır uydurulmaz. */
const BARE_AMOUNT_CEILING_RE =
  /(?<![\p{L}\p{N}.,])(\d[\d.]*)\s*(?:tl|lira|₺)\s*'?(?:ya|ye|yı|yi|lık|lik|luk|lük)?(?=\s|$|[.,!?])/gu;

function blank(text: string, start: number, end: number): string {
  return text.slice(0, start) + " ".repeat(end - start) + text.slice(end);
}

function parseAmount(raw: string): number | null {
  const value = Number.parseInt(raw.replace(/\./g, ""), 10);
  return Number.isFinite(value) && value > 0 ? value : null;
}

/** Normalize edilmiş (küçük harf, Türkçe karakterli) metinden bütçeyi çıkarır. */
export function parseBudget(lower: string, options: ParseBudgetOptions = {}): ParsedBudget {
  const conversational = extractConversationalBudget(lower);
  const spans: BudgetSpan[] = [...conversational.spans];
  let rest = conversational.rest;
  let minKurus: number | null = conversational.budget?.minKurus ?? null;
  let maxKurus: number | null = conversational.budget?.maxKurus ?? null;
  let found = conversational.budget !== null;

  for (const match of extractPricePatterns(rest)) {
    found = true;
    if (match.priceMin !== undefined) minKurus = match.priceMin;
    if (match.priceMax !== undefined) maxKurus = match.priceMax;
    spans.push({ start: match.start, end: match.end });
    rest = blank(rest, match.start, match.end);
  }

  if (options.ceilingFromBareAmount) {
    for (const m of rest.matchAll(BARE_AMOUNT_CEILING_RE)) {
      const amount = parseAmount(m[1] ?? "");
      if (amount === null) continue;
      found = true;
      maxKurus = amount * 100;
      spans.push({ start: m.index, end: m.index + m[0].length });
      rest = blank(rest, m.index, m.index + m[0].length);
    }
  }

  spans.sort((a, b) => a.start - b.start);
  let text = lower;
  for (const span of spans) text = blank(text, span.start, span.end);
  return { minKurus, maxKurus, found, rest, text, spans };
}

/** TL tamsayı sınırları (canlı arama ve süzgeç tüketicileri kuruş yerine TL ister). */
export function budgetBoundsTl(budget: ParsedBudget): {
  minTl: number | null;
  maxTl: number | null;
} {
  return {
    minTl: budget.minKurus === null ? null : Math.floor(budget.minKurus / 100),
    maxTl: budget.maxKurus === null ? null : Math.floor(budget.maxKurus / 100),
  };
}
