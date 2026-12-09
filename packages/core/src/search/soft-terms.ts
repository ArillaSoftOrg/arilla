/**
 * Yumusak terimler (arama gelistirme plani F-3, S1): kullanim amaci ve tercih kelimeleri ("gunluk
 * kullanim", "okul icin", "hediyelik") urun basliklarinda nadiren gecer. Zorunlu slot olarak kalinca
 * ya sonucu daraltir (bir-eksik / yalniz bas isim gevsetmesi, saniyeler) ya da bagdamsiz es anlamlisi
 * yanlis urun getirir ("gunluk" = "casual" -> "Casual Laptop Bag"; uretim benchmark'i, 1 Ara).
 *
 * Kural (bilerek dar):
 * - Sorguda bilinen bir urun turu (`headTypeToken`) yoksa hicbir sey yumusamaz: "gunluk" ya da
 *   "ev" tek basina sorgu olabilir (F-3c), "gunluk lens" gibi turu bilinmeyen sorgu aynen kalir.
 * - Yalnizca asagidaki onayli kelimeler; sert nitelikler ("kablosuz", "spor", "su gecirmez") listede yok.
 * - Isim tamlamasi korunur: kelimeden hemen sonra tamlama ekli bas isim geliyorsa ("okul cantasi",
 *   "is ayakkabisi", "ev terligi") bu bir urun turudur, yumusamaz.
 *
 * Yumusayan kelime metin kapisina girmez; `QueryObject.soft_terms` alaninda tasinir (F-3b siralama
 * bonusu icin). `SEARCH_SOFT_TERMS=on` ile acilir; varsayilan kapali (cikti birebir eski).
 */

import { headTypeToken } from "./semantic/product-type.ts";
import { foldForMatch } from "./text-match.ts";

export function searchSoftTermsEnabled(
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  return env.SEARCH_SOFT_TERMS?.trim().toLowerCase() === "on";
}

/** Katlanmis bicimler (foldForMatch: ı->i, ü->u, ö->o, ş->s, ç->c, ğ->g). */
const SOFT_WORDS: ReadonlySet<string> = new Set([
  // kullanim
  "kullanim",
  "kullanimi",
  "kullanima",
  "kullanimlik",
  "kullanmak",
  "kullanmaya",
  "kullanilacak",
  "gunluk",
  // ortam / kisi
  "ofis",
  "ofiste",
  "okul",
  "okula",
  "okulda",
  "ogrenci",
  "ogrenciler",
  "ogrenciye",
  "ev",
  "evde",
  "eve",
  "is",
  "ise",
  "iste",
  "seyahat",
  "seyahatte",
  "tatil",
  "tatilde",
  // amac
  "hediye",
  "hediyelik",
]);

/** Folded Turkce tamlama eki: -i/-u (ı/ü katlanir), -si/-su; "cantasi", "terligi", "ayakkabisi". */
const COMPOUND_SUFFIX = /(?:s?[iu])$/;

export interface SoftTermToken {
  value: string;
}

/**
 * Hangi belirtecler yumusak? `consumed` true olanlar (marka, renk, fiyat, baglac ...) atlanir.
 * Donen dizi `tokens` ile ayni uzunluktadir.
 */
export function softTermMask(
  text: string,
  tokens: readonly SoftTermToken[],
  consumed: readonly boolean[],
): boolean[] {
  const mask = tokens.map(() => false);
  const head = headTypeToken(text);
  if (head === null) return mask;
  const folded = tokens.map((token) => foldForMatch(token.value).replace(/[^a-z0-9]+/g, ""));
  folded.forEach((word, index) => {
    if (consumed[index] || !SOFT_WORDS.has(word) || word === head) return;
    const next = nextOpen(folded, consumed, index);
    // "okul cantasi": tamlama, urun turunun parcasi.
    if (next !== null && folded[next] === head && COMPOUND_SUFFIX.test(head)) return;
    mask[index] = true;
  });
  return mask;
}

function nextOpen(
  words: readonly string[],
  consumed: readonly boolean[],
  from: number,
): number | null {
  for (let i = from + 1; i < words.length; i += 1) {
    if (!consumed[i]) return i;
  }
  return null;
}

/**
 * Konusma fiil kaliplari (plan A2, zayif siniflar): "spor YAPARKEN KULLANABILECEGIM kablosuz kulaklik",
 * "hediye OLARAK ALINABILECEK parfum". Urun basliginda gecmezler; zorunlu slot kalinca sorgu dort
 * gevsetme adimindan da bos ya da 15-20 sn donuyordu (uretim, 9 Ara). Yumusak terim DEGILDIR (siralamada
 * anlami yok): yalniz metin kapisindan cikar. Ayni guvenlik: sorguda bilinen urun turu yoksa hicbir sey
 * cikmaz. "-abilir" BILEREK yok: "katlanabilir", "yikanabilir" gercek niteliktir.
 */
const VERB_FILLER_WORDS: ReadonlySet<string> = new Set([
  "olarak",
  "yaparken",
  "kullanirken",
  "giderken",
  "yapabilecegim",
]);
/** Sifat-fiil (gelecek): kullanabilecegim, alinabilecek, giyebilecegim; zarf-fiil: kosarken, calisirken. */
const VERB_FILLER_SUFFIX =
  /(?:[ae]bilecek(?:im|imiz|in|ler)?|[ae]bilecegi(?:m|miz|n)?|[aeiu]rken)$/;

export function verbFillerMask(
  text: string,
  tokens: readonly SoftTermToken[],
  consumed: readonly boolean[],
): boolean[] {
  const mask = tokens.map(() => false);
  const head = headTypeToken(text);
  if (head === null) return mask;
  tokens.forEach((token, index) => {
    if (consumed[index]) return;
    const word = foldForMatch(token.value).replace(/[^a-z0-9]+/g, "");
    if (word === head || word.length < 6) return;
    if (VERB_FILLER_WORDS.has(word) || VERB_FILLER_SUFFIX.test(word)) mask[index] = true;
  });
  return mask;
}
