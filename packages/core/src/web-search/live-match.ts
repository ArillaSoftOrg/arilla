/**
 * Harici ürün ve mağaza teklifi eşleşmesi (docs/decisions/0322). Saf: ağ/DB/ortam/model yok.
 *
 * Girdi: kullanıcının tıkladığı LİSTE TEKLİFİ (`LiveListedOffer`: ürünün bir satırı) + tıklama anında çözümlenen
 * satıcı teklifleri (`LiveOfferSet`).
 * Çıktı: listedeki mağazanın GÜNCEL teklifi (doğrudan ürün adresi) ve fiyat durumu. Bağlantı yalnız bir
 * teklif satırından alınır; hiçbir adres üretilmez. Başka mağazanın bağlantısı listedeki mağazanın yerine
 * geçmez: yalnızca etiketli "diğer satıcılar" olarak döner.
 *
 * Mağaza adı eşleşmesi BİLEREK dardır (yanlış satıcıya yönlendirme üretmez):
 * - `exact`: büyük/küçük harf, aksan, noktalama ve alan adı uzantısı (`.com`, `.com.tr`) dışında fark yok.
 * - `variant`: yalnız biçim gürültüsü farklı ("MediaMarkt Türkiye" / "MediaMarkt Pazaryeri", yinelenen ad);
 *   ancak fiyat da BİREBİR aynıysa kabul edilir, aksi hâlde çözümlenmez.
 * - Başka sözcük içeren ad ("Apple" / "Troy Apple Premium Partner") ASLA aynı mağaza sayılmaz.
 *   İçerme (substring) kuralı yoktur.
 *
 * Mevcut web-search yardımcıları yeniden kullanılır (`sameProductLine`, `sameVariant`, `extractFeatures`):
 * marka/model/varyant çelişkisi ayrı uyarı olarak işaretlenir; kategori/negatif eşleşme/aksesuar denetimleri
 * (chat katmanı) sonraki fazda aynı `LiveProduct` başlığı üzerinden uygulanır.
 */
import type { LiveListedOffer, LiveOffer, LiveOfferId, LiveOfferSet } from "./live-types.ts";
import {
  compareLiveVariant,
  extractLiveVariant,
  type LiveVariantExclusion,
  mergeLiveVariant,
} from "./live-variant.ts";
import { sameProductLine, sameVariant, significantTokens } from "./merge.ts";
import { asciiFold, extractFeatures } from "./query.ts";

export type LiveMatchStatus =
  /** Mağaza eşleşti, iki fiyat da biliniyor ve eşit. */
  | "exact"
  /** Mağaza eşleşti, iki fiyat da biliniyor ve FARKLI: güncel teklif açıkça gösterilmelidir. */
  | "price_changed"
  /** Mağaza eşleşti ama en az bir fiyat bilinmiyor/geçersiz: karşılaştırılamaz, uydurulmaz. */
  | "price_unknown"
  /** Listedeki mağazanın geçerli ürün bağlantısı teklifler içinde yok. */
  | "store_not_in_offers"
  | "no_offers";

export type LiveMatchWarning =
  /** Mağaza başlığı listedeki başlıkla zayıf örtüşüyor. */
  | "title_mismatch"
  /** Ürün hattı/model rakamı/sınıf (ör. Pro ve Pro Max) farklı. */
  | "line_mismatch"
  /** Renk, kapasite ya da beden çelişiyor. */
  | "variant_conflict"
  /** Mağaza satırının fiyatı yok/geçersiz. */
  | "offer_price_unknown"
  /** Listedeki mağazanın birden çok satırı aynı fiyatta ama farklı renk/varyantta: hangisinin listelendiği bilinemez. */
  | "ambiguous_variant"
  /** Çözümlenen satır varyant denetiminde listedeki ürünle çelişiyor (kapasite, hacim, model, hat). */
  | "variant_excluded"
  /** Çözümlenen satırın rengi listedekinden farklı. */
  | "color_differs";

/** Varyant denetimi nedeniyle alternatiflerden çıkarılan teklif. */
export interface ExcludedOffer {
  offer: LiveOffer;
  reason: LiveVariantExclusion;
}

