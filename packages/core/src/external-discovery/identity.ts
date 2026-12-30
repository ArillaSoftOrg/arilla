/**
 * Katalogda ürün KİMLİĞİ eşleşmesi (karar 0356). Saf: DB, ağ, model, ortam, saat yok.
 *
 * Neden ayrı: arama motorunun `match.tier = exact` değeri metin eşleşmesidir ("klavye" sorgusunda her klavye
 * `exact`). Kullanıcı belirli bir ürün istediğinde (fotoğraftaki model, yazdığı model kodu, yapıştırdığı link)
 * katalogdaki BENZER ürünler başarı sayılmaz: başarı, istenen kimliğin katalogda bulunmasıdır. Bu modül yalnız
 * o soruya cevap verir ve kategoriye özel kural içermez:
 *
 * - İstenen kimlik: fotoğrafta güvenle okunan marka+model (`exactQuery`, karar 0340), metinde marka/model kodu
 *   ("k380", "s24", "17e": harf ve rakam karışık sözcük), linkte çözümlenmiş kaynak başlığı ve barkod.
 * - Her katalog ürünü tek bir hükme bağlanır: `exact`, `other_color`, `variant_conflict`, `accessory`, `similar`,
 *   `unrelated`. Varyant (model numarası, hat, kapasite, hacim, renk) için harici ürünlerde kullanılan AYNI
 *   denetim çalışır (`live-variant.ts`); aksesuar/parça için AYNI başlık uygunluğu (`live-title-fit.ts`).
 * - Barkod her iki tarafta varsa belirleyicidir (eşitse aynı ürün, farklıysa başka ürün).
 */
import { isPartOrAccessory } from "../chat/accessory.ts";
import { assessTitleFit } from "../web-search/live-title-fit.ts";
import { compareLiveVariant, extractLiveVariant } from "../web-search/live-variant.ts";
import { asciiFold } from "../web-search/query.ts";

export type IdentityOrigin = "photo" | "text" | "link";

export interface WantedIdentity {
  origin: IdentityOrigin;
  /** Başlıkta TAMAMI bulunması gereken katlanmış çekirdek sözcükler (marka-model-hat). */
  words: readonly string[];
  /** Varyant ve aksesuar denetimi için kimliğin metin hâli. */
  text: string;
  brand: string | null;
  /** GTIN-14'e eşitlenmiş barkod; yoksa `null`. */
  gtin: string | null;
}

export type ItemIdentity =
  | "exact"
  | "other_color"
  | "variant_conflict"
  | "accessory"
  | "similar"
  | "unrelated";

export interface IdentityItem {
  title: string;
  brandName?: string | null;
  gtin?: string | null;
}

export type IdentityKind =
  | "exact"
  | "other_color"
  | "variant_conflict_only"
  | "similar_only"
  | "accessory_only"
  | "none";

export interface IdentityAssessment {
  kind: IdentityKind;
  /** Kimlik katalogda bulundu mu (aynı model, renk farkı olsa da). Benzer ürünler bunu DOĞRULAMAZ. */
  found: boolean;
  counts: {
    total: number;
    exact: number;
    otherColor: number;
    variantConflict: number;
    accessory: number;
    similar: number;
    unrelated: number;
  };
}

/**
 * Katlanmış sözcükler (ş/ı/ç/ğ/ö/ü -> ASCII; kesme sonrası iki haneli yıl atılır). `chat/image-identity.ts`
 * `identityWords` bunu YAPMAZ ("kişilik" -> "ki","ilik"; "Şeffaf" -> "effaf"), bu yüzden burada kullanılmaz.
 */
