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

export function normalizeValue(value: string): string {
  const tidy = value
    // "4,000 mAh" ve "4.000 mAh" binlik ayraçtır; "1,5 L" ondalıktır (üç basamak değil).
    .replace(/(\d)[.,](\d{3})(?!\d)(?=\s*(?:mah|wh|pa|rpm|nit|ppi|dpi)(?![\p{L}]))/giu, "$1$2")
    .replace(/(\d)(?=(?:AW|mAh|Wh|kg|ml|Hz|GB|TB|MP|nm)(?![\p{L}]))/gu, "$1 ")
    .replace(/(\d(?:[.,]\d+)?)\s*(?:inches|inch|”|″|")(?![\p{L}])/giu, "$1 inç")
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

const SYNONYMS: readonly [RegExp, string][] = [
  [/batarya|battery/gu, "pil"],
  [/(?<!\p{L})omru(?!\p{L})/gu, "ömrü"],
  [/^weight$|^agirlik$/u, "ağırlık"],
  [/^screen size$|^display size$/u, "ekran boyutu"],
  [/^suction power$|^emis gucu$/u, "emiş gücü"],
  [/^ram.*$|^bellek.*ram.*$/u, "ram"],
];

/** Aynı özelliğin farklı yazımları tek satırda toplanır. */
export function attributeKey(attribute: string): string {
  let key = attribute.toLocaleLowerCase("tr").replace(/\s+/g, " ").trim();
  const plain = key.normalize("NFD").replace(/\p{M}/gu, "").replaceAll("ı", "i");
  for (const [pattern, name] of SYNONYMS) {
    if (pattern.test(plain)) {
      key = plain.replace(pattern, name);
      break;
    }
  }
  return key;
}