/** Mağaza adı ilişkisi: `exact` ya da (yalnız fiyat da aynıysa kabul edilen) `variant`. */
export type SellerRelation = "exact" | "variant";

export interface LiveMatch {
  status: LiveMatchStatus;
  /** Listedeki teklifin kimliği (satıcı adı üzerinden); çözümlenen teklifin kimliğinden farklı olabilir. */
  listedOfferId: LiveOfferId;
  /** Listedeki mağazanın çözümlenen teklifi (doğrudan, kanonik ürün adresiyle); yoksa `null`. */
  resolved: LiveOffer | null;
  /** Çözümlenen teklifin mağaza adı eşleşme türü; çözümlenmediyse `null`. */
  sellerMatch: SellerRelation | null;
  listedPriceKurus: number | null;
  currentPriceKurus: number | null;
  /** Güncel - listedeki (kuruş); yalnız ikisi de biliniyorsa. */
  priceDeltaKurus: number | null;
  warnings: LiveMatchWarning[];
  /**
   * Diğer satıcılar (geçerli adresli), AYNI varyant (model, hat, kapasite, hacim aynı; renk aynı ya da
   * doğrulanamaz). Listedeki mağazanın yerine GEÇMEZ.
   */
  alternatives: LiveOffer[];
  /** Diğer satıcılar, yalnız RENGİ farklı: ayrı ve etiketli gösterilir. */
  otherColors: LiveOffer[];
  /** Başka ürün/varyant olduğu için alternatiflerden çıkarılanlar (neden ile). */
  excluded: ExcludedOffer[];
  /** Alternatiflerden hangileri varyantı doğrulanamayan (bir tarafta kapasite yok / renk belirsiz). */
  unverifiedAlternativeIds: LiveOfferId[];
  /** Çözümlenen satırda kampanya (üstü çizili fiyat > güncel fiyat) varsa indirim, kuruş. */
  campaignDiscountKurus: number | null;
  /** Çözümlenen satır açıkça stok yok diyor (sağlayıcı alanı ya da ayrıntı metni). */
  resolvedOutOfStock: boolean;
}

const TITLE_OVERLAP_MIN = 0.5;

/** Mağaza adında anlam taşımayan biçim sözcükleri ("pazaryeri", alan adı uzantısı, hukuki ek). */
const SELLER_NOISE = new Set([
  "com",
  "tr",
  "www",
  "pazaryeri",
  "marketplace",
  "turkiye",
  "ltd",
  "sti",
  "as",
]);

/** Birebir karşılaştırma: harf/aksan/noktalama katlanır, yalnız SONDAKİ `.com`/`.com.tr` atılır. */
function strictFold(name: string): string {
  return asciiFold(name)
    .replace(/\.com(\.tr)?$/, "")
    .replace(/[^a-z0-9]/g, "");
}

/** Gürültü sözcükleri ve yineleme atılmış sözcük kümesi. Küme eşitliği gerekir; içerme yeterli DEĞİLDİR. */
function sellerTokens(name: string): Set<string> {
  // Noktalı kısaltmalar ("A.Ş.", "Ltd. Şti.") hukuki ektir; tek tek harflere bölünüp ayırt edici sayılmaz.
  // Tek harfli ayırt edici sözcükler ("Mağaza A" / "Mağaza B") ise KORUNUR: yoksa farklı mağazalar eşitlenir.
  const withoutAbbreviations = asciiFold(name).replace(/(?<![a-z0-9])(?:[a-z]\.){2,}/g, " ");
  return new Set(
    withoutAbbreviations
      .split(/[^a-z0-9]+/)
      .filter((token) => token !== "" && !SELLER_NOISE.has(token)),
  );
}

export function sellerRelation(a: string | null, b: string | null): SellerRelation | null {
  if (a === null || b === null) return null;
  const strictA = strictFold(a);
  if (strictA !== "" && strictA === strictFold(b)) return "exact";
  const tokensA = sellerTokens(a);
  const tokensB = sellerTokens(b);
  if (tokensA.size === 0 || tokensA.size !== tokensB.size) return null;
  for (const token of tokensA) if (!tokensB.has(token)) return null;
  return "variant";
}

