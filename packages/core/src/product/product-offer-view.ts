/**
 * Ürün sayfasının teklif kuralları (karar 0404): hangi teklif öne çıkar, başlıkta hangi fiyat
 * durur, neyle kıyaslanır, hangi geçmiş okunur, fiyat güncel mi. Web sayfası ve mobil API aynı
 * görünümü okur; ikisi de bu kuralları yeniden yazmaz. Yalnız yapı döner, para biçimlemez.
 */
import type { Database } from "@arilla/db";
import { getProductUnverifiedForeignOffers } from "../offers/freshness.ts";
import {
  foreignHeadlineOffer,
  getProductForeignOffers,
  type ProductForeignOffer,
} from "../offers/product-foreign-offers.ts";
import type { MerchantOffer } from "../search/result-types.ts";
import { getProductPriceComparison, type ProductPriceComparison } from "./get-price-comparison.ts";
import {
  type ForeignPriceHistory,
  getForeignPriceHistory,
  getPriceHistory,
} from "./get-price-history.ts";
import { getPriceStats } from "./get-price-stats.ts";
import { priceDropLine } from "./price-drop-line.ts";
import {
  HISTORY_FETCH_DAYS,
  type HistoryObservation,
  istanbulToday,
  type LastSighting,
  supportsLowestClaim,
  unverifiedSighting,
  validObservations,
} from "./price-history-view.ts";
import type { PriceHistoryPoint, ProductPriceStatsDetail } from "./result-types.ts";
import { isKnownOutOfStock } from "./stock-state.ts";
import type { ComparisonRow, PriceComparison, VariantOption } from "./variant-price.ts";
import {
  getVariantPriceHistory,
  type VariantPriceHistory,
  variantLowestClaim,
} from "./variant-price-history.ts";

export type UnverifiedForeign = Awaited<ReturnType<typeof getProductUnverifiedForeignOffers>>;

export interface ProductOfferData extends ProductPriceComparison {
  priceStats: ProductPriceStatsDetail | null;
  foreignOffers: ProductForeignOffer[];
  /** Yalnız gösterilebilen hiçbir teklif yokken okunur (karar 0156). */
  unverifiedForeign: UnverifiedForeign | null;
  variantHistory: VariantPriceHistory | null;
  foreignHistory: ForeignPriceHistory | null;
  /** Gösterilecek geçmiş: seçili varyantın, TL tekliflerin ya da yurt dışı teklifin. */
  priceHistory: PriceHistoryPoint[];
  /** Varyantta seçili boyutun gözlemi yoksa "son görülen" için ürünün TL geçmişi. */
  sightingFallback: PriceHistoryPoint[] | null;
}

export async function getProductOfferData(
  db: Database,
  productId: number,
  requestedVariant: string | null,
): Promise<ProductOfferData> {
  const [{ merchantOffers, comparison }, priceStats, foreignOffers] = await Promise.all([
    getProductPriceComparison(db, productId, requestedVariant),
    getPriceStats(db, productId),
    // Karar 0121: TRY dışı teklifler kendi para birimiyle, fiyat zamanıyla (0113/0114).
    getProductForeignOffers(db, productId),
  ]);
  const unverifiedForeign =
    foreignOffers.length === 0 && merchantOffers.length === 0
      ? await getProductUnverifiedForeignOffers(db, productId)
      : null;
  // Varyant modunda YALNIZCA seçili varyantın geçmişi (0037); seçim yoksa boyutlar karışmasın
  // diye geçmiş yok.
  const variantHistory =
    comparison.mode === "variants" && comparison.selectedKey
      ? await getVariantPriceHistory(db, productId, comparison.selectedKey)
      : null;
  // TL teklifi yoksa geçmiş, başlıktaki yurt dışı teklifin KENDİ para biriminde okunur.
  const foreignHistory =
    comparison.mode !== "variants" && merchantOffers.length === 0 && foreignOffers[0]
      ? await getForeignPriceHistory(db, productId, foreignOffers[0].currency, HISTORY_FETCH_DAYS)
      : null;
  const priceHistory =
    comparison.mode === "variants"
      ? (variantHistory?.points ?? [])
      : merchantOffers.length > 0
        ? await getPriceHistory(db, productId, HISTORY_FETCH_DAYS)
        : (foreignHistory?.points ?? []);
  const sightingFallback =
    comparison.mode === "variants" && observations(priceHistory).length === 0
      ? await getPriceHistory(db, productId, HISTORY_FETCH_DAYS)
      : null;
  return {
    merchantOffers,
    comparison,
    priceStats,
    foreignOffers,
    unverifiedForeign,
    variantHistory,
    foreignHistory,
    priceHistory,
    sightingFallback,
  };
}

