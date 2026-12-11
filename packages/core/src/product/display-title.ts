/**
 * Kart gösterim başlığı (karar 0282). Ham katalog başlığı uzun ve pazarlama diliyle dolu olabilir;
 * kartta tek satır görünür. Burada yalnızca GÖSTERİM için deterministik, kategoriden bağımsız,
 * modelsiz bir sadeleştirme yapılır. Veritabanındaki başlık, embedding, sıralama ve eşleştirme
 * verisine dokunulmaz; tam başlık kartta tooltip ve ürün sayfasında kalır.
 *
 * Katmanlar (her biri bir öncekinin üstüne, güvenli değilse bir öncekine döner):
 *  0. Ham başlık.
 *  1. Temizlik: emoji, pazarlama kalıpları, tekrarlar, BÜYÜK HARF, birim ve boşluk biçimi.
 *  2. Kısaltma (yalnız temizlenmiş başlık `DISPLAY_TITLE_BUDGET` karakteri aşıyorsa): sondaki genel
 *     tür sözcükleri, sonra sağdan sola düşük değerli özellik jetonları (bellek/depolama/çözünürlük).
 *     İlk üç jeton ve model kodu gibi harf+rakam jetonları korunur.
 * Aynı kümedeki iki FARKLI ürün aynı kısa başlığa düşerse ikisi de bir önceki katmana döner
 * (`displayTitleMap`): farklı ürünler yanıltıcı biçimde aynı görünmez.
 */

/** Kartta rahatça tek satıra sığan yaklaşık karakter sayısı (311 px sütun, 13 px yazı). */
export const DISPLAY_TITLE_BUDGET = 46;

/**
 * Türkçe harf varyantlarını (i/ı/İ/I, ü/Ü, ö/Ö, ç/Ç, ş/Ş, ğ/Ğ) eşleyen desen: BÜYÜK HARFLİ başlıkta da
 * çalışır (`i` bayrağı İ ile i'yi eşlemez).
 */
function trPattern(source: string): RegExp {
  const map: Record<string, string> = {
    i: "[iıİI]",
    ı: "[iıİI]",
    ü: "[üuÜU]",
    ö: "[öoÖO]",
    ç: "[çcÇC]",
    ş: "[şsŞS]",
    ğ: "[ğgĞG]",
  };
  // Ters eğik çizgiden sonraki karakter (\s, \p{L}) kaçış dizisidir; harf eşlemesine girmez.
  const body = source.replace(/\\.(?:\{[^}]*\})?|./gsu, (token) =>
    token.length === 1 ? (map[token] ?? token) : token,
  );
  return new RegExp(body, "giu");
}

const PROMO_PATTERNS: readonly RegExp[] = [
  "ücretsiz\\s+kargo",
  "kargo\\s+bedava",
  "hızlı\\s+(?:teslimat|gönderim|kargo)",
  "aynı\\s+gün\\s+kargo",
  "(?:ithalatçı|distribütör|türkiye|resmi|üretici)\\s+garantili",
  "[1-5]\\s*yıl\\s+garantili",
  "orijinal\\s+ürün",
  "fırsat\\s+ürünü",
  "süper\\s+fiyat",
  "yeni\\s+sezon",
  "(?<![\\p{L}\\p{N}])stokta(?![\\p{L}\\p{N}])",
].map(trPattern);

/** Köşeli/yuvarlak parantez içinde yalnızca pazarlama sözcüğü varsa parantez bütünüyle atılır. */
const PROMO_BRACKET = trPattern(
  "[(\\[][^)\\]]*?(?:kargo|garanti|indirim|kampanya|fırsat|ücretsiz|hızlı|stok|orijinal|resmi)[^)\\]]*[)\\]]",
);

/** Gösterim kısaltmasında sondan atılabilecek genel tür sözcükleri (kapalı liste). */
const TRAILING_TYPE =
  /\s+(?:gaming\s+laptop|dizüstü\s+bilgisayar|laptop|notebook|cep\s+telefonu|akıllı\s+telefon)\s*$/iu;

