import {
  alertReferencePriceKurus,
  alertSizeNormForVariant,
  type ComparisonRow,
  canReport,
  findCheaperAlternatives,
  foreignHeadlineOffer,
  foreignOfferTimeNotes,
  formatMinorWithCurrency,
  getCategoryTrail,
  getColorVariants,
  getForeignPriceHistory,
  getPriceHistory,
  getPriceStats,
  getProductForeignOffers,
  getProductGallery,
  getProductPriceComparison,
  getProductUnverifiedForeignOffers,
  getProductUserState,
  getSizeOptions,
  getVariantPriceHistory,
  isAliExpressImageVariantsEnabled,
  isKnownOutOfStock,
  isProductSitemapEligible,
  type ProductForeignOffer,
  priceDropLine,
  readAppUrl,
  recordActivity,
  recordProductView,
  resolveProductSlug,
  serializeJsonLd,
  variantLowestClaim,
} from "@arilla/core";
import {
  formatHistoryDate,
  HISTORY_FETCH_DAYS,
  type HistoryObservation,
  istanbulToday,
  supportsLowestClaim,
  unverifiedSighting,
  validObservations,
} from "@arilla/core/price-history-view";
import { getDatabase } from "@arilla/db";
import {
  ColorSwatches,
  formatTRY,
  ListPriceNote,
  MerchantList,
  PriceDiffBlock,
  PricePositionText,
  ProductCard,
  Section,
  UpdatedAt,
  VisuallyHidden,
  withLocativeSuffix,
} from "@arilla/ui";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { cache, Suspense } from "react";
import { HOME_COPY } from "../../home-copy.ts";
import { readConsent } from "../../lib/consent.ts";
import { requireProductAccess } from "../../lib/dal.ts";
import { FxCredit, fxRateNote } from "../../lib/fx-display.tsx";
import { cardPriceProps } from "../../lib/search/search-results.tsx";
import { productShareMetadata } from "../../lib/share-metadata.ts";
import { ShareButtonClient } from "../../share-button-client.tsx";
import { ExpandableTitle } from "./expandable-title-client.tsx";
import { PriceHistoryClient } from "./price-history-client.tsx";
import { PriceHistorySummary } from "./price-history-summary.tsx";
import { ProductActionsClient } from "./product-actions-client.tsx";
import { ProductAnalytics } from "./product-analytics-client.tsx";
import { ProductGalleryClient } from "./product-gallery-client.tsx";
import { productJsonLd } from "./product-json-ld.ts";
import styles from "./product-page.module.css";
import { ReportProblemClient } from "./report-problem-client.tsx";
import { SizeSelectorClient } from "./size-selector-client.tsx";
import { VariantRestockClient } from "./variant-restock-client.tsx";

/** docs/copy.md `product.unit_price`: birim fiyat tamamlayıcıdır, fiyatın yerine geçmez. */
function unitPriceLabel(row: ComparisonRow): string | undefined {
  return row.unitPriceKurus !== null && row.unitLabel
    ? `${row.unitLabel}: ${formatTRY(row.unitPriceKurus)}`
    : undefined;
}

/** `?boyut=` degeri: tek bir dize, yoksa null. */
function readSelectedVariant(value: string | string[] | undefined): string | null {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw?.trim() ? raw.trim() : null;
}

/** `?alarm=`: misafirin girişten önce yazdığı hedef (kuruş). Onaysız alarm kurmaz (0369). */
function readPendingTarget(value: string | string[] | undefined): number | null {
  return typeof value === "string" && /^[1-9]\d{0,11}$/.test(value) ? Number(value) : null;
}

/** Mağaza satırı ve birincil çıkışın ortak metinleri (docs/copy.md `product.*`). */
interface OfferLike {
  merchantName: string;
  effectiveShipping: number;
  effectiveTotal: number;
}

/** docs/copy.md `action.open_at_merchant`: "{mağaza}'da aç", ek ünlü uyumuyla. */
function openAtMerchantLabel(offer: OfferLike): string {
  return `${withLocativeSuffix(offer.merchantName)} aç`;
}

/** Liste satırı: kargo dahil toplam ayrı sütunda durur, burada yalnızca kargo payı. */
function offerShippingLabel(offer: OfferLike): string {
  return offer.effectiveShipping === 0
    ? "Kargo bedava"
    : `${formatTRY(offer.effectiveShipping)} kargo`;
}

/** Birincil çıkış: başlıktaki fiyat kargosuz ürün fiyatıdır, burada kargo dahil toplam. */
function offerTotalLabel(offer: OfferLike): string {
  return offer.effectiveShipping === 0
    ? "Kargo bedava"
    : `Kargo dahil ${formatTRY(offer.effectiveTotal)}`;
}

/** docs/copy.md `product.check_at_merchant`: stok dışı teklifin çıkışı (karar 0366). */
function checkAtMerchantLabel(offer: OfferLike): string {
  return `${withLocativeSuffix(offer.merchantName)} kontrol et`;
}

/** Mağaza satırının çıkış metni: stokta olmayan teklif "aç" değil "kontrol et" der. */
function exitLabel(offer: OfferLike & { inStock: boolean; stockUnknown?: boolean }): string {
  return isKnownOutOfStock(offer) ? checkAtMerchantLabel(offer) : openAtMerchantLabel(offer);
}

/**
 * Stok dışı birincil teklif (karar 0366): durum düğmeden ÖNCE ve belirgin söylenir, çıkış
 * ikincil görünümdedir. Katalog geriden gelebileceği için mağaza yine açılabilir.
 */
function SoldOutNotice() {
  return (
    <div className={styles.soldOut}>
      <p className={styles.soldOutTitle}>Şu an stokta yok</p>
      <p className={styles.soldOutNote}>
        Bu bilgi son kontrole ait; mağazada durum değişmiş olabilir.
      </p>
    </div>
  );
}

/**
 * docs/copy.md `product.stock_unknown` (karar 0130): kaynak stok bildirmediginde
 * "stokta yok" YAZILMAZ; bilinmeyen bilgi uydurulmaz.
 */
const STOCK_UNKNOWN_LABEL = "Stok durumu mağazada görülür";