function tokenize(text: string): string[] {
  return asciiFold(text.replace(/['’]\d{2}\b/g, " "))
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/** Marka-model kimliği taşımayan (ölçü, adet, çözünürlük) sözcükler. */
const MEASURE =
  /^\d+(?:[.,]\d+)?(?:gb|tb|mb|ml|lt|l|kg|gr|g|mm|cm|m|w|v|hz|mah|ah|inc|inch|k|adet|li|lu|lik|luk)$/;
/** Ebat/ölçü kalıbı ("55r16", "2x4"): rakam-tek harf-rakam; model kimliği değil. */
const DIMENSION = /^\d+[a-z]\d+$/;
const QUANTITY_WORDS = new Set([
  "adet",
  "paket",
  "parca",
  "parcali",
  "kisilik",
  "katli",
  "li",
  "lu",
  "metre",
  "litre",
  "kg",
  "gr",
  "gram",
  "cm",
  "mm",
  "inc",
  "inch",
  "gb",
  "tb",
  "mb",
  "ml",
  "lt",
  "l",
  "w",
  "v",
  "hz",
  "mah",
  "ah",
  "watt",
  "volt",
  "tl",
  "lira",
  "bin",
]);
/** Model hattı sözcükleri (`live-variant.ts` `TIER_RE` ile aynı küme). */
const TIER_WORDS = new Set([
  "pro",
  "max",
  "plus",
  "ultra",
  "mini",
  "air",
  "fe",
  "lite",
  "se",
  "edge",
  "neo",
  "turbo",
]);

const hasLetter = (w: string) => /[a-z]/.test(w);
const hasDigit = (w: string) => /\d/.test(w);

/**
 * Metindeki model işaretleri: harf+rakam karışık sözcükler ("k380", "s24", "17e") ve - yalnız marka biliniyorsa -
 * harf sözcüğünün hemen ardındaki sade sayı ("iphone 15"; öndeki sözcükle birlikte döner). Ölçü/adet/ebat
 * sözcükleri ("256gb", "55 inç", "2 kişilik", "205/55r16") model sayılmaz.
 */
export function modelTokens(text: string, brandKnown: boolean): string[] {
  const tokens = tokenize(text);
  const out: string[] = [];
  tokens.forEach((token, i) => {
    if (hasLetter(token) && hasDigit(token)) {
      if (
        token.length >= 2 &&
        token.length <= 16 &&
        !MEASURE.test(token) &&
        !DIMENSION.test(token)
      ) {
        out.push(token);
      }
      return;
    }
    if (!brandKnown || !/^\d{1,4}$/.test(token)) return;
    const prev = tokens[i - 1];
    const next = tokens[i + 1];
    if (prev === undefined || !hasLetter(prev) || hasDigit(prev) || QUANTITY_WORDS.has(prev))
      return;
    if (next !== undefined && QUANTITY_WORDS.has(next)) return;
    // Sade sayı tek başına kimlik değildir ("13"): öndeki sözcükle birlikte ("iphone 15") kimlik olur.
    out.push(prev, token);
  });
  return out;
}

/** Renk sözcükleri kimlik çekirdeğine girmez: renk bir VARYANTtır (`compareLiveVariant` ayrıca denetler). */
function withoutColors(words: readonly string[], text: string): string[] {
  const colorTokens = new Set(extractLiveVariant(text).colors.flatMap((c) => c.split(" ")));
  return words.filter((w) => !colorTokens.has(w));
}

function coreWords(text: string, brand: string | null): string[] {
  const models = modelTokens(text, brand !== null);
  if (models.length === 0) return [];
  const tiers = tokenize(text).filter((w) => TIER_WORDS.has(w));
  return [...new Set([...models, ...tiers])];
}

/** Barkodlar GTIN-14'e eşitlenir (EAN-13/UPC-12 başına sıfır; karar 0035). */
function normalizeGtin(value: string | null | undefined): string | null {
  const digits = value?.replace(/\D/g, "") ?? "";
  return digits === "" ? null : digits.padStart(14, "0");
}

export type WantedIdentityInput =
  /** Fotoğraf: modelin yüksek güvenle okuduğu marka+model (`exactQuery`); yoksa kimlik yoktur. */
  | { origin: "photo"; exactQuery: string | null | undefined; brand?: string | null }
  /** Metin: kullanıcının sorgusu; kimlik yalnız model işareti varsa vardır. */
  | { origin: "text"; query: string; brand?: string | null }
  /** Link: çözümlenmiş kaynak ürünün başlığı, markası ve varsa barkodu. */
  | {
      origin: "link";
      title: string | null | undefined;
      brand?: string | null;
      gtin?: string | null;
    };

/** İstenen bir kimlik yoksa (`null`) genel bir ürün istenmiştir: katalogdaki benzerleri yeterli sayılabilir. */
export function deriveWantedIdentity(input: WantedIdentityInput): WantedIdentity | null {
  const brand = input.brand?.trim() ? input.brand.trim() : null;
  if (input.origin === "photo") {
    const text = input.exactQuery?.trim() ?? "";
    const words = withoutColors(tokenize(text), text);
    if (words.length < 2) return null;
    return { origin: "photo", words, text, brand, gtin: null };
  }
  if (input.origin === "text") {
    const words = coreWords(input.query, brand);
    if (words.length === 0) return null;
    return { origin: "text", words, text: input.query, brand, gtin: null };
  }
  const title = input.title?.trim() ?? "";
  const gtin = normalizeGtin(input.gtin);
  const words = coreWords(title, brand);
  if (words.length === 0 && gtin === null) return null;
  return { origin: "link", words, text: title, brand, gtin };
}

const brandOverlap = (brand: string, item: IdentityItem): boolean => {
  const have = new Set([...tokenize(item.title), ...tokenize(item.brandName ?? "")]);
  const wanted = tokenize(brand);
  return wanted.length > 0 && wanted.every((w) => have.has(w));
};

/** Paket/hediye işareti: "... + Kılıf Hediyeli" başlığında asıl ürün satılandır, aksesuar değil. */
const BUNDLE_MARKER = /(?:\+|hediye|\bwith\b|\bset\b|birlikte)/;

/** Tek ürünün istenen kimliğe göre hükmü. */
export function judgeItemIdentity(wanted: WantedIdentity, item: IdentityItem): ItemIdentity {
  const itemGtin = normalizeGtin(item.gtin);
  if (wanted.gtin !== null && itemGtin !== null) {
    return wanted.gtin === itemGtin ? "exact" : "unrelated";
  }
  const have = new Set(tokenize(`${item.title} ${item.brandName ?? ""}`));
  const present = wanted.words.filter((w) => have.has(w));
  const all = wanted.words.length > 0 && present.length === wanted.words.length;
  // Marka: belirtilen marka başlıkta/ürün markasında geçiyor ya da ürünün markası istenen kimliğin içinde geçiyor.
  const itemBrand = tokenize(item.brandName ?? "");
  const brandHit =
    (wanted.brand !== null && brandOverlap(wanted.brand, item)) ||
    (itemBrand.length > 0 && itemBrand.every((w) => wanted.words.includes(w)));
  if (!all) {
    const coverage = wanted.words.length === 0 ? 0 : present.length / wanted.words.length;
    return coverage >= 0.5 || brandHit ? "similar" : "unrelated";
  }
  // Marka belirtilmiş ve ürünün markası farklıysa aynı model kodu başka üründür.
  if (wanted.brand !== null && item.brandName && !brandHit) return "similar";
  const fit = assessTitleFit(wanted.text, item.title);
  if (fit.partOrAccessory) return "accessory";
  // Kural motoru asıl adı ("için"/"+" öncesi) okur; "X için ... Kılıf" başlığında asıl ad X'tir. Kimlik kararında
  // başlığın TAMAMI okunur; paket/hediye işareti varsa ürün asıl üründür.
  const folded = asciiFold(item.title).toLowerCase();
  if (!BUNDLE_MARKER.test(folded) && isPartOrAccessory(wanted.text, item.title)) return "accessory";
  const verdict = compareLiveVariant(
    extractLiveVariant(wanted.text),
    extractLiveVariant(item.title),
  );
  if (verdict.verdict === "excluded") return "variant_conflict";
  if (verdict.verdict === "color_differs") return "other_color";
  return "exact";
}

function summarizeIdentity(counts: IdentityAssessment["counts"]): IdentityAssessment {
  let kind: IdentityKind;
  if (counts.exact > 0) kind = "exact";
  else if (counts.otherColor > 0) kind = "other_color";
  else if (counts.variantConflict > 0) kind = "variant_conflict_only";
  else if (counts.similar > 0) kind = "similar_only";
  else if (counts.accessory > 0) kind = "accessory_only";
  else kind = "none";
  return { kind, found: kind === "exact" || kind === "other_color", counts };
}

/** Katalog sonucunun (görünen ürünler) istenen kimliği karşılayıp karşılamadığı. */
export function assessIdentity(
  wanted: WantedIdentity,
  items: readonly IdentityItem[],
): IdentityAssessment {
  const counts = {
    total: items.length,
    exact: 0,
    otherColor: 0,
    variantConflict: 0,
    accessory: 0,
    similar: 0,
    unrelated: 0,
  };
  for (const item of items) {
    switch (judgeItemIdentity(wanted, item)) {
      case "exact":
        counts.exact++;
        break;
      case "other_color":
        counts.otherColor++;
        break;
      case "variant_conflict":
        counts.variantConflict++;
        break;
      case "accessory":
        counts.accessory++;
        break;
      case "similar":
        counts.similar++;
        break;
      case "unrelated":
        counts.unrelated++;
        break;
    }
  }
  return summarizeIdentity(counts);
}

/**
 * Link aramasında kimlik kanıtı zaten çözümleme katmanında verilmiştir (karar 0035: katalog adresi, barkod ya da
 * marka+üretici kodu; görsel benzerlik aynılık kanıtı DEĞİLDİR). Bu yüzden `same` listesi doluysa kimlik bulunmuştur.
 */
export function assessLinkIdentity(lists: {
  same: number;
  variants: number;
  similar: number;
}): IdentityAssessment {
  return summarizeIdentity({
    total: lists.same + lists.variants + lists.similar,
    exact: lists.same,
    otherColor: 0,
    variantConflict: lists.variants,
    accessory: 0,
    similar: lists.similar,
    unrelated: 0,
  });
}