function observations(points: readonly PriceHistoryPoint[]): HistoryObservation[] {
  return validObservations(
    points.map((point) => ({ date: point.date, priceMinor: point.minPriceKurus })),
  );
}

export type VariantComparison = Extract<PriceComparison, { mode: "variants" }>;

/** Fiyatın yerinde ne durur. Tutarlar kuruş; yurt dışı teklif kendi para birimini taşır. */
export type ProductHeadline =
  | { kind: "variant_best"; best: ComparisonRow; option: VariantOption }
  | { kind: "variant_starting"; priceKurus: number; selectedMissing: boolean }
  | { kind: "offer"; priceKurus: number; listPriceKurus: number | null }
  | { kind: "foreign"; offer: ProductForeignOffer }
  | { kind: "none"; unverifiedForeign: UnverifiedForeign | null };

export interface ProductOfferView {
  variants: VariantComparison | null;
  /** Seçenek adları beden mi (yoksa hacim/ağırlık): "Beden" ya da "Boyut" yazılır. */
  variantBySize: boolean;
  selectedOption: VariantOption | null;
  headline: ProductHeadline;
  /**
   * Başlıktaki TL fiyatın ait olduğu teklif(ler)in hepsi tükenmiş: fiyat satın alınabilir diye
   * sunulmaz (karar 0408).
   */
  headlineSoldOut: boolean;
  /** Kargo dahil en düşük TL teklifi (stoktan bağımsız). */
  cheapest: MerchantOffer | null;
  /** Stokta olan, yoksa stoğu bilinmeyen (0130), yoksa en düşük TL teklifi. */
  primaryOffer: MerchantOffer | null;
  /** Birincil mağaza çıkışı: varyant modunda seçili boyutun en uygunu, seçim yoksa yok. */
  exit: { offer: MerchantOffer | ComparisonRow; priceKurus: number } | null;
  /** Hiçbir TL teklifi satılmıyor (stok bilinmiyorsa "yok" sayılmaz). */
  soldOut: boolean;
  /** Basit mod tablosu; ikiden az TL teklifinde boş. Fark, vurgulanan teklife göredir. */
  offerRows: { offer: MerchantOffer; differenceKurus: number }[];
  /** Varyant tablosu; yalnız aynı boyut kıyaslanır, seçim yokken fark yoktur. */
  variantRows: { row: ComparisonRow; differenceKurus: number | null }[];
  variantOfferCount: number;
  /** Tabloda "en uygun" işaretlenen teklif; satılan yoksa ya da seçim yoksa null. */
  bestOfferId: number | null;
  /** TL teklifi yokken başlıktaki yurt dışı teklif (0127). */
  foreignHeadline: ProductForeignOffer | null;
  /** Ayrı yurt dışı bölümü (0121); başlıkta gösterilen tek teklif yinelenmez. */
  foreignList: ProductForeignOffer[];
  history: {
    points: HistoryObservation[];
    currency: string;
    horizonDays: number;
    /** Kaynakta güncel doğrulanamayan yurt dışı teklif. */
    unverified: boolean;
    /** Seçili boyutun geçmişi her mağazayı kapsamıyorsa sayılar. */
    coverage: { contributing: number; compatible: number } | null;
  };
  today: string;
  /** Fiyat güncel doğrulanamıyorsa "son görülen" diye sunulur (0372). */
  sighting: LastSighting | null;
  positionLines: string[];
  /** Liste fiyatının kısa süre önce yükseltildiği biliniyorsa. */
  inflatedListPrice: { raisedAt: Date; listPriceKurus: number } | null;
}

