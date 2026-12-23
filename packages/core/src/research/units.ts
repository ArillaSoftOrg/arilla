/**
 * Karşılaştırma tablosu için birim ve özellik adı birliği (saf). Dönüştürülen değerde asıl yazım
 * parantezde kalır: kaynakta ne yazdığı görünür.
 */
const CONVERSIONS: readonly [RegExp, number, string][] = [
  [/(\d+(?:[.,]\d+)?)\s*(?:lbs?|pounds?)(?![\p{L}])/iu, 0.45359237, "kg"],
  [/(\d+(?:[.,]\d+)?)\s*fl\.?\s*oz(?![\p{L}])/iu, 29.5735, "ml"],
  [/(\d+(?:[.,]\d+)?)\s*(?:oz|ounces?)(?![\p{L}])/iu, 28.349523, "g"],
  [/(\d+(?:[.,]\d+)?)\s*(?:gal|gallons?)(?![\p{L}])/iu, 3.785412, "L"],
  [/(\d+(?:[.,]\d+)?)\s*(?:qt|quarts?)(?![\p{L}])/iu, 0.946353, "L"],
];

const number = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2, useGrouping: false });

/** İngilizce birim sözcükleri Türkçeye. */
const WORDS: readonly [RegExp, string][] = [
  [/(\d)\s*air[\s-]?watts?(?![\p{L}])/giu, "$1 AW"],
  [/(?<![\p{L}])up to\s+/giu, "en fazla "],
  [/(\d)\s*(?:litres?|liters?)(?![\p{L}])/giu, "$1 L"],
  [/(\d)\s*(?:minutes?|mins?|min\.|dk\.?)(?![\p{L}])/giu, "$1 dakika"],
  [/(\d)\s*lt?(?![\p{L}])/giu, "$1 L"],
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
    .replace(/((?:kg|g|L|ml)(?![\p{L}]).*?)\s*\([^()]*(?:lbs?|oz|gal|qt)[^()]*\)/u, "$1")
    .trim();
  for (const [pattern, factor, unit] of CONVERSIONS) {
    const match = pattern.exec(tidy);
    if (!match?.[1]) continue;
    // Kaynak zaten metrik karşılığını veriyorsa dokunulmaz.
    if (new RegExp(`\\d\\s*${unit}(?![\\p{L}])`, "iu").test(tidy)) return tidy;
    const converted = Number(match[1].replace(",", ".")) * factor;
    // Koşul açıklaması ("(ABD sürümü)") parantez içine gömülmez; asıl birim ayrı durur.
    const at = tidy.indexOf(" (", match.index);
    const [source, condition] = at < 0 ? [tidy, ""] : [tidy.slice(0, at), tidy.slice(at)];
    return `${number.format(converted)} ${unit} (${source})${condition}`;
  }
  return tidy;
}

/** Birim → büyüklük ve ortak ölçeğe çarpan. Farklı büyüklükler birbiriyle karşılaştırılmaz. */
const UNITS: Record<string, readonly [string, number]> = {
  saat: ["süre", 60],
  dakika: ["süre", 1],
  saniye: ["süre", 1 / 60],
  sn: ["süre", 1 / 60],
  kg: ["kütle", 1000],
  g: ["kütle", 1],
  l: ["hacim", 1000],
  ml: ["hacim", 1],
  m: ["uzunluk", 100],
  cm: ["uzunluk", 1],
  mm: ["uzunluk", 0.1],
  inç: ["uzunluk", 2.54],
  aw: ["AW", 1],
  kpa: ["Pa", 1000],
  pa: ["Pa", 1],
  kw: ["W", 1000],
  w: ["W", 1],
  watt: ["W", 1],
  kwh: ["Wh", 1000],
  wh: ["Wh", 1],
  mah: ["mAh", 1],
  ah: ["mAh", 1000],
  tb: ["GB", 1024],
  gb: ["GB", 1],
  ghz: ["Hz", 1e9],
  mhz: ["Hz", 1e6],
  hz: ["Hz", 1],
  db: ["dB", 1],
  dba: ["dB", 1],
  mp: ["MP", 1],
  nit: ["nit", 1],
  rpm: ["rpm", 1],
  "%": ["%", 1],
};