/** `exact` ya da `variant` ilişkisi var mı (yalnız ad; fiyat onayı `matchLiveOffer`dadır). */
export function sameSeller(a: string | null, b: string | null): boolean {
  return sellerRelation(a, b) !== null;
}

/** Ürün başlığının anlamlı sözcüklerinden kaçı mağaza başlığında geçiyor (0-1). */
export function titleCoverage(wanted: string, other: string): number {
  const need = new Set(significantTokens(wanted));
  if (need.size === 0) return 0;
  const have = new Set(significantTokens(other));
  let hit = 0;
  for (const token of need) if (have.has(token)) hit++;
  return +(hit / need.size).toFixed(2);
}

function warningsFor(listed: LiveListedOffer, offer: LiveOffer): LiveMatchWarning[] {
  const warnings: LiveMatchWarning[] = [];
  if (offer.price.kurus === null) warnings.push("offer_price_unknown");
  if (offer.title) {
    if (titleCoverage(listed.title, offer.title) < TITLE_OVERLAP_MIN)
      warnings.push("title_mismatch");
    if (!sameProductLine(listed.title, offer.title)) warnings.push("line_mismatch");
    if (!sameVariant(extractFeatures(listed.title), extractFeatures(offer.title))) {
      warnings.push("variant_conflict");
    }
  }
  return warnings;
}

const OUT_OF_STOCK_RE = /stokta yok|tukendi|stok yok|out of stock/;

function isOutOfStock(offer: LiveOffer): boolean {
  if (offer.outOfStock === true) return true;
  return OUT_OF_STOCK_RE.test(asciiFold(offer.details.join(" ")));
}

function emptyExtras() {
  return {
    otherColors: [] as LiveOffer[],
    excluded: [] as ExcludedOffer[],
    unverifiedAlternativeIds: [] as LiveOfferId[],
    campaignDiscountKurus: null,
    resolvedOutOfStock: false,
  };
}