export function buildProductOfferView(data: ProductOfferData, now: Date): ProductOfferView {
  const { merchantOffers, comparison, foreignOffers, priceStats, variantHistory } = data;
  const variants = comparison.mode === "variants" ? comparison : null;
  const cheapest = merchantOffers[0] ?? null;
  // compareMerchants yalnız kargo dahil toplama göre sıralar (stok bilmez).
  const primaryOffer =
    merchantOffers.find((offer) => offer.inStock) ??
    merchantOffers.find((offer) => offer.stockUnknown) ??
    cheapest;
  const foreignHeadline = variants
    ? null
    : foreignHeadlineOffer(merchantOffers.length > 0, foreignOffers);
  const best = variants?.best ?? null;
  const selectedOption =
    variants?.options.find((option) => option.key === variants.selectedKey) ?? null;
  const points = observations(data.priceHistory);
  const today = istanbulToday(now);
  const soldOut = merchantOffers.length > 0 && merchantOffers.every(isKnownOutOfStock);
  // Varyantta başlık seçili boyutu (seçim yoksa hepsini) anlatır.
  const headlineSoldOut = variants
    ? variants.rows.length > 0 && variants.rows.every(isKnownOutOfStock)
    : soldOut;
  // Başlık, liste fiyatı ve fiyat iddiaları ana düğmenin gittiği teklife aittir (karar 0408).

  const positionLines: string[] = [];
  // Ürün düzeyi istatistik boyutları karıştırır; varyant modunda kullanılmaz.
  if (
    !variants &&
    primaryOffer &&
    !soldOut &&
    supportsLowestClaim(points, primaryOffer.currentPrice, today)
  ) {
    positionLines.push("Son 90 günün en düşük fiyatı");
  }
  const dropLine = variants
    ? null
    : priceDropLine(priceStats?.dropCount90d ?? null, merchantOffers.length);
  if (dropLine) positionLines.push(dropLine);
  if (
    best &&
    !isKnownOutOfStock(best) &&
    variantHistory &&
    variantLowestClaim(variantHistory, best.priceKurus, now) &&
    supportsLowestClaim(points, best.priceKurus, today)
  ) {
    positionLines.push("Son 90 günün en düşük fiyatı");
  }

  const headline: ProductHeadline = variants
    ? best && selectedOption
      ? { kind: "variant_best", best, option: selectedOption }
      : {
          kind: "variant_starting",
          priceKurus: variants.startingPriceKurus,
          selectedMissing: variants.selectedMissing,
        }
    : primaryOffer
      ? {
          kind: "offer",
          priceKurus: primaryOffer.currentPrice,
          listPriceKurus: primaryOffer.listPrice,
        }
      : foreignHeadline
        ? { kind: "foreign", offer: foreignHeadline }
        : { kind: "none", unverifiedForeign: data.unverifiedForeign };

  const referenceTotal = (soldOut ? cheapest : primaryOffer)?.effectiveTotal ?? 0;
  // Fark yalnız seçili boyut içinde: farklı boyutlar kıyaslanmaz.
  const variantReference = variants?.selectedKey
    ? (best ?? variants.rows[0])?.effectiveTotal
    : undefined;
  const variantRows = (variants?.rows ?? []).map((row) => ({
    row,
    differenceKurus: variantReference === undefined ? null : row.effectiveTotal - variantReference,
  }));

  return {
    variants,
    variantBySize: variants?.options.every((option) => option.key.startsWith("beden:")) ?? false,
    selectedOption,
    headline,
    headlineSoldOut,
    cheapest,
    primaryOffer,
    exit: variants
      ? best
        ? { offer: best, priceKurus: best.priceKurus }
        : null
      : primaryOffer
        ? { offer: primaryOffer, priceKurus: primaryOffer.currentPrice }
        : null,
    soldOut,
    offerRows:
      variants || merchantOffers.length < 2
        ? []
        : merchantOffers.map((offer) => ({
            offer,
            differenceKurus: offer.effectiveTotal - referenceTotal,
          })),
    variantRows,
    variantOfferCount: new Set(variantRows.map(({ row }) => row.offerId)).size,
    bestOfferId: variants
      ? best && !isKnownOutOfStock(best)
        ? best.offerId
        : null
      : soldOut
        ? null
        : (primaryOffer?.offerId ?? null),
    foreignHeadline,
    foreignList: foreignOffers.length > (foreignHeadline ? 1 : 0) ? foreignOffers : [],
    history: {
      points,
      // Yurt dışı seri çevrilmez (karar 0121/0168).
      currency: data.foreignHistory ? data.foreignHistory.currency : "TRY",
      // Varyant geçmişi 90 günle sınırlıdır (variantLowestClaim ile aynı pencere).
      horizonDays: variants ? 90 : HISTORY_FETCH_DAYS,
      unverified: foreignHeadline?.sourceStatus === "not_current",
      coverage:
        variantHistory && !variantHistory.complete && variantHistory.compatibleOfferCount > 0
          ? {
              contributing: variantHistory.contributingOfferCount,
              compatible: variantHistory.compatibleOfferCount,
            }
          : null,
    },
    today,
    sighting: unverifiedSighting(
      data.sightingFallback ? observations(data.sightingFallback) : points,
      today,
      foreignHeadline?.sourceStatus === "not_current",
    ),
    positionLines,
    inflatedListPrice:
      !variants &&
      priceStats?.listPriceInflated &&
      priceStats.listPriceRaisedAt &&
      primaryOffer?.listPrice
        ? { raisedAt: priceStats.listPriceRaisedAt, listPriceKurus: primaryOffer.listPrice }
        : null,
  };
}
