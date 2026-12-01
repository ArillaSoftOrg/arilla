/**
 * Arama benchmark'i yargisi (plan F-1). Saf: veritabani yok, yalnizca donen kartin
 * basligi / markasi. Uretimde ek sorgu calistirmamak icin yargi istemcide yapilir.
 *
 * Desenler JS regex'idir ve KATLANMIS metne (`foldForMatch`: kucuk harf, Turkce
 * karakterler ASCII) uygulanir; yazarken "kilif", "dizustu" gibi katlanmis bicim kullanilir.
 *
 * Kademe:
 * - 2 (ilgili): urun turu dogru, `rel` desenlerinin HEPSI tutuyor, sizinti deseni yok.
 * - 1 (kismen): urun turu dogru ama bir niteleyici eksik (renk, ozellik, kullanim...).
 * - 0: tur yanlis ya da sizinti (aksesuar / yedek parca) basligi.
 */
import { foldForMatch } from "../../text-match.ts";

export const BENCHMARK_CLASSES = [
  "short",
  "long",
  "ambiguous",
  "multilingual",
  "brand_model",
  "accessory",
  "price",
  "attribute",
  "use_case",
  "typo",
  "absent",
] as const;

export type BenchmarkClass = (typeof BENCHMARK_CLASSES)[number];

export interface BenchmarkQuery {
  /** Kararli kimlik (`sinif-kisa-ad`); holdout ayrimi bundan turetilir. */
  id: string;
  class: BenchmarkClass;
  q: string;
  /** Urun turu deseni: kart dogru TUR mu (urun turu dogrulugu ve kademe 1). */
  type?: string;
  /** Ek zorunlu desenler (hepsi): kademe 2 icin. Bos/yoksa tur yeterli. */
  rel?: readonly string[];
  /** Sizinti deseni: tutan kart ana urun degil (aksesuar, parca, sarf). */
  leak?: string;
  /** Katalogda karsiligi yok: dogru davranis bos sonuc. */
  absent?: boolean;
  /**
   * Sorgudaki ACIK fiyat kisiti (TL, kapsayici). Filtre dogrulugu: ilk 10 kartta gosterilen fiyat
   * bu araliktami. Fiyati bilinmeyen kart (null) dogrulanamaz ve basarisiz sayilir.
   */
  priceMaxTl?: number;
  priceMinTl?: number;
  note?: string;
}

export type Split = "dev" | "holdout";

/** FNV-1a 32 bit; kimlikten kararli bolme. */
function hash32(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

/**
 * Kararli dev/holdout ayrimi (~%20 holdout). Esik ve agirliklar YALNIZ dev setinde
 * ayarlanir; holdout yalniz son kontrolde okunur (0225 kontrol seti emsali).
 */
export function splitOf(id: string): Split {
  return hash32(id) % 5 === 0 ? "holdout" : "dev";
}

export interface JudgeInput {
  title: string;
  brandName?: string | null;
}

export interface Judgement {
  grade: 0 | 1 | 2;
  typeOk: boolean;
  leak: boolean;
}

export type Judge = (item: JudgeInput) => Judgement;

/** Sorgunun acik bir kesin filtresi var mi (filtre dogrulugu olculur mu). */
export function hasExplicitFilter(query: BenchmarkQuery): boolean {
  return query.priceMaxTl !== undefined || query.priceMinTl !== undefined;
}

/**
 * Kart acik fiyat kisitini sagliyor mu. `minPriceKurus` kartta gosterilen tutardir (TRY ya da
 * kurla cevrilmis yaklasik TL, kurus). Kisit yoksa null. Fiyatsiz kart dogrulanamaz: false.
 */
export function filterSatisfied(
  query: BenchmarkQuery,
  minPriceKurus: number | null | undefined,
): boolean | null {
  if (!hasExplicitFilter(query)) return null;
  if (minPriceKurus === null || minPriceKurus === undefined || !(minPriceKurus > 0)) return false;
  const tl = minPriceKurus / 100;
  if (query.priceMaxTl !== undefined && tl > query.priceMaxTl) return false;
  if (query.priceMinTl !== undefined && tl < query.priceMinTl) return false;
  return true;
}

function compile(pattern: string): RegExp {
  return new RegExp(pattern, "i");
}

/** Sorgu icin yargi fonksiyonu; desenler bir kez derlenir. */
export function compileJudge(query: BenchmarkQuery): Judge {
  const type = query.type ? compile(query.type) : null;
  const rel = (query.rel ?? []).map(compile);
  const leak = query.leak ? compile(query.leak) : null;
  return (item) => {
    if (query.absent) return { grade: 0, typeOk: false, leak: false };
    const text = foldForMatch(`${item.title} ${item.brandName ?? ""}`);
    const isLeak = leak ? leak.test(text) : false;
    const typeMatch = type ? type.test(text) : rel.length > 0 && rel.every((r) => r.test(text));
    const typeOk = typeMatch && !isLeak;
    if (!typeOk) return { grade: 0, typeOk, leak: isLeak };
    return { grade: rel.every((r) => r.test(text)) ? 2 : 1, typeOk, leak: isLeak };
  };
}
