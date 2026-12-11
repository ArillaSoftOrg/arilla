/**
 * Karşılaştırma tablosu için birim ve özellik adı birliği (saf). Dönüştürülen değerde asıl yazım
 * parantezde kalır: kaynakta ne yazdığı görünür.
 */
const CONVERSIONS: readonly [RegExp, number, string][] = [
  [/(\d+(?:[.,]\d+)?)\s*(?:lbs?|pounds?)(?![\p{L}])/iu, 0.45359237, "kg"],
  [/(\d+(?:[.,]\d+)?)\s*fl\.?\s*oz(?![\p{L}])/iu, 29.5735, "ml"],
  [/(\d+(?:[.,]\d+)?)\s*(?:oz|ounces?)(?![\p{L}])/iu, 28.349523, "g"],
  [/(\d+(?:[.,]\d+)?)\s*(?:gal|gallons?)(?![\p{L}])/iu, 3.785412, "L"],
];

const number = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2, useGrouping: false });

/** İngilizce birim sözcükleri Türkçeye. */
const WORDS: readonly [RegExp, string][] = [
  [/(\d)\s*air[\s-]?watts?(?![\p{L}])/giu, "$1 AW"],
  [/(?<![\p{L}])up to\s+/giu, "en fazla "],
  [/(\d)\s*(?:litres?|liters?)(?![\p{L}])/giu, "$1 L"],
  [/(\d)\s*(?:minutes?|mins?|min\.)(?![\p{L}])/giu, "$1 dakika"],
  [/(\d)\s*(?:hours?|hrs?)(?![\p{L}])/giu, "$1 saat"],
  [/(\d)\s*(?:days?)(?![\p{L}])/giu, "$1 gün"],
  [/(\d(?:[.,]\d+)?)\s*(?:inches|inch|”|″|")(?![\p{L}])/giu, "$1 inç"],
];

/** Türkçede ondalık virgüldür. Yalnız ölçü biriminden önce; sürüm numarasına ("5.3") dokunulmaz. */
const DECIMAL =
  /(\d)\.(\d{1,2})(?=\s*(?:kg|g|L|ml|inç|cm|mm|m|saat|dakika|GHz|W|dB(?:A|\(A\))?|AW|%|MP|lbs?|oz)(?![\p{L}]))/gu;

export function normalizeValue(value: string): string {
  let tidy = value
    // "4,000 mAh" ve "4.000 mAh" binlik ayraçtır; "1,5 L" ondalıktır (üç basamak değil).
    .replace(/(\d)[.,](\d{3})(?!\d)(?=\s*(?:mah|wh|pa|rpm|nit|ppi|dpi)(?![\p{L}]))/giu, "$1$2")
    .replace(/(\d)(?=(?:AW|mAh|Wh|kg|ml|L|dB|Hz|GB|TB|MP|nm)(?![\p{L}]))/gu, "$1 ");
  for (const [pattern, text] of WORDS) tidy = tidy.replace(pattern, text);
  tidy = tidy
    .replace(DECIMAL, "$1,$2")
    // Metrik karşılığı zaten yazan değerde parantezdeki emperyal tekrar kalkar.
    .replace(/((?:kg|g|L|ml)(?![\p{L}]).*?)\s*\([^()]*(?:lbs?|oz|gal)[^()]*\)/u, "$1")
    .trim();
  for (const [pattern, factor, unit] of CONVERSIONS) {
    const match = pattern.exec(tidy);
    if (!match?.[1]) continue;
    // Kaynak zaten metrik karşılığını veriyorsa dokunulmaz.
    if (new RegExp(`\\d\\s*${unit}(?![\\p{L}])`, "iu").test(tidy)) return tidy;
    const converted = Number(match[1].replace(",", ".")) * factor;
    return `${number.format(converted)} ${unit} (${tidy})`;
  }
  return tidy;
}

// Aksansız biçime uygulanır; sonuç satır adıdır.
const SYNONYMS: readonly [RegExp, string][] = [
  [/^(?:agirlik(?: ve ergonomi)?|weight)$/u, "ağırlık"],
  [
    /^(?:(?:maksimum |en yuksek )?(?:ses|gurultu)(?: seviyesi| duzeyi)?|noise(?: level)?)$/u,
    "ses seviyesi",
  ],
  [/^(?:(?:pil|batarya) (?:omru|suresi)|calisma suresi|run ?time|battery life)$/u, "pil ömrü"],
  [
    /^(?:toz haznesi(?: kapasitesi| hacmi)?|hazne (?:kapasitesi|hacmi)|(?:dust )?bin (?:capacity|size))$/u,
    "toz haznesi kapasitesi",
  ],
  [/^(?:suction(?: power)?|emis gucu)$/u, "emiş gücü"],
  [/^(?:screen size|display size|ekran boyutu)$/u, "ekran boyutu"],
  [/^ram.*$|^bellek.*ram.*$/u, "ram"],
  [/batarya|battery/gu, "pil"],
];

export const foldAttribute = (text: string): string =>
  text.toLocaleLowerCase("tr").normalize("NFD").replace(/\p{M}/gu, "").replaceAll("ı", "i");

/** Aynı özelliğin farklı yazımları tek satırda toplanır. */
export function attributeKey(attribute: string): string {
  const key = attribute.toLocaleLowerCase("tr").replace(/\s+/g, " ").trim();
  const plain = foldAttribute(key);
  for (const [pattern, name] of SYNONYMS) {
    if (plain.search(pattern) >= 0) return plain.replace(pattern, name);
  }
  return key;
}