const UNIT_CASE: Record<string, string> = {
  gb: "GB",
  tb: "TB",
  mb: "MB",
  ml: "ml",
  cl: "cl",
  cm: "cm",
  mm: "mm",
  kg: "kg",
  mah: "mAh",
  hz: "Hz",
  ghz: "GHz",
  mhz: "MHz",
};

const MEMORY = /^\d+(?:[.,]\d+)?(?:gb|tb)$/iu;
const SPEC_WORD = /^(?:ssd|hdd|ram|nvme|ddr\d?x?|wqxga|wuxga|wxga|fhd|qhd|uhd|fullhd)$/iu;
const SCREEN = /^\d+(?:[.,]\d+)?(?:"|''|inç|inch|in)$/iu;
const RESOLUTION = /^(?:wqxga|wuxga|wxga|fhd|qhd|uhd|fullhd)$/iu;
const MODEL_LIKE = /^(?=[^\s]*\p{L})(?=[^\s]*\d)[\p{L}\d]+(?:[-/][\p{L}\d]+)*$/u;
const GENERIC_BRANDS = new Set([
  "diger",
  "other",
  "generic",
  "markasiz",
  "unbranded",
  "no brand",
  "yok",
]);

/** Küçük harf, aksansız, ı→i: marka/başlık karşılaştırması için. */
function fold(text: string): string {
  return text
    .toLocaleLowerCase("tr-TR")
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .replace(/ı/g, "i");
}

function isShouting(text: string): boolean {
  const letters = [...text].filter((c) => /\p{L}/u.test(c));
  if (letters.length < 8) return false;
  const upper = letters.filter(
    (c) => c === c.toLocaleUpperCase("tr-TR") && c !== c.toLocaleLowerCase("tr-TR"),
  );
  return upper.length / letters.length >= 0.7;
}

function titleCaseToken(token: string): string {
  if (/\d/.test(token)) return token;
  if (token.length <= 3) return token;
  // Noktasız "I" Türkçede ı, yabancı sözcükte i olabilir (KIRMIZI / SIYAH); belirsizse dokunma.
  if (/I/.test(token.slice(1))) return token;
  const lower = token.toLocaleLowerCase("tr-TR");
  const first = lower.charAt(0).toLocaleUpperCase("tr-TR");
  return first + lower.slice(1);
}

/** Katman 1: güvenli temizlik. Anlam taşıyan hiçbir jeton atılmaz. */
export function cleanProductTitle(raw: string): string {
  let text = raw.normalize("NFC").replace(/\p{Extended_Pictographic}/gu, " ");
  text = text.replace(PROMO_BRACKET, " ");
  for (const pattern of PROMO_PATTERNS) text = text.replace(pattern, " ");
  text = text.replace(/\s+/g, " ").trim();
  if (isShouting(text)) {
    text = text
      .split(" ")
      .map((token) => (/[a-zçğıöşü]/u.test(token) ? token : titleCaseToken(token)))
      .join(" ");
  }
  // "32 GB" -> "32GB"; birim yazımı tutarlı.
  text = text.replace(
    /(\d+(?:[.,]\d+)?)\s*(gb|tb|mb|ml|cl|cm|mm|kg|mah|ghz|mhz|hz)(?![\p{L}\p{N}])/giu,
    (_m, n: string, u: string) => {
      return `${n}${UNIT_CASE[u.toLowerCase()] ?? u}`;
    },
  );
  // "RTX5070" -> "RTX 5070"
  text = text.replace(/(?<![\p{L}\p{N}])(RTX|GTX|RX|GT)(\d{3,4}\b)/gu, "$1 $2");
  // Arda arda tekrar eden aynı jeton ("HP HP", "Pro Pro").
  const out: string[] = [];
  for (const token of text.split(" ")) {
    const prev = out.at(-1);
    if (prev !== undefined && fold(prev) === fold(token)) continue;
    out.push(token);
  }
  return out
    .join(" ")
    .replace(/^[\s\-–—|,/·:;]+|[\s\-–—|,/·:;]+$/gu, "")
    .replace(/\s{2,}/g, " ");
}

function isDroppable(token: string): boolean {
  if (MEMORY.test(token) || SPEC_WORD.test(token) || SCREEN.test(token)) return true;
  return false;
}

/** Katman 2: bütçeyi aşan temizlenmiş başlıktan düşük değerli jetonları sağdan sola atar. */
export function shortenProductTitle(
  cleaned: string,
  budget: number = DISPLAY_TITLE_BUDGET,
): string {
  if (cleaned.length <= budget) return cleaned;
  let text = cleaned;
  while (TRAILING_TYPE.test(text) && text.length > budget) {
    text = text.replace(TRAILING_TYPE, "");
  }
  if (text.length <= budget) return text;
  const tokens = text.split(" ");
  const keep = tokens.map(() => true);
  for (let i = tokens.length - 1; i >= 3 && lengthOf(tokens, keep) > budget; i--) {
    const token = tokens[i] as string;
    if (MODEL_LIKE.test(token) && !isDroppable(token)) continue;
    if (!isDroppable(token)) continue;
    keep[i] = false;
    // "16 WQXGA": çözünürlükten hemen önceki yalın sayı ekran boyutudur; birlikte gider.
    const before = tokens[i - 1];
    if (
      RESOLUTION.test(token) &&
      i - 1 >= 3 &&
      before !== undefined &&
      /^\d+(?:[.,]\d+)?$/.test(before)
    ) {
      keep[i - 1] = false;
    }
  }
  return tokens.filter((_t, i) => keep[i]).join(" ");
}

function lengthOf(tokens: readonly string[], keep: readonly boolean[]): number {
  return tokens.filter((_t, i) => keep[i]).join(" ").length;
}

function withBrand(title: string, brand: string | null | undefined): string {
  const name = brand?.trim();
  if (!name || GENERIC_BRANDS.has(fold(name))) return title;
  return fold(title).includes(fold(name)) ? title : `${name} ${title}`;
}

export interface DisplayTitleLevels {
  /** Katman 2 (kısa), katman 1 (temiz), katman 0 (ham) sırasıyla. */
  short: string;
  clean: string;
  raw: string;
}

export function displayTitleLevels(raw: string, brand?: string | null): DisplayTitleLevels {
  const trimmed = raw.replace(/\s+/g, " ").trim();
  const cleaned = cleanProductTitle(trimmed);
  // Temizlik başlığı boşaltır ya da tek jetona indirirse güvenli değildir: ham başlığa dön.
  if (!cleaned.includes(" ")) {
    return { short: trimmed, clean: trimmed, raw: trimmed };
  }
  const clean = withBrand(cleaned, brand);
  const short = withBrand(shortenProductTitle(cleaned), brand);
  return { short, clean, raw: trimmed };
}

/** Tek ürün için gösterim başlığı (küme çakışma koruması yok; kümeler için `displayTitleMap`). */
export function toDisplayTitle(raw: string, brand?: string | null): string {
  return displayTitleLevels(raw, brand).short;
}

/**
 * Bir kümedeki ürünler için gösterim başlıkları. İki farklı ürünün kısa başlığı aynıysa
 * (ör. yalnızca bellek farkı atılmışsa) ikisi de temiz katmana, o da çakışıyorsa ham başlığa döner.
 */
export function displayTitleMap(
  items: readonly { productId: number; title: string; brandName?: string | null }[],
): Map<number, string> {
  const levels = new Map<number, DisplayTitleLevels>();
  for (const item of items)
    levels.set(item.productId, displayTitleLevels(item.title, item.brandName));
  const result = new Map<number, string>();
  const pick = (level: "short" | "clean" | "raw", ids: number[]) => {
    const groups = new Map<string, number[]>();
    for (const id of ids) {
      const key = fold((levels.get(id) as DisplayTitleLevels)[level]);
      groups.set(key, [...(groups.get(key) ?? []), id]);
    }
    for (const group of groups.values()) {
      if (group.length === 1 || level === "raw") {
        for (const id of group) result.set(id, (levels.get(id) as DisplayTitleLevels)[level]);
      } else {
        pick(level === "short" ? "clean" : "raw", group);
      }
    }
  };
  pick("short", [...levels.keys()]);
  return result;
}
