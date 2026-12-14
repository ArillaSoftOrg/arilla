/**
 * Kimlik ve sir benzeri sorgu metni. Saf ve deterministik; model ya da
 * veritabani kullanmaz. Iki yol paylasir:
 *
 * - `queryContentIneligibility` (modele giden metin, `query_resolution`)
 * - arama kalitesi ozeti (`search_query_day`, `quality.ts`)
 *
 * Kapsam bilerek dar: yalnizca rakam yogunlugu ve sir bicimleri. E-posta,
 * telefon, adres, URL `isRecordableQuery`'de; ozel nitelikli veri baglami
 * `interpretation-eligibility.ts`'de kalir.
 *
 * Yanlis pozitif kabul edilebilir (sorgu yazilmaz/yorumlanmaz); yanlis
 * negatif kabul edilemez (kimlik ya da sir saklanir).
 */

/** Toplam rakam sayisi: "123 456 789 01" gibi bolunmus kimlik numaralari. */
const MAX_TOTAL_DIGITS = 8;
/** Harf ve rakam iceren uzun parca (16+): token, sifre. "iphone15promax" (14) gecer. */
const MIXED_TOKEN = /^(?=[^\s]*\p{L})(?=[^\s]*\d)[^\s]{16,}$/u;
const HEX_RUN = /[0-9a-f]{16,}/u;
/** Ayracli bilinen onekler (`sk-…`, `ghp_…`, `xoxb-…`) ve Google anahtari (`aiza…`). Ayrac sart: "skechers" degil. */
const KEY_PREFIX =
  /(?:^|\s)(?:(?:sk|pk|rk|ghp|gho|xox[abp])[-_][a-z0-9_-]{6,}|aiza[a-z0-9_-]{20,})/iu;
const JWT_LIKE = /(?:^|\s)eyj[a-z0-9_-]{8,}/iu;
/** `anahtar=deger` bicimi. `\b` ASCII disi harfte calismaz; harf siniri elle. */
const KEY_VALUE_SECRET =
  /(?:^|[^\p{L}\p{N}])(?:password|parola|sifre|şifre|passwd|pwd|token|secret|api[\s_-]?key|anahtar|bearer)\s*[=:]/iu;

export type IdentifierOrSecretReason = "id_like" | "secret_like";

/**
 * Cihaza ya da kişiye özgü numara bağlamı (seri no, IMEI, IBAN, kimlik, sipariş/takip no…).
 * Bu sözcüklerden biri ile rakam birlikteyse model kodu istisnası UYGULANMAZ: "seri no xc3131"
 * ürün kodu gibi görünse de belirsizdir ve gizlilik öncelenir. Rakamsız kullanım ("seri numarası
 * nerede yazar") etkilenmez.
 */
const PERSONAL_NUMBER_CONTEXT =
  /(?:^|[^\p{L}\p{N}])(?:(?:seri|serial|imei|iban|kimlik|vergi|pasaport|sipari[sş]|takip|kargo|kart|hesap|abone|s[oö]zle[sş]me)\s*(?:no|numara\w*|number)\b|imei|iban|tckn|s\/n)/iu;
/** Harf içeren bir parçada (model kodu) izin verilen en çok rakam: "xc8057/01" 6, "ds-2cd2143g2" 6. */
const MODEL_SEGMENT_MAX_DIGITS = 6;
/** Tüm rakamların üst sınırı (model kodu istisnasında da): çok uzun rakam yığını model değildir. */
const MODEL_MODE_MAX_ALL_DIGITS = 40;
/** Model kodu istisnasında harfsiz rakam parçalarının genel tavanı (koşular ayrı olsa da). */
const MODEL_MODE_MAX_BARE_DIGITS = 24;

const digitCount = (text: string) => text.match(/\d/gu)?.length ?? 0;

/**
 * Model kodu istisnasında rakam sayımı. Çıplak rakam parçaları (harfsiz: "3000", "123 456",
 * "sn-1234-5678" içindeki "1234") eski kuralla aynı sınırla (en çok 8) sayılır; böylece kimlik,
 * IBAN, kart ve telefon bölünse de yakalanır. Harf içeren parçadaki ("xc3131", "wh-1000xm5",
 * "i7-14700k") rakamlar kişiyi belirlemez ve toplama girmez; ama tek parçada 6'dan fazla rakam
 * seri numarası gibidir ve yine reddedilir.
 */
function modelAwareIdLike(queryNorm: string): boolean {
  if (digitCount(queryNorm) > MODEL_MODE_MAX_ALL_DIGITS) return true;
  if (PERSONAL_NUMBER_CONTEXT.test(queryNorm) && digitCount(queryNorm) > 0) return true;
  // Bölünmüş kimlik/telefon/IBAN yan yana rakam gruplarıdır ("123 456 789 01"). Harfli bir sözcükle
  // ayrılan gruplar ("81855 tl rtx 5070 16gb") fiyat ve donanım sayılarıdır: her koşu en çok 8
  // rakam, tüm çıplak rakamlar için ayrıca genel tavan vardır.
  let run = 0;
  let total = 0;
  for (const token of queryNorm.split(" ")) {
    const segments = token.split(/[-/._]/u);
    if (segments.some((segment) => /\p{L}/u.test(segment))) run = 0;
    for (const segment of segments) {
      if (/\p{L}/u.test(segment)) continue;
      const count = digitCount(segment);
      run += count;
      total += count;
      if (run > MAX_TOTAL_DIGITS) return true;
    }
  }
  return total > MODEL_MODE_MAX_BARE_DIGITS;
}

/** Harf içeren tek parçada çok rakam: model kodu değil seri numarası gibi. Sır kontrollerinden sonra bakılır. */
function serialLikeSegment(queryNorm: string): boolean {
  for (const segment of queryNorm.split(/[\s\-/._]+/u)) {
    if (/\p{L}/u.test(segment) && digitCount(segment) > MODEL_SEGMENT_MAX_DIGITS) return true;
  }
  return false;
}

export interface IdentifierOrSecretOptions {
  /**
   * Ürün model kodu bağlamı: harfle birleşik rakamlar (xc3131, wh-1000xm5) kimlik sayılmaz.
   * Yalnızca modele/aramaya giden metin için; depolama kapıları (`search_query_day`, etkinlik)
   * varsayılan sıkı kuralı kullanır.
   */
  modelCodes?: boolean;
}

/** Normalize sorgu kimlik ya da sir benzeri mi; degilse `null`. */
export function identifierOrSecretReason(
  queryNorm: string,
  options: IdentifierOrSecretOptions = {},
): IdentifierOrSecretReason | null {
  const idLike = options.modelCodes
    ? modelAwareIdLike(queryNorm)
    : digitCount(queryNorm) > MAX_TOTAL_DIGITS;
  if (idLike) return "id_like";
  if (KEY_VALUE_SECRET.test(queryNorm) || KEY_PREFIX.test(queryNorm) || JWT_LIKE.test(queryNorm)) {
    return "secret_like";
  }
  for (const token of queryNorm.split(" ")) {
    if (MIXED_TOKEN.test(token) || HEX_RUN.test(token)) {
      return "secret_like";
    }
  }
  if (options.modelCodes && serialLikeSegment(queryNorm)) return "id_like";
  return null;
}
