/**
 * Karar 0374: beklerken gösterilen geçici başlangıç cümlesi. Yorumlayıcı çağrısının `opening` alanıdır (ek çağrı
 * yok). Kullanıcının söylediğini tekrar edebilir; sonuç, kaynak, fiyat, marka ya da model İDDİA EDEMEZ. Denetimden
 * geçmeyen cümle gösterilmez.
 */

export const OPENING_MAX_CHARS = 200;
// İstem 8-20 ister; kısa ama doğru bir cümle atılmaz.
const MIN_WORDS = 6;
const MAX_WORDS = 20;

export const OPENING_INSTRUCTIONS = [
  'opening: yalnız action="search" iken doldur, aksi halde null. Kullanıcının isteğini kendi sözleriyle yeniden söyleyen, samimi, TEK bir Türkçe cümle (8-20 kelime), nokta ile biter; örnek: "3000 TL bütçene uygun siyah kaban seçeneklerini senin için araştırıyorum."',
  "opening yalnız kullanıcının söylediği sayı, bütçe, marka, model ve ölçütleri tekrar edebilir. Sonuç ya da bulunurluk iddiası (buldum, listeliyorum, sıraladım, stokta, var), arama kaynağı ya da yöntemi (internet, katalog, mağaza, site) ve soru YAZMA.",
  'opening süren işi anlatan bir fiille biter ("araştırıyorum" ya da "bakıyorum"); takip mesajında da "listeliyorum", "sıralıyorum", "gösteriyorum" KULLANMA.',
  "Bu kurallar yalnız opening içindir: message, question ve intent alanlarını opening yokmuş gibi yaz.",
  'opening içinde "daha uygun fiyatlı" de; "ucuz" yalnız kullanıcı kendisi yazdıysa geçebilir.',
].join("\n");

export function withOpening<T extends object>(schema: T): T {
  const copy = structuredClone(schema) as {
    required?: string[];
    properties?: Record<string, unknown>;
  };
  if (copy.properties) {
    copy.properties.opening = { type: ["string", "null"], maxLength: OPENING_MAX_CHARS };
    copy.required = [...(copy.required ?? []), "opening"];
  }
  return copy as T;
}

export function parseOpening(raw: unknown): string | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const value = (raw as { opening?: unknown }).opening;
  if (typeof value !== "string") return undefined;
  const text = value.replace(/\s+/g, " ").trim();
  return text && text.length <= OPENING_MAX_CHARS ? text : undefined;
}

const lower = (text: string) => text.toLocaleLowerCase("tr-TR");

const BANNED_RE = /sat[ıi]n\s+al|dupe/u;
/** Sonuç ya da bulunurluk iddiası. */
const CLAIM_RE =
  /(?<!\p{L})(?:buldu\p{L}*|bulund\p{L}*|listel\p{L}*|s[ıi]ralad\p{L}*|s[ıi]ral[ıi]yor\p{L}*|se[cç]tim|se[cç]tik|haz[ıi]rlad\p{L}*|g[öo]steriyor\p{L}*|sunuyor\p{L}*|stok\p{L}*|mevcut|var)(?!\p{L})/u;
/** Kaynak ya da yöntem: henüz seçilmemiştir. Kullanıcı kendisi yazdıysa tekrar serbesttir. */
const SOURCES = [
  /internet/u,
  /katalo[gğ]/u,
  /ma[gğ]aza/u,
  /ikinci\s+el/u,
  /google/u,
  /site\p{L}*de/u,
];
const COMPARE_ASKED_RE =
  /kar[sş][ıi]la[sş]t|hangisi|aras[ıi]nda|fark|\bvs\b|(?<!\p{L})m[ıiuü](?!\p{L}).*(?<!\p{L})m[ıiuü](?!\p{L})/u;

/** "3000", "3.000", "3 bin" aynı sayıdır. */
function numbersOf(text: string): number[] {
  const out: number[] = [];
  for (const match of lower(text).matchAll(/(\d+(?:\.\d{3})*(?:,\d+)?)(\s*bin(?!\p{L}))?/gu)) {
    const value = Number((match[1] ?? "").replace(/\./g, "").replace(",", "."));
    if (Number.isFinite(value)) out.push(match[2] ? value * 1000 : value);
  }
  return out;
}

export interface OpeningEvidence {
  /** Bu sohbette kullanıcının yazdıkları. */
  userTexts: readonly string[];
  /** Saklı niyetin fiyat sınırları (TL). */
  numbers?: readonly (number | null | undefined)[];
}

export function validateOpening(raw: string | undefined, evidence: OpeningEvidence): string | null {
  const text = parseOpening({ opening: raw });
  if (!text) return null;
  const words = text.split(" ");
  if (words.length < MIN_WORDS || words.length > MAX_WORDS) return null;
  // Tek cümle, soru değil: cümle sonu yalnız en sonda.
  if (!/[.…]$/.test(text) || text.includes("?") || /[.!?…]\s/.test(text)) return null;

  const said = lower(evidence.userTexts.join(" \n "));
  const value = lower(text);
  if (BANNED_RE.test(value) || CLAIM_RE.test(value)) return null;
  if (value.includes("ucuz") && !said.includes("ucuz")) return null;
  if (SOURCES.some((source) => source.test(value) && !source.test(said))) return null;
  if (/kar[sş][ıi]la[sş]t/u.test(value) && !COMPARE_ASKED_RE.test(said)) return null;

  const known = new Set<number>(evidence.userTexts.flatMap(numbersOf));
  for (const number of evidence.numbers ?? []) if (typeof number === "number") known.add(number);
  if (numbersOf(text).some((number) => !known.has(number))) return null;

  // Cümle içinde büyük harfle başlayan sözcük (marka, model, ALL CAPS) kullanıcıdan gelmelidir.
  const invented = words.slice(1).some((word) => {
    const stem = word.split(/['’]/)[0]?.replace(/[^\p{L}\d]/gu, "") ?? "";
    if (!/^\p{Lu}/u.test(stem) || stem === "TL") return false;
    return !said.includes(lower(stem));
  });
  return invented ? null : text;
}