export function matchLiveOffer(listed: LiveListedOffer, set: LiveOfferSet): LiveMatch {
  const base = {
    listedOfferId: listed.id,
    listedPriceKurus: listed.price.kurus,
  };
  if (set.offers.length === 0) {
    return {
      ...base,
      ...emptyExtras(),
      status: "no_offers",
      resolved: null,
      sellerMatch: null,
      currentPriceKurus: null,
      priceDeltaKurus: null,
      warnings: [],
      alternatives: [],
    };
  }

  const listedVariant = extractLiveVariant(listed.title);
  const variantOf = (offer: LiveOffer) => extractLiveVariant(offer.title ?? "", offer.url);
  // Listedeki başlıkla çelişmeyen satırlar önceliklidir; hepsi çelişiyorsa elde olan kalır (uyarı verilir).
  const consistent = (offers: LiveOffer[]): LiveOffer[] => {
    const ok = offers.filter(
      (offer) => compareLiveVariant(listedVariant, variantOf(offer)).verdict !== "excluded",
    );
    return ok.length > 0 ? ok : offers;
  };

  const withLink = set.offers.filter((offer) => offer.url !== null);
  let sameStoreOffers = withLink.filter(
    (offer) => sellerRelation(offer.seller, listed.seller) === "exact",
  );
  let sellerMatch: SellerRelation | null = sameStoreOffers.length > 0 ? "exact" : null;
  if (sameStoreOffers.length === 0) {
    // Ad yalnız biçimce farklı: fiyat da birebir aynıysa ek kanıt sayılır ve aynı mağaza kabul edilir.
    // Fiyat farklıysa ya da bilinmiyorsa ÇÖZÜMLENMEZ (yanlış satıcıya yönlendirmektense bağlantı verilmez).
    sameStoreOffers = withLink.filter(
      (offer) =>
        sellerRelation(offer.seller, listed.seller) === "variant" &&
        offer.price.kurus !== null &&
        offer.price.kurus === listed.price.kurus,
    );
    if (sameStoreOffers.length > 0) sellerMatch = "variant";
  }
  const pool = consistent(sameStoreOffers);
  const atListedPrice = pool.filter(
    (offer) => offer.price.kurus !== null && offer.price.kurus === listed.price.kurus,
  );
  // Aynı fiyatlı satır önce; yoksa başlığı listeye en yakın olan.
  const resolved =
    atListedPrice[0] ??
    [...pool].sort(
      (a, b) =>
        titleCoverage(listed.title, b.title ?? "") - titleCoverage(listed.title, a.title ?? ""),
    )[0] ??
    null;

  // Aynı mağazanın aynı fiyatlı satırları farklı renkteyse hangisinin listelendiği bilinemez: renk bölmesi kapanır.
  const ownColors = new Set(
    atListedPrice.map((offer) => {
      const variant = variantOf(offer);
      return variant.color ?? (variant.colorAmbiguous ? "?" : null);
    }),
  );
  const resolvedVariant = resolved ? variantOf(resolved) : null;
  const ambiguousOwn =
    listedVariant.color === null &&
    ((atListedPrice.length > 1 && ownColors.size > 1) || resolvedVariant?.colorAmbiguous === true);
  const reference = mergeLiveVariant(listedVariant, resolvedVariant);
  const splitReference = ambiguousOwn ? { ...reference, color: null } : reference;

  // Listedeki mağazayla adı ilişkili olan (çözümlenmeyen biçim varyantları dahil) satırlar "diğer satıcı"
  // sayılmaz; başka mağaza adlı satırlar etiketli alternatiftir ve varyanta göre ayrılır.
  const alternatives: LiveOffer[] = [];
  const otherColors: LiveOffer[] = [];
  const excluded: ExcludedOffer[] = [];
  const unverifiedAlternativeIds: LiveOfferId[] = [];
  for (const offer of withLink) {
    if (offer === resolved || sellerRelation(offer.seller, listed.seller) !== null) continue;
    const verdict = compareLiveVariant(splitReference, variantOf(offer));
    if (verdict.verdict === "excluded") excluded.push({ offer, reason: verdict.reason });
    else if (verdict.verdict === "color_differs") otherColors.push(offer);
    else {
      alternatives.push(offer);
      if (verdict.unverified) unverifiedAlternativeIds.push(offer.id);
    }
  }

  if (resolved === null) {
    return {
      ...base,
      ...emptyExtras(),
      status: "store_not_in_offers",
      resolved: null,
      sellerMatch: null,
      currentPriceKurus: null,
      priceDeltaKurus: null,
      warnings: [],
      alternatives,
      otherColors,
      excluded,
      unverifiedAlternativeIds,
    };
  }

  const current = resolved.price.kurus;
  const known = current !== null && listed.price.kurus !== null;
  let status: LiveMatchStatus = "price_unknown";
  if (known) status = current === listed.price.kurus ? "exact" : "price_changed";

  const warnings = warningsFor(listed, resolved);
  const own = compareLiveVariant(listedVariant, variantOf(resolved));
  if (own.verdict === "excluded") warnings.push("variant_excluded");
  if (own.verdict === "color_differs") warnings.push("color_differs");
  if (
    ambiguousOwn ||
    (sameStoreOffers.length > 1 &&
      !pool.some((offer) => offer.price.kurus !== null && offer.price.kurus === listed.price.kurus))
  ) {
    warnings.push("ambiguous_variant");
  }
  const original = resolved.originalPriceKurus ?? null;
  const campaignDiscountKurus =
    original !== null && current !== null && original > current ? original - current : null;

  return {
    ...base,
    status,
    resolved,
    sellerMatch,
    currentPriceKurus: current,
    priceDeltaKurus: known ? (current as number) - (listed.price.kurus as number) : null,
    warnings,
    alternatives,
    otherColors,
    excluded,
    unverifiedAlternativeIds,
    campaignDiscountKurus,
    resolvedOutOfStock: isOutOfStock(resolved),
  };
}