function formatSure(from: Date, now: Date): string {
  const minutes = Math.max(1, Math.floor((now.getTime() - from.getTime()) / 60_000));
  if (minutes < 60) return `${minutes} dakika`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} saat`;
  return `${Math.floor(hours / 24)} gün`;
}

/** Fiyatın gözlendiği an, Türkiye saatiyle: "15.10.2026 03:06". */
function trDateTime(date: Date): string {
  return new Intl.DateTimeFormat("tr-TR", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "Europe/Istanbul",
  }).format(date);
}

/** TL karşılığı yalnızca güncel kur varsa (karar 0113, 0255); kur yoksa null, uydurulmaz. */
function approxTryText(offer: ProductForeignOffer): string | null {
  return offer.approx
    ? `${formatTRY(offer.approx.approxTryMinor)} (${fxRateNote({
        source: offer.approx.quote.source,
        date: offer.approx.quote.effectiveDate,
        at: offer.approx.quote.effectiveAt,
      })})`
    : null;
}

/** Canlı kur kullanılan teklif varsa zorunlu atıf bağlantısı görünür (karar 0255). */
function usesLiveFx(offer: ProductForeignOffer | null | undefined): boolean {
  return offer?.approx?.quote.source === "exchangerate_dev";
}

/** `generateMetadata` ve sayfa bileşeni ayni istekte ayni sluğu iki kez çözmesin. */
const getResolution = cache((slug: string) => resolveProductSlug(getDatabase(), slug));

/** Paylaşım görseli sayfa galerisinin ilkidir; galeri istek başına bir kez okunur. */
const getGallery = cache((productId: number, primaryImageUrl: string | null) =>
  getProductGallery(getDatabase(), productId, primaryImageUrl),
);

/**
 * D6: docs/sitemap.md "Hangi sayfa haritaya girer" - eşiği geçmeyen ürün
 * `noindex` alır ama sayfa yayında kalır (docs/sitemap.md: "Şartı sağlamayan
 * sayfa yayında kalır ama haritaya girmez ve noindex alır").
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  // Kapalı ürünün başlığı/açıklaması da sızmasın: meta veri de kapıdan geçer.
  await requireProductAccess();
  const { slug } = await params;
  const resolution = await getResolution(slug);
  if (resolution.status !== "found") return {};

  const { product } = resolution;
  const [eligible, gallery] = await Promise.all([
    isProductSitemapEligible(getDatabase(), product.productId),
    getGallery(product.productId, product.primaryImageUrl),
  ]);
  const cover = gallery.images[0];

  return {
    ...productShareMetadata({
      slug: product.slug,
      title: product.title,
      brandName: product.brandName,
      image: cover ? { url: cover.url, width: cover.width, height: cover.height } : null,
      hasSiteUrl: Boolean(readAppUrl()),
    }),
    ...(eligible ? {} : { robots: { index: false, follow: true } }),
  };
}

export default async function ProductPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ boyut?: string | string[]; alarm?: string | string[] }>;
}) {
  const user = await requireProductAccess();
  const { slug } = await params;
  const query = await searchParams;
  const requestedVariant = readSelectedVariant(query.boyut);
  const db = getDatabase();

  const resolution = await getResolution(slug);
  if (resolution.status === "not_found") {
    notFound();
  }
  if (resolution.status === "redirect") {
    permanentRedirect(`/urun/${resolution.canonicalSlug}`);
  }

  const { product } = resolution;

  // 0049 §7: rızalı davranışsal analitik (yalnızca girişli kullanıcı; rıza
  // kapısı ve 30 dakikalık tekrar bastırma core'da). Hata sayfayı bozmaz.
  // Yazmalar veri okumalarıyla paralel başlar (render'ı sırayla bekletmez);
  // sunucu işlevi kesilmesin diye sayfa dönmeden önce beklenir.
  const tracking = user
    ? Promise.all([
        // Kullanıcıya gösterilen "Son baktıkların" geçmişi: kendi rızası
        // (`browsing_history`) core'da denetlenir; analitikten bağımsızdır.
        recordProductView(db, { userId: user.id, productId: product.productId }).catch(
          (error: unknown) => {
            console.error(
              "[urun] view history failed",
              error instanceof Error ? error.name : "unknown",
            );
          },
        ),
        readConsent()
          .then((cookieConsent) =>
            recordActivity(db, {
              userId: user.id,
              cookieConsent,
              event: { kind: "product_viewed", productId: product.productId },
            }),
          )
          .catch((error: unknown) => {
            console.error(
              "[urun] activity failed",
              error instanceof Error ? error.name : "unknown",
            );
          }),
      ])
    : null;

  // Karar 0083/0392: 404 ve 308 kararı yukarıda, akıştan önce verildi; yavaş okumalar aşağıda,
  // sayfa içi `<Suspense>` içinde. Bu rotaya `loading.tsx` EKLENMEZ (404 yerine 200 döner).
  const categoryTrail = await getCategoryTrail(db, product.productId);

  return (
    <Suspense
      fallback={
        <ProductSkeleton
          title={product.title}
          brandName={product.brandName}
          categoryTrail={categoryTrail}
        />
      }
    >
      <ProductContent
        user={user}
        product={product}
        requestedVariant={requestedVariant}
        alarm={query.alarm}
        tracking={tracking}
        categoryTrail={categoryTrail}
      />
    </Suspense>
  );
}

async function ProductContent({
  user,
  product,
  requestedVariant,
  alarm,
  tracking,
  categoryTrail,
}: {
  user: Awaited<ReturnType<typeof requireProductAccess>>;
  product: Extract<Awaited<ReturnType<typeof getResolution>>, { status: "found" }>["product"];
  requestedVariant: ReturnType<typeof readSelectedVariant>;
  alarm: string | string[] | undefined;
  tracking: Promise<unknown> | null;
  categoryTrail: Awaited<ReturnType<typeof getCategoryTrail>>;
}) {
  const db = getDatabase();
  const [
    { merchantOffers, comparison },
    alternatives,
    sizeOptions,
    priceStats,
    gallery,
    colorVariants,
    foreignOffers,
  ] = await Promise.all([
    getProductPriceComparison(db, product.productId, requestedVariant),
    findCheaperAlternatives(db, product.productId),
    getSizeOptions(db, product.productId),
    getPriceStats(db, product.productId),
    // Karar 0073: offer_image galerisi; kayit yoksa primary_image_url yedegi.
    getGallery(product.productId, product.primaryImageUrl),
    product.modelKey
      ? getColorVariants(db, product.modelKey, product.productId)
      : Promise.resolve([]),
    // Karar 0121: TRY dışı teklifler kendi para birimiyle, fiyat zamanıyla (0113/0114).
    getProductForeignOffers(db, product.productId),
  ]);
  await tracking;
  // Kaydet ve alarm düğmeleri sunucudaki gerçek durumla çizilir (karar 0366).
  const userState = user
    ? await getProductUserState(db, { userId: user.id, productId: product.productId })
    : null;

  // Karar 0156: hiç teklifi gösterilemiyorsa nedeni söylenir. Beslemede uzun süredir
  // görülmeyen teklifin fiyatı gösterilmez; "mağaza fiyatı yok" demek de yanlış olurdu.
  const unverifiedForeign =
    foreignOffers.length === 0 && merchantOffers.length === 0
      ? await getProductUnverifiedForeignOffers(db, product.productId)
      : null;

  // Basit modda urun gecmisi; varyant modunda YALNIZCA secili varyantin
  // gecmisi (0037). Secim yoksa gecmis yok: boyutlar karismaz.
  const variantHistory =
    comparison.mode === "variants" && comparison.selectedKey
      ? await getVariantPriceHistory(db, product.productId, comparison.selectedKey)
      : null;
  // TL teklifi yoksa geçmiş, başlıktaki yurt dışı teklifin KENDİ para biriminde çizilir
  // (çevrilmez, para birimleri karıştırılmaz); TL teklifi varsa geçmiş TL'dir.
  const foreignHistory =
    comparison.mode !== "variants" && merchantOffers.length === 0 && foreignOffers[0]
      ? await getForeignPriceHistory(
          db,
          product.productId,
          foreignOffers[0].currency,
          HISTORY_FETCH_DAYS,
        )
      : null;
  const priceHistory =
    comparison.mode === "variants"
      ? (variantHistory?.points ?? [])
      : merchantOffers.length > 0
        ? await getPriceHistory(db, product.productId, HISTORY_FETCH_DAYS)
        : (foreignHistory?.points ?? []);
  // Geçmiş seri kendi para biriminde okunur: yurt dışı seri çevrilmez (karar 0121/0168).
  const historyCurrency = foreignHistory ? foreignHistory.currency : "TRY";
  const historyObservations: HistoryObservation[] = validObservations(
    priceHistory.map((point) => ({ date: point.date, priceMinor: point.minPriceKurus })),
  );
  // Varyant geçmişi 90 günle sınırlıdır (variantLowestClaim ile aynı pencere); diğerleri 730.
  const historyHorizonDays = comparison.mode === "variants" ? 90 : HISTORY_FETCH_DAYS;
  const todayIso = istanbulToday(new Date());

  // docs/decisions/0033: teklifler farkli ticari varyantlar (60 ml / 100 ml)
  // satiyorsa fiyatlar yalnizca SECILI varyant icinde karsilastirilir. Basit
  // modda (varyant fiyati etkilemiyor) eski akis aynen gecerli.
  const variantMode = comparison.mode === "variants" ? comparison : null;
  const cheapest = merchantOffers[0];
  // compareMerchants yalnizca kargo dahil toplama gore siralar (stok bilmez).
  // Birincil cikis ve "En uygun fiyat" etiketi stokta olan en uygun teklife
  // gider; hic stokta teklif yoksa en uygun teklif kalir.
  // Stogu bilinmeyen teklif, stokta olmadigi BILINEN tekliften once gelir (karar 0130).
  const primaryOffer =
    merchantOffers.find((offer) => offer.inStock) ??
    merchantOffers.find((offer) => offer.stockUnknown) ??
    cheapest;
  const singleOffer = merchantOffers.length === 1;
  // Karar 0127: TL teklifi yoksa başlıkta yurt dışı teklif KENDİ para birimiyle gösterilir
  // ("mağaza fiyatı yok" yanlış olurdu). Varyant modu yalnızca TL tekliflerden oluşur.
  const foreignHeadline = variantMode
    ? null
    : foreignHeadlineOffer(merchantOffers.length > 0, foreignOffers);
  // Tek yurt dışı teklif başlıkta gösterildiyse aynı satır aşağıda tekrar edilmez.
  const showForeignList = foreignOffers.length > (foreignHeadline ? 1 : 0);

  const positionLines: string[] = [];
  // Urun duzeyi fiyat istatistigi boyutlari karistirir; varyant modunda
  // "son 90 gunun en dusugu" iddiasi hangi boyut icin oldugunu bilmez.
  // docs/copy.md `product.price_lowest_90d`: gece hesaplanan yüzdelik değil, gözlemlerin kendisi.
  if (
    !variantMode &&
    cheapest &&
    supportsLowestClaim(historyObservations, cheapest.currentPrice, todayIso)
  ) {
    positionLines.push("Son 90 günün en düşük fiyatı");
  }
  const dropLine = variantMode
    ? null
    : priceDropLine(priceStats?.dropCount90d ?? null, merchantOffers.length);
  if (dropLine) positionLines.push(dropLine);

  const now = new Date();
  if (
    variantMode?.best &&
    variantHistory &&
    variantLowestClaim(variantHistory, variantMode.best.priceKurus, now) &&
    supportsLowestClaim(historyObservations, variantMode.best.priceKurus, todayIso)
  ) {
    positionLines.push("Son 90 günün en düşük fiyatı");
  }
  const listPriceNoteText =
    !variantMode &&
    priceStats?.listPriceInflated &&
    priceStats.listPriceRaisedAt &&
    cheapest?.listPrice
      ? `Liste fiyatı ${formatSure(priceStats.listPriceRaisedAt, now)} önce ${formatTRY(cheapest.listPrice)} idi.`
      : null;

  // docs/routes.md "Teknik kurallar": Product ve Offer yapılandırılmış verisi.
  // schema.org `url` mutlak olmalı - APP_URL yoksa alan tamamen atlanır,
  // göreli bir URL yazmaktan iyidir (Rich Results Test göreli url'i reddeder).
  const siteUrl = readAppUrl();
  const productStructuredData = productJsonLd({
    slug: product.slug,
    title: product.title,
    brandName: product.brandName,
    imageUrls: gallery.images.map((image) => image.url),
    siteUrl,
    variantMode: variantMode
      ? { selectedKey: variantMode.selectedKey, rows: variantMode.rows }
      : null,
    merchantOffers,
  });

  const showOffers = !singleOffer && merchantOffers.length > 0;
  // Gecmis grafigi gunluk en dusugu tum boyutlardan alir: varyant modunda
  // yaniltici olur, gizlenir (varyant bazli gecmis henuz yok).
  // Grafik en az iki GERCEK gunle cizilir; varyant modunda yalnizca secili
  // varyantin gecmisi (0037). Nokta sentezlenmez.
  const showHistory = historyObservations.length >= 1;
  const historyCoverageNote =
    variantHistory && !variantHistory.complete && variantHistory.compatibleOfferCount > 0
      ? `Geçmiş, bu boyutu satan ${variantHistory.compatibleOfferCount} mağazanın ${variantHistory.contributingOfferCount} tanesinin verisini içeriyor.`
      : null;
  const variantBest = variantMode?.best ?? null;
  // Karar 0372: güncel olarak doğrulanamayan fiyat "son görülen" diye sunulur. Varyantta seçili
  // boyutun gözlemi yoksa (ya da seçim yoksa) ürünün son gözlemi esas alınır.
  const sightingPoints =
    variantMode && historyObservations.length === 0
      ? (await getPriceHistory(db, product.productId, HISTORY_FETCH_DAYS)).map((point) => ({
          date: point.date,
          priceMinor: point.minPriceKurus,
        }))
      : historyObservations;
  const sighting = unverifiedSighting(
    sightingPoints,
    todayIso,
    foreignHeadline?.sourceStatus === "not_current",
  );
  // Doğrulanamayan fiyat "en uygun" diye sunulmaz: rozet yalnızca gözlenen sırayı anlatır.
  const bestOfferLabel = sighting ? "Son görülen en düşük fiyat" : "En uygun fiyat";
  const seenOn = sighting?.observedOn
    ? `${formatHistoryDate(sighting.observedOn)} tarihinde gözlendi`
    : null;
  const variantFieldLabel = variantMode?.options.every((option) => option.key.startsWith("beden:"))
    ? "Beden"
    : "Boyut";
  const selectedOption = variantMode?.options.find((o) => o.key === variantMode.selectedKey);
  const variantRows = variantMode?.rows ?? [];
  const variantOfferCount = new Set(variantRows.map((row) => row.offerId)).size;
  // Teklif var ama hiçbiri satılmıyor (stok bilinmiyorsa "yok" sayılmaz; karar 0130).
  const soldOut = merchantOffers.length > 0 && merchantOffers.every(isKnownOutOfStock);
  const sizeOptionLabel = (sizeNorm: string) =>
    sizeOptions.find((size) => size.sizeNorm === sizeNorm)?.sizeLabel ?? sizeNorm;

  // Mobil sabit çubuk (karar 0372): sayfadaki birincil çıkışla aynı teklif, adres ve görünüm.
  const barOffer = variantMode ? variantBest : primaryOffer;
  const bar = barOffer
    ? {
        label: sighting ? "Son görülen fiyat" : "En uygun teklif",
        price: formatTRY("priceKurus" in barOffer ? barOffer.priceKurus : barOffer.currentPrice),
        href: `/git/${barOffer.offerId}?surface=product_primary`,
        rel: "noopener noreferrer",
        text: exitLabel(barOffer),
        soldOut: isKnownOutOfStock(barOffer),
      }
    : foreignHeadline
      ? {
          label: sighting ? "Son görülen fiyat" : "Yurt dışı teklifi",
          price: formatMinorWithCurrency(foreignHeadline.priceMinor, foreignHeadline.currency),
          href: `/git/${foreignHeadline.offerId}?surface=product_primary`,
          rel: "nofollow sponsored noopener",
          text: `${foreignHeadline.merchantName} sayfasında aç`,
          soldOut: false,
        }
      : null;

  return (
    <div className={styles.page}>
      {productStructuredData ? (
        <script
          type="application/ld+json"
          // biome-ignore lint/security/noDangerouslySetInnerHtml: schema.org JSON-LD; baslik merchant feed'inden gelir, serializeJsonLd </script> kacisini engeller.
          dangerouslySetInnerHTML={{ __html: serializeJsonLd(productStructuredData) }}
        />
      ) : null}

      <ProductAnalytics
        itemId={product.productId}
        itemName={product.title}
        itemCategory={product.categoryName ?? null}
        storeName={primaryOffer?.merchantName ?? null}
      />

      <CategoryTrail names={categoryTrail} />

      <div className={styles.hero}>
        {/* 1. Ürün görseli (galeri; karar 0073) */}
        <ProductGalleryClient
          title={product.title}
          images={gallery.images.map(({ url, width, height }) => ({ url, width, height }))}
          aliexpressVariants={isAliExpressImageVariantsEnabled()}
        />

        <div className={styles.summary}>
          {/* 2. Marka, başlık */}
          <div className={styles.titleBlock}>
            {product.brandName ? <p className={styles.brand}>{product.brandName}</p> : null}
            <ExpandableTitle title={product.title} />
          </div>

          <div className={styles.priceBlock}>
            {/* 3. Fiyat farkı bloğu. Varyant modunda: seçili varyantın en uygun
                teklifi; seçim yoksa karşılaştırma değil "Başlangıç fiyatı". */}
            {variantMode ? (
              variantBest && selectedOption ? (
                <>
                  {sighting ? <p className={styles.seenLabel}>Son görülen fiyat</p> : null}
                  <PriceDiffBlock
                    currentPriceKurus={variantBest.priceKurus}
                    listPriceKurus={variantBest.listPriceKurus}
                    savingLabel={(saving) => `${formatTRY(saving)} tasarruf`}
                    listPriceLabel="Liste fiyatı"
                    {...(sighting
                      ? {}
                      : { currentPriceLabel: `En uygun teklif, ${selectedOption.label}` })}
                  />
                  {unitPriceLabel(variantBest) ? (
                    <p className={styles.variantHint}>{unitPriceLabel(variantBest)}</p>
                  ) : null}
                </>
              ) : (
                <div className={styles.startingPrice}>
                  <p className={styles.startingLabel}>
                    {sighting ? "Son görülen fiyat" : "Başlangıç fiyatı"}
                  </p>
                  <p className={styles.startingValue}>
                    {formatTRY(variantMode.startingPriceKurus)}
                  </p>
                  <p className={styles.variantHint}>
                    {variantMode.selectedMissing
                      ? `Seçtiğin ${variantFieldLabel.toLocaleLowerCase("tr-TR")} şu an hiçbir mağazada yok. Başka bir seçenek dene.`
                      : `Fiyat ${variantFieldLabel.toLocaleLowerCase("tr-TR")} seçimine göre değişir. Karşılaştırmak için bir seçenek seç.`}
                  </p>
                </div>
              )
            ) : cheapest ? (
              <>
                {sighting ? <p className={styles.seenLabel}>Son görülen fiyat</p> : null}
                <PriceDiffBlock
                  currentPriceKurus={cheapest.currentPrice}
                  listPriceKurus={cheapest.listPrice}
                  savingLabel={(saving) => `${formatTRY(saving)} tasarruf`}
                  listPriceLabel="Liste fiyatı"
                  {...(sighting ? {} : { currentPriceLabel: "En uygun teklif" })}
                />
              </>
            ) : foreignHeadline ? (
              <div className={styles.startingPrice}>
                <p className={styles.startingLabel}>
                  {sighting ? "Yurt dışı teklifi · Son görülen fiyat" : "Yurt dışı teklifi"}
                </p>
                <p className={styles.startingValue}>
                  {formatMinorWithCurrency(foreignHeadline.priceMinor, foreignHeadline.currency)}
                </p>
                <p className={styles.variantHint}>
                  {`${approxTryText(foreignHeadline) ?? "Güncel kur olmadığı için TL karşılığı verilmiyor."} Kargo, gümrük ve vergi belirsiz. TL tutarı kesin mağaza satış fiyatı değildir.`}
                  {usesLiveFx(foreignHeadline) ? (
                    <>
                      {" "}
                      <FxCredit />
                    </>
                  ) : null}
                </p>
              </div>
            ) : (
              <p className={styles.noOffers}>
                {unverifiedForeign && unverifiedForeign.count > 0
                  ? `Güncel fiyat doğrulanamadı.${
                      unverifiedForeign.lastConfirmedAt
                        ? ` Yurt dışı teklifi en son ${trDateTime(unverifiedForeign.lastConfirmedAt)} tarihinde görüldü.`
                        : ""
                    }`
                  : "Şu an bu ürün için mağaza fiyatı yok."}
              </p>
            )}

            {/* 12. Kaynak + son güncelleme - design.md: "Fiyatın yanında güncellenme zamanı yazılır". */}
            <div className={styles.priceMeta}>
              {foreignHeadline ? (
                <>
                  <UpdatedAt text={`Kaynak: ${foreignHeadline.merchantName}`} />
                  {/* Son fiyat kaydı ile kaynakta son görülme ayrı söylenir; son sürümde olmayan
                      teklif güncel diye sunulmaz (fiyat yine de gizlenmez). */}
                  {foreignOfferTimeNotes(foreignHeadline, trDateTime).map((note) => (
                    <UpdatedAt key={note} text={note} />
                  ))}
                </>
              ) : sighting ? (
                <UpdatedAt
                  text={[primaryOffer?.merchantName, seenOn].filter(Boolean).join(" · ")}
                />
              ) : product.priceUpdatedAt ? (
                <UpdatedAt
                  text={`${primaryOffer ? `${primaryOffer.merchantName} · ` : ""}${formatSure(product.priceUpdatedAt, now)} önce güncellendi`}
                />
              ) : null}
            </div>

            {/* Karar 0168: fiyat geçmişi özeti fiyatın hemen altında, tek tıkla bölüme gider. */}
            {showHistory && !variantMode ? (
              <PriceHistorySummary
                points={historyObservations}
                currency={historyCurrency}
                today={todayIso}
                horizonDays={historyHorizonDays}
                unverified={foreignHeadline?.sourceStatus === "not_current"}
              />
            ) : variantMode ? (
              <a className={styles.compareLink} href="#fiyat-gecmisi">
                Fiyat geçmişini gör
              </a>
            ) : null}

            {/* 4. Fiyat konumu cümlesi */}
            <PricePositionText lines={positionLines} />

            {/* 5. Sahte indirim notu */}
            {listPriceNoteText ? <ListPriceNote text={listPriceNoteText} /> : null}
          </div>

          {/* Birincil çıkış: stokta olan en uygun teklif (tek teklifte o teklif).
              Mağaza listesi tek teklifte gizlendiği için (pages.md) görünen çıkış budur. */}
          {/* Varyant modu: seçim + birincil çıkış yalnızca uyumlu teklife. */}
          {variantMode ? (
            <div className={styles.fieldGroup} id="secenekler">
              <p id="varyant-baslik" className={styles.fieldLabel}>
                {variantFieldLabel}
              </p>
              {/* biome-ignore lint/a11y/noRedundantRoles: list-style: none WebKit/VoiceOver'da liste rolunu dusurur. */}
              <ul className={styles.variantList} role="list" aria-labelledby="varyant-baslik">
                {variantMode.options.map((option) => (
                  <li key={option.key}>
                    {/* Kaydırma konumu korunur; ön yükleme yok (sunucu bakma kaydı yazar). */}
                    <Link
                      href={`/urun/${product.slug}?boyut=${encodeURIComponent(option.key)}`}
                      scroll={false}
                      prefetch={false}
                      className={styles.variantOption}
                      aria-current={option.key === variantMode.selectedKey ? "true" : undefined}
                      rel="nofollow"
                    >
                      <span data-reserve-label={option.label}>{option.label}</span>
                      <span
                        className={
                          option.inStock || option.stockUnknown
                            ? styles.variantMeta
                            : styles.variantUnavailable
                        }
                      >
                        {option.inStock || option.stockUnknown
                          ? `${formatTRY(option.minPriceKurus)}'den`
                          : "Şu an stokta yok"}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {variantMode ? (
            variantBest ? (
              <div className={styles.primaryOffer}>
                {isKnownOutOfStock(variantBest) ? <SoldOutNotice /> : null}
                <a
                  href={`/git/${variantBest.offerId}?surface=product_primary`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={isKnownOutOfStock(variantBest) ? styles.checkCta : styles.primaryCta}
                >
                  {exitLabel(variantBest)}
                </a>
                <p className={styles.primaryMeta}>
                  <span>{offerTotalLabel(variantBest)}</span>
                  {variantBest.stockUnknown && !variantBest.inStock ? (
                    <span className={styles.stockUnknown}>{STOCK_UNKNOWN_LABEL}</span>
                  ) : null}
                </p>
                {variantOfferCount > 1 ? (
                  <a href="#magazalar" className={styles.compareLink}>
                    {`${variantOfferCount} mağazanın fiyatını karşılaştır`}
                  </a>
                ) : null}
                <p className={styles.notice}>{HOME_COPY.affiliateNotice}</p>
              </div>
            ) : null
          ) : primaryOffer ? (
            <div className={styles.primaryOffer}>
              {isKnownOutOfStock(primaryOffer) ? <SoldOutNotice /> : null}
              {/* attribution: CLAUDE.md kural 8 - dogrudan offer.url'e degil, /git uzerinden. */}
              <a
                href={`/git/${primaryOffer.offerId}?surface=product_primary`}
                target="_blank"
                rel="noopener noreferrer"
                className={isKnownOutOfStock(primaryOffer) ? styles.checkCta : styles.primaryCta}
              >
                {exitLabel(primaryOffer)}
              </a>
              <p className={styles.primaryMeta}>
                <span>{offerTotalLabel(primaryOffer)}</span>
                {primaryOffer.stockUnknown && !primaryOffer.inStock ? (
                  <span className={styles.stockUnknown}>{STOCK_UNKNOWN_LABEL}</span>
                ) : null}
              </p>
              {showOffers ? (
                <a href="#magazalar" className={styles.compareLink}>
                  {`${merchantOffers.length} mağazanın fiyatını karşılaştır`}
                </a>
              ) : null}
              {/* design.md envanteri: affiliate bildirimi çıkış öncesi ve altbilgide. */}
              <p className={styles.notice}>{HOME_COPY.affiliateNotice}</p>
            </div>
          ) : foreignHeadline ? (
            <div className={styles.primaryOffer}>
              {/* attribution: kural 8 - /git uzerinden; TRY disi tutar click'e yazilmaz (0113). */}
              <a
                href={`/git/${foreignHeadline.offerId}?surface=product_primary`}
                target="_blank"
                rel="nofollow sponsored noopener"
                className={styles.primaryCta}
              >
                {`${foreignHeadline.merchantName} sayfasında aç`}
              </a>
              <p className={styles.notice}>{HOME_COPY.affiliateNotice}</p>
            </div>
          ) : null}

          {/* Varyant modu stok alarmı (0037): ayrı bir seçici yok, ?boyut= seçimi. */}
          {variantMode &&
          selectedOption &&
          !selectedOption.inStock &&
          !selectedOption.stockUnknown ? (
            <VariantRestockClient
              key={selectedOption.key}
              productId={product.productId}
              sizeNorm={alertSizeNormForVariant(selectedOption.key)}
              label={selectedOption.label}
              initialCreated={
                userState?.sizeAlerts.includes(alertSizeNormForVariant(selectedOption.key)) ?? false
              }
            />
          ) : null}
          {variantMode?.selectedMissing ? (
            <p className={styles.variantHint}>
              Bu seçenek hiçbir mağazada listelenmediği için stok alarmı kurulamaz.
            </p>
          ) : null}

          {/* 6. Beden seçici + rozet (varyant modunda seçici yukarıda) */}
          {variantMode ? null : (
            <SizeSelectorClient
              productId={product.productId}
              sizes={sizeOptions.map((size) => ({
                sizeNorm: size.sizeNorm,
                label: size.sizeLabel ?? size.sizeNorm,
                available: size.inStock,
              }))}
              alertedSizes={(userState?.sizeAlerts ?? []).map((sizeNorm) => ({
                sizeNorm,
                label: sizeOptionLabel(sizeNorm),
              }))}
            />
          )}

          {/* 8. Kaydet / alarm kur */}
          <ProductActionsClient
            key={product.productId}
            productId={product.productId}
            returnPath={`/urun/${product.slug}${
              requestedVariant ? `?boyut=${encodeURIComponent(requestedVariant)}` : ""
            }`}
            itemName={product.title}
            itemCategory={product.categoryName ?? null}
            storeName={primaryOffer?.merchantName ?? null}
            soldOut={soldOut}
            initialSaved={userState?.saved ?? false}
            initialPriceDropTargetKurus={userState?.priceDropTargetKurus ?? null}
            initialRestockAlert={userState?.restockAlert ?? false}
            currentPriceKurus={alertReferencePriceKurus(merchantOffers)}
            sighting={sighting}
            variantPriced={variantMode !== null}
            pendingTargetKurus={user ? readPendingTarget(alarm) : null}
          >
            {/* Paylaşım: kanonik adres (seçili beden, oturum ya da takip parametresi yok). */}
            <ShareButtonClient
              url={`${siteUrl ?? ""}/urun/${product.slug}`}
              title={product.title}
              subject="product"
            />
          </ProductActionsClient>

          {user && canReport(user.id) ? (
            <ReportProblemClient productId={product.productId} />
          ) : null}

          {/* 9. Renkler: seçili olan ve diğerleri */}
          <ColorSwatches
            current={{ color: product.color, imageUrl: product.primaryImageUrl }}
            variants={colorVariants.map((variant) => ({
              href: `/urun/${variant.slug}`,
              color: variant.color,
              imageUrl: variant.primaryImageUrl,
            }))}
            label="Renk"
            labelAs="h2"
          />
        </div>
      </div>

      {/* 7. Mağaza listesi, varyant modu: seçiliyse yalnızca uyumlu satırlar
          ve "En uygun fiyat"; seçim yoksa her satır kendi boyutuyla, rozet yok. */}
      {variantMode &&
      variantRows.length > 0 &&
      (variantOfferCount > 1 || !variantMode.selectedKey) ? (
        <Section
          spacing="compact"
          id="magazalar"
          aria-labelledby="magazalar-baslik"
          className={styles.offers}
        >
          <div className={styles.sectionHeader}>
            <h2 id="magazalar-baslik" className={styles.sectionTitle}>
              {selectedOption ? `Mağaza fiyatları, ${selectedOption.label}` : "Mağaza fiyatları"}
            </h2>
            <p className={styles.sectionMeta}>{`${variantOfferCount} mağaza`}</p>
          </div>
          <MerchantList
            aria-labelledby="magazalar-baslik"
            offers={variantRows.map((row, index) => {
              const note = unitPriceLabel(row);
              return {
                rowKey: row.rowKey,
                offerId: row.offerId,
                merchantName: row.merchantName,
                ...(variantMode.selectedKey
                  ? {}
                  : { variantLabel: row.variantLabel ?? "Boyutu belirtilmemiş" }),
                ...(note ? { note } : {}),
                totalLabel: formatTRY(row.effectiveTotal),
                shippingLabel: offerShippingLabel(row),
                inStock: row.inStock,
                stockUnknown: row.stockUnknown,
                exitHref: `/git/${row.offerId}?surface=compare&pos=${index + 1}`,
                exitLabel: exitLabel(row),
              };
            })}
            outOfStockLabel="Şu an stokta yok"
            inStockLabel="Stokta"
            unknownStockLabel={STOCK_UNKNOWN_LABEL}
            {...(variantBest && !isKnownOutOfStock(variantBest)
              ? { bestOfferLabel, bestOfferId: variantBest.offerId }
              : {})}
          />
          <p className={styles.disclaimer}>
            {variantMode.selectedKey
              ? `Fiyatlar kargo dahil toplamdır, yalnızca bu seçenek için en uygundan sıralanır. ${HOME_COPY.priceDisclaimer} ${HOME_COPY.affiliateNotice}`
              : `Fiyatlar seçeneğe göre gruplanır; farklı boyutlar birbirinin daha uygun alternatifi değildir. ${HOME_COPY.priceDisclaimer} ${HOME_COPY.affiliateNotice}`}
            {foreignOffers.some(usesLiveFx) ? (
              <>
                {" "}
                <FxCredit />
              </>
            ) : null}
          </p>
        </Section>
      ) : null}

      {/* 7. Mağaza listesi - tek teklif varsa atlanır (pages.md), noindex D6'nın işi */}
      {!variantMode && showOffers ? (
        <Section
          spacing="compact"
          id="magazalar"
          aria-labelledby="magazalar-baslik"
          className={styles.offers}
        >
          <div className={styles.sectionHeader}>
            <h2 id="magazalar-baslik" className={styles.sectionTitle}>
              Mağaza fiyatları
            </h2>
            <p className={styles.sectionMeta}>{`${merchantOffers.length} mağaza`}</p>
          </div>
          <MerchantList
            aria-labelledby="magazalar-baslik"
            offers={merchantOffers.map((offer, index) => ({
              offerId: offer.offerId,
              merchantName: offer.merchantName,
              totalLabel: formatTRY(offer.effectiveTotal),
              shippingLabel: offerShippingLabel(offer),
              inStock: offer.inStock,
              stockUnknown: offer.stockUnknown ?? false,
              exitHref: `/git/${offer.offerId}?surface=compare&pos=${index + 1}`,
              exitLabel: exitLabel(offer),
            }))}
            outOfStockLabel="Şu an stokta yok"
            inStockLabel="Stokta"
            unknownStockLabel={STOCK_UNKNOWN_LABEL}
            {...(soldOut ? {} : { bestOfferLabel, bestOfferId: primaryOffer?.offerId ?? 0 })}
          />
          <p className={styles.disclaimer}>
            {`Fiyatlar kargo dahil toplamdır, en uygundan sıralanır. ${HOME_COPY.priceDisclaimer} ${HOME_COPY.affiliateNotice}`}
          </p>
        </Section>
      ) : null}

      {/* 7b. Yurt dışı teklifleri: TL listesine ve fiyat sıralamasına GİRMEZ (karar 0121). */}
      {showForeignList ? (
        <Section
          spacing="compact"
          id="yurt-disi"
          aria-labelledby="yurt-disi-baslik"
          className={styles.offers}
        >
          <div className={styles.sectionHeader}>
            <h2 id="yurt-disi-baslik" className={styles.sectionTitle}>
              Yurt dışı teklifi
            </h2>
          </div>
          {/* biome-ignore lint/a11y/noRedundantRoles: list-style: none WebKit/VoiceOver'da liste rolunu dusurur. */}
          <ul className={styles.foreignList} role="list" aria-labelledby="yurt-disi-baslik">
            {foreignOffers.map((offer) => (
              <li key={offer.offerId} className={styles.foreignItem}>
                <p className={styles.foreignPrice}>
                  {formatMinorWithCurrency(offer.priceMinor, offer.currency)}
                  {approxTryText(offer) ? ` · ${approxTryText(offer)}` : ""}
                </p>
                <p className={styles.sectionMeta}>
                  {`${offer.merchantName} · ${foreignOfferTimeNotes(offer, trDateTime).join(" · ")}`}
                </p>
                <a
                  className={styles.foreignLink}
                  href={`/git/${offer.offerId}?surface=feed_offers`}
                  rel="nofollow sponsored noopener"
                >
                  {`${offer.merchantName} sayfasında aç`}
                </a>
              </li>
            ))}
          </ul>
          <p className={styles.disclaimer}>
            {`Fiyat mağazanın para birimiyle verilir; TL tutarı mağazanın kesin satış fiyatı değildir; kaynağı ve zamanı belirtilen kurla hesaplanır. Kargo, gümrük ve vergi belirsizdir, bu yüzden bu teklif fiyat sıralamasına girmez. ${HOME_COPY.affiliateNotice}`}
          </p>
        </Section>
      ) : null}

      {/* 11. Fiyat geçmişi (karar 0168): açık bölüm, etkileşimli grafik. Varyant modunda
          yalnızca seçili varyantın geçmişi (0037); seçim yoksa dürüst durum. */}
      <Section
        spacing="compact"
        id="fiyat-gecmisi"
        aria-labelledby="fiyat-gecmisi-baslik"
        className={styles.history}
      >
        <div className={styles.sectionHeader}>
          <h2 id="fiyat-gecmisi-baslik" className={styles.sectionTitle}>
            Fiyat geçmişi
          </h2>
        </div>
        {showHistory ? (
          <PriceHistoryClient
            points={historyObservations}
            currency={historyCurrency}
            today={todayIso}
            horizonDays={historyHorizonDays}
            unverified={foreignHeadline?.sourceStatus === "not_current"}
            coverageNote={historyCoverageNote}
          />
        ) : (
          <p className={styles.historyText}>
            {variantMode
              ? selectedOption
                ? `${selectedOption.label} için henüz yeterli fiyat geçmişi yok.`
                : "Fiyat geçmişi, bir boyut seçildiğinde yalnızca o boyut için gösterilir."
              : "Bu ürün için henüz fiyat gözlemi yok."}
          </p>
        )}
      </Section>

      {/* 10. Alternatif şeridi */}
      {alternatives.length > 0 ? (
        <Section spacing="compact" aria-labelledby="alternatifler-baslik">
          <div className={styles.sectionHeader}>
            <h2 id="alternatifler-baslik" className={styles.sectionTitle}>
              Daha uygun fiyatlı alternatifler
            </h2>
          </div>
          {/* biome-ignore lint/a11y/noRedundantRoles: list-style: none WebKit/VoiceOver'da liste rolunu dusurur. */}
          <ul className={styles.altList} role="list" aria-labelledby="alternatifler-baslik">
            {alternatives.map((alt) => (
              <li key={alt.productId}>
                {/* AlternativeProduct'ta offerCount yok (C2 kapsami) - TRY kartta meta satiri
                    cizilmez; yurt disi kartta kur/kargo notu (karar 0129). */}
                <ProductCard
                  href={`/urun/${alt.slug}`}
                  title={alt.title}
                  imageUrl={alt.primaryImageUrl}
                  {...cardPriceProps(alt)}
                  brand={alt.brandName}
                />
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      {/* Son çocuk ve `sticky`: akışta yer tutar, altbilginin üstüne binmez. */}
      {bar ? (
        <section className={styles.buyBar} aria-label="Fiyat ve mağaza">
          <div className={styles.buyBarInfo}>
            <span className={styles.buyBarLabel}>
              {bar.soldOut ? "Şu an stokta yok" : bar.label}
            </span>
            <span className={`${styles.buyBarPrice} tabular-nums`}>{bar.price}</span>
          </div>
          <a
            href={bar.href}
            target="_blank"
            rel={bar.rel}
            className={bar.soldOut ? styles.checkCta : styles.primaryCta}
          >
            {bar.text}
          </a>
          <p className={styles.buyBarNotice}>
            {[seenOn, "Komisyon kazanabiliriz."].filter(Boolean).join(" · ")}
          </p>
        </section>
      ) : variantMode ? (
        <section className={styles.buyBar} aria-label="Fiyat ve mağaza">
          <div className={styles.buyBarInfo}>
            <span className={styles.buyBarLabel}>
              {sighting ? "Son görülen fiyat" : "Başlangıç fiyatı"}
            </span>
            <span className={`${styles.buyBarPrice} tabular-nums`}>
              {formatTRY(variantMode.startingPriceKurus)}
            </span>
          </div>
          <a href="#secenekler" className={styles.checkCta}>
            Seçenek seç
          </a>
        </section>
      ) : null}
    </div>
  );
}

function CategoryTrail({ names }: { names: readonly string[] }) {
  if (names.length === 0) return null;
  return (
    // Kategori sayfası yok: adlar düz metin, yalnızca ana sayfa bağlantıdır.
    <nav className={styles.trail} aria-label="Kategori izi">
      <ol>
        <li>
          <a href="/">Ana sayfa</a>
        </li>
        {names.map((name) => (
          <li key={name}>{name}</li>
        ))}
      </ol>
    </nav>
  );
}

/**
 * Yükleniyor görünümü (karar 0392): sayfayla aynı kutular (iz, galeri çerçevesi, marka, başlık,
 * fiyat, birincil eylem), böylece içerik gelince yerleşim kaymaz.
 */
function ProductSkeleton({
  title,
  brandName,
  categoryTrail,
}: {
  title: string;
  brandName: string | null;
  categoryTrail: readonly string[];
}) {
  return (
    <div className={styles.page} aria-busy="true">
      <CategoryTrail names={categoryTrail} />
      <div className={styles.hero}>
        <div className={styles.media}>
          <div className={styles.mediaFrame}>
            <div className={styles.mediaPlaceholder} aria-hidden="true" />
          </div>
        </div>
        <div className={styles.summary}>
          <div className={styles.titleBlock}>
            {brandName ? <p className={styles.brand}>{brandName}</p> : null}
            <ExpandableTitle title={title} />
          </div>
          <VisuallyHidden>Fiyatlar yükleniyor</VisuallyHidden>
          <div className={styles.priceBlock} aria-hidden="true">
            <div className={`${styles.skeletonBlock} ${styles.skeletonPrice}`} />
            <div className={`${styles.skeletonBlock} ${styles.skeletonLine}`} />
          </div>
          <div className={`${styles.skeletonBlock} ${styles.skeletonButton}`} aria-hidden="true" />
        </div>
      </div>
    </div>
  );
}