export interface Measure {
  /** Büyüklük; birimi bilinmeyen sayıda boş. */
  kind: string;
  amount: number;
}

/** Değerin ilk ölçüsü; sayı taşımayan değerde `null`. */
export function measure(value: string): Measure | null {
  const text = normalizeValue(value).replace(/%\s*(\d+(?:[.,]\d+)?)/gu, "$1 %");
  let bare: Measure | null = null;
  for (const [, digits, unit] of text.matchAll(/(\d+(?:[.,]\d+)?)\s*(%|\p{L}+)?/gu)) {
    const amount = Number((digits as string).replace(",", "."));
    const known = UNITS[(unit ?? "").toLocaleLowerCase("en")];
    if (known) return { kind: known[0], amount: amount * known[1] };
    bare ??= { kind: "", amount };
  }
  return bare;
}

const CHARGE =
  /şarj (?:süresi|olma|olur|edilme)|(?:saat|dakika|dk|saatte|dakikada)(?:lik)? (?:tam )?(?:şarj(?!l)|dolum)|dolum süresi|charg(?:e|ing) time|to (?:fully )?(?:re)?charge|(?:re)?charges? in|recharg/iu;
const RUNTIME = /çalışma süresi|kullanım süresi|run ?time|battery life/iu;
const CONSUMPTION = /tüketim|tüketir|consum/iu;

/**
 * Model aynı birimdeki farklı büyüklükleri karıştırabilir (3 saat şarj ≠ 3 saat çalışma). Alıntının
 * değeri taşıyan parçası başka büyüklüğü adlandırıyorsa özellik adı alıntıya uydurulur.
 */
export function measuredAttribute(attribute: string, value: string, quote: string): string {
  const found = measure(value);
  const number = /\d+(?:[.,]\d+)?/u.exec(value)?.[0];
  if (!found || !number) return attribute;
  const part = quote.split(/[;|]|,(?!\d)| ve | and /u).find((p) => p.includes(number)) ?? quote;
  if (found.kind === "süre") {
    if (CHARGE.test(part)) return /şarj|dolum|charg/iu.test(attribute) ? attribute : "şarj süresi";
    if (/şarj süresi|dolum/iu.test(attribute) && RUNTIME.test(part)) return "pil ömrü";
  }
  if ((found.kind === "W" || found.kind === "Wh") && CONSUMPTION.test(part)) {
    return CONSUMPTION.test(attribute) ? attribute : "enerji tüketimi";
  }
  return attribute;
}

// Aksansız biçime uygulanır; sonuç satır adıdır.
const SYNONYMS: readonly [RegExp, string][] = [
  [/^(?:agirlik(?: ve ergonomi)?|weight)$/u, "ağırlık"],
  [
    /^(?:(?:maksimum |en yuksek )?(?:ses|gurultu)(?: seviyesi| duzeyi)?|noise(?: level)?)$/u,
    "ses seviyesi",
  ],
  [
    /^(?:(?:pil|batarya) (?:omru|suresi)|(?:(?:pil|batarya) )?(?:calisma|kullanim) suresi|run ?time|battery life)$/u,
    "pil ömrü",
  ],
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
  const key = attribute
    .toLocaleLowerCase("tr")
    .replace(/\s+/g, " ")
    .trim()
    // "emiş gücü performansı" ile "emiş gücü" aynı satırdır (eski kayıtta ı harfi i olabilir).
    .replace(/(?<=.) (?:performans[ıi]|değeri|bilgisi)$/u, "");
  const plain = foldAttribute(key);
  for (const [pattern, name] of SYNONYMS) {
    if (plain.search(pattern) >= 0) return plain.replace(pattern, name);
  }
  return key;
}
