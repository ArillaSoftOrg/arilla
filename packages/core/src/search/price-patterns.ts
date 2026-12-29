/**
 * Fiyat kaliplari (docs/search.md, Kademe 2): "3000 tl altı", "3000 altında",
 * "3000 TL üstü", "-3000₺", "2000-3000 arası". Sonuc kurus cinsinden
 * (CLAUDE.md: para float degil, tamsayi kurus).
 *
 * TUM arama yollarinin (katalog, sohbet, canli internet, takip mesaji) paylastigi TEK kalip kaynagi.
 * Iki degismez vardir ve testle kilitlidir (`price-patterns.test.ts`, `budget.test.ts`):
 *
 * 1. Eslesme baglac sozcugunu EKLERIYLE birlikte tuketir ("altında", "altındaki", "üzerinde"); sozcugun
 *    bir parcasi geride kalmaz. (Eski `alt(?:ı|ında)` alternasyonu "altında"da yalnizca "altı"yi yakalayip
 *    "nda"yi urun adinin icinde birakiyordu.)
 * 2. Urun adindaki sayilar fiyat sayilmaz: sayi harf/rakam/nokta/virgule bitisik olamaz ("s24 altı", "3,5 altı"),
 *    baglac sozcuk sinirinda biter ("altın", "altılı", "altlık" fiyat degildir) ve para birimi YOKSA tutar en az
 *    `MIN_BARE_TL` olmalidir ("3 altılı set", "4 altı köşeli masa", "22 altın bilezik"). Beden, kapasite, olcu ve
 *    model numarasi birimle ayrildigi icin ("16 gb", "55 inç") zaten bu kaliplara girmez.
 */

export interface PriceMatch {
  start: number;
  end: number;
  priceMin?: number;
  priceMax?: number;
}

/**
 * Para birimi/fiyat sozcugu OLMAYAN ("çıplak") sayinin fiyat sayilabilmesi icin alt siniri (TL). Kategoriye ozel degildir:
 * bu pazarda urun fiyati 100 TL'nin altindaysa kullanici para birimini yazar ("50 tl altı"); birimsiz kucuk sayi
 * adet/yas/ayar/numara olur ("3 altılı", "22 altın", "4 altı köşeli").
 */
export const MIN_BARE_TL = 100;

function parseTlToKurus(raw: string): number {
  const cleaned = raw.replace(/\./g, "");
  return Number.parseInt(cleaned, 10) * 100;
}

/** Tutar: "3000", "1.500", "25.000" (nokta yalniz binlik ayraci; "3.5" tutar degildir). */
const NUM = String.raw`(\d+(?:\.\d{3})*)`;
/** Sayi baska bir sozcuge/sayiya bitisik olamaz: "s24 altı", "iphone15 altı", "3,5 altı". */
const START = String.raw`(?<![\p{L}\p{N}.,])`;
/** Baglac sozcugu sozcuk sinirinda biter: "altın", "altılı", "altlık", "üstüne bak" degil. */
const END = String.raw`(?![\p{L}\p{N}])`;
/** Opsiyonel para birimi ve ekleri: "tl", "₺", "lira", "tl'nin". Yakalanan grup birimin VARLIGINI soyler. */
const UNIT = String.raw`(\s*(?:tl|₺|try|lira)(?:['’]\p{L}{1,4})?)?`;
/** "altındaki", "altındakiler", "altındakileri" (takip önerisi/kullanıcı cümlesi: "3000 TL altındakileri göster"). */
const KI = "(?:ki(?:ler(?:i|e|in|de|den)?|lar)?)?";
/** "altını" yalnız para birimiyle okunur ("31.000 TL altını göster"); birimsiz "100 altını" altın olabilir. */
const BELOW_ACCUSATIVE = /alt[ıi]n[ıi]$/u;
const BELOW = `alt(?:[ıi]nda${KI}|[ıi]na|[ıi]n[ıi]|[ıi])`;
const ABOVE = `(?:ve\\s+)?(?:[üu]st[üu](?:nde${KI}|ne)?|[üu]zer[iı](?:nde${KI}|ne)?)`;
const BETWEEN = "aras(?:[ıi]nda|[ıi])";

/** Birimsiz tutar yeterince buyuk mu; birim varsa her tutar kabul. */
function plausible(amount: string, unit: string | undefined): boolean {
  if (unit !== undefined && unit !== "") return true;
  return Number.parseInt(amount.replace(/\./g, ""), 10) >= MIN_BARE_TL;
}

/** Normalize edilmis (kucuk harf) metin uzerinde calisir. */
export function extractPricePatterns(text: string): PriceMatch[] {
  const matches: PriceMatch[] = [];
  const consumedRanges: Array<[number, number]> = [];

  const overlaps = (start: number, end: number) =>
    consumedRanges.some(([s, e]) => start < e && end > s);

  const addMatch = (match: PriceMatch) => {
    if (overlaps(match.start, match.end)) return;
    consumedRanges.push([match.start, match.end]);
    matches.push(match);
  };

  const rangeRe = new RegExp(`${START}${NUM}\\s*-\\s*${NUM}${UNIT}\\s*${BETWEEN}${END}`, "gu");
  for (const m of text.matchAll(rangeRe)) {
    if (!plausible(m[2] ?? "0", m[3])) continue;
    addMatch({
      start: m.index,
      end: m.index + m[0].length,
      priceMin: parseTlToKurus(m[1] ?? "0"),
      priceMax: parseTlToKurus(m[2] ?? "0"),
    });
  }

  const belowRe = new RegExp(`${START}${NUM}${UNIT}\\s*${BELOW}${END}`, "gu");
  for (const m of text.matchAll(belowRe)) {
    if (!plausible(m[1] ?? "0", m[2])) continue;
    if (BELOW_ACCUSATIVE.test(m[0]) && !m[2]) continue;
    addMatch({
      start: m.index,
      end: m.index + m[0].length,
      priceMax: parseTlToKurus(m[1] ?? "0"),
    });
  }

  const aboveRe = new RegExp(`${START}${NUM}${UNIT}\\s*${ABOVE}${END}`, "gu");
  for (const m of text.matchAll(aboveRe)) {
    if (!plausible(m[1] ?? "0", m[2])) continue;
    addMatch({
      start: m.index,
      end: m.index + m[0].length,
      priceMin: parseTlToKurus(m[1] ?? "0"),
    });
  }

  const minusPrefixRe = new RegExp(`(?<![\\p{L}\\p{N}])-${NUM}\\s*(?:tl|₺|try)${END}`, "gu");
  for (const m of text.matchAll(minusPrefixRe)) {
    addMatch({
      start: m.index,
      end: m.index + m[0].length,
      priceMax: parseTlToKurus(m[1] ?? "0"),
    });
  }

  return matches.sort((a, b) => a.start - b.start);
}
