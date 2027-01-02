import {
  type ForeignPrice,
  formatMinorWithCurrency,
  isAliExpressImageVariantsEnabled,
} from "@arilla/core";
import {
  formatTRY,
  ProductCard,
  type ProductCardProps,
  ProductCardSkeleton,
  VisuallyHidden,
} from "@arilla/ui";
import type { ReactNode } from "react";
import { SaveHeart } from "../../favorites/saved-products.tsx";
import { cardTitles } from "../card-titles.ts";
import { FX_NOT_STORE_PRICE, FxCredit, fxRateNote } from "../fx-display.tsx";
import styles from "./search.module.css";

/** docs/copy.md `search.offer_count`. */
export function offerCountLabel(count: number): string {
  return `${count} mağaza`;
}

/** docs/copy.md `offers.source_international`, `offers.rate_note`, `offers.no_rate`, `offers.shipping_unknown`. */
const FOREIGN_CARD_COPY = {
  source: "Yurt dışı",
  noRate: "TL karşılığı için güncel kur yok",
  shippingUnknown: "Kargo ve vergi belirsiz",
} as const;

/**
 * Kartin fiyat/mağaza satiri. Karar 0129: secilen teklif yurt disiysa yaklasik TL
 * `minPrice`'a VERILMEZ (kesin fiyat gibi gorunmesin):
 * "1.234 TL · 30,00 USD", "Yurt dışı" rozeti, kur tarihi ve kargo/vergi belirsizligi.
 */
export function cardPriceProps(
  item: {
    minPrice: number | null;
    priceFromVariants?: boolean;
    /** Verilmezse (alternatif seridi) TRY kartta magaza sayisi satiri cizilmez. */
    offerCount?: number;
    foreignPrice?: ForeignPrice;
    /** Karar 0131: secilen teklifin magazasi (kaynak magaza). */
    merchantName?: string | null;
  },
  options: {
    /** Sohbet: yurt dışı kartta yalnızca mağaza adı ("AliExpress"); "Yurt dışı" öneki yok. */
    merchantOnlySource?: boolean;
  } = {},
): Pick<
  ProductCardProps,
  "minPrice" | "priceFrom" | "priceLabel" | "sourceLabel" | "offerCount" | "offerCountLabel"
> {
  const foreign = item.foreignPrice;
  const fxDate = foreign?.fxDate ?? null;
  const merchant = item.merchantName?.trim() || null;
  const foreignSource = merchant
    ? options.merchantOnlySource
      ? merchant
      : `${FOREIGN_CARD_COPY.source} · ${merchant}`
    : FOREIGN_CARD_COPY.source;
  // Karar 0132: kur yoksa yaklaşık TL yok; tutar yalnızca kendi para birimiyle.
  if (foreign && (fxDate === null || item.minPrice === null)) {
    return {
      minPrice: null,
      priceLabel: formatMinorWithCurrency(foreign.originalMinor, foreign.currency),
      sourceLabel: foreignSource,
      offerCount: item.offerCount ?? 0,
      offerCountLabel: () => `${FOREIGN_CARD_COPY.noRate} · ${FOREIGN_CARD_COPY.shippingUnknown}`,
    };
  }
  if (!foreign || fxDate === null || item.minPrice === null) {
    // Tek magazali urunde "1 mağaza" yerine magazanin kendisi (kaynak magaza).
    const label =
      merchant && item.offerCount !== undefined && item.offerCount <= 1
        ? () => merchant
        : offerCountLabel;
    return {
      minPrice: item.minPrice,
      priceFrom: item.priceFromVariants ?? false,
      ...(item.offerCount === undefined
        ? {}
        : { offerCount: item.offerCount, offerCountLabel: label }),
    };
  }
  const original = formatMinorWithCurrency(foreign.originalMinor, foreign.currency);
  const rateNote = fxRateNote({ source: foreign.fxSource, date: fxDate, at: foreign.fxAt });
  const meta = `${rateNote} · ${FOREIGN_CARD_COPY.shippingUnknown}`;
  return {
    minPrice: null,
    priceLabel: `${formatTRY(item.minPrice)} · ${original}`,
    sourceLabel: foreignSource,
    offerCount: item.offerCount ?? 0,
    offerCountLabel: () => meta,
  };
}

/** docs/copy.md `search.result_count` - binlik ayraçlı ("1.240 sonuç"). */
/**
 * Karar 0129: `capped` iken toplam sınırlı aday kümesinin içinden sayılmıştır;
 * gerçek eşleşme daha fazladır ("1.000+ sonuç").
 */
export function resultCountLabel(count: number, capped = false): string {
  return `${count.toLocaleString("tr-TR")}${capped ? "+" : ""} sonuç`;
}

/**
 * `SearchResultItem` ve `VisualSearchItem`'in kartta gösterilen ortak alt
 * kümesi. `brandName` yalnızca metin aramasında var; görsel arama tipinde
 * yok, uydurulmaz.
 */
export interface ResultGridItem {
  productId: number;
  slug: string;
  title: string;
  primaryImageUrl: string | null;
  minPrice: number | null;
  /** 0037: kart fiyati varyantlar arasi baslangic fiyati mi. */
  priceFromVariants?: boolean;
  offerCount: number;
  brandName?: string | null;
  /** Karar 0129: secilen teklif yurt disiysa; `minPrice` o zaman yaklasik TL'dir. */
  foreignPrice?: ForeignPrice;
  /** Karar 0131: kaynak magaza. */
  merchantName?: string | null;
}

/** İlk ekrandaki (mobilde ilk iki satır) görseller gecikmeden yüklenir. */
const EAGER_IMAGE_COUNT = 4;

/** docs/pages.md "/ara" sonuç ızgarası: 2/3/4/5 sütun, liste semantiği. */
export function ResultGrid({
  items,
  labelledBy,
  extra,
}: {
  items: readonly ResultGridItem[];
  labelledBy?: string;
  /** Aynı ızgaranın sonuna eklenen `<li>`ler (karar 0106: internet kartları). */
  extra?: ReactNode;
}) {
  // Karar 0167: bayrak istek başına sunucuda okunur (varsayılan kapalı).
  const aliexpressVariants = isAliExpressImageVariantsEnabled();
  const titles = cardTitles(items);
  const showFxCredit = items.some((item) => item.foreignPrice?.fxSource === "exchangerate_dev");
  return (
    <>
      {/* biome-ignore lint/a11y/noRedundantRoles: list-style: none WebKit/VoiceOver'da liste rolünü düşürür. */}
      <ul className={styles.grid} role="list" aria-labelledby={labelledBy}>
        {items.map((item, index) => (
          <li key={item.productId} className={styles.gridItem}>
            <ProductCard
              href={`/urun/${item.slug}`}
              title={item.title}
              displayTitle={titles.get(item.productId)}
              quiet
              action={<SaveHeart productId={item.productId} title={item.title} />}
              brand={item.brandName ?? null}
              imageUrl={item.primaryImageUrl}
              imageLoading={index < EAGER_IMAGE_COUNT ? "eager" : "lazy"}
              aliexpressVariants={aliexpressVariants}
              {...cardPriceProps(item)}
            />
          </li>
        ))}
        {extra}
      </ul>
      {showFxCredit ? (
        <p className={styles.fxCredit}>
          {FX_NOT_STORE_PRICE} <FxCredit />
        </p>
      ) : null}
    </>
  );
}

const SKELETON_COUNT = 12;

/**
 * Yalnizca sonuca bagli bolgenin iskeleti (sayi, sekmeler, izgara). Sayfa
 * kabugu, arama kutusu ve netlestirme sorusu yerinde kalir; sonuc gelince
 * yalnizca bu alan degisir. Mobilde ilk iki satir kadar kart yeter.
 */
export function ResultsRegionSkeleton({ statusLabel }: { statusLabel: string }) {
  return (
    <>
      <VisuallyHidden as="p" role="status">
        {statusLabel}
      </VisuallyHidden>
      <div className={`${styles.skeletonBar} ${styles.skeletonCount}`} aria-hidden="true" />
      <div className={styles.skeletonTabs} aria-hidden="true">
        <div className={styles.skeletonTab} />
        <div className={styles.skeletonTab} />
        <div className={styles.skeletonTab} />
      </div>
      <div className={styles.grid} aria-hidden="true">
        {Array.from({ length: 8 }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: sabit sayıda, sırasız iskelet kartı.
          <ProductCardSkeleton key={i} quiet />
        ))}
      </div>
    </>
  );
}

/**
 * docs/pages.md: "Yükleniyor: iskelet kart, spinner değil." Kartlar
 * dekoratif; ekran okuyucuya tek bir durum cümlesi söylenir.
 */
export function ResultsSkeleton({
  statusLabel,
  showTabs = true,
}: {
  statusLabel: string;
  /** Görsel aramada sıralama sekmesi yok; yer tutucusu da çizilmez. */
  showTabs?: boolean;
}) {
  return (
    <div className={styles.page}>
      <VisuallyHidden as="p" role="status">
        {statusLabel}
      </VisuallyHidden>
      <div className={styles.header} aria-hidden="true">
        <div className={`${styles.skeletonBar} ${styles.skeletonTitle}`} />
        <div className={`${styles.skeletonBar} ${styles.skeletonCount}`} />
      </div>
      {showTabs ? (
        <div className={styles.skeletonTabs} aria-hidden="true">
          <div className={styles.skeletonTab} />
          <div className={styles.skeletonTab} />
          <div className={styles.skeletonTab} />
        </div>
      ) : null}
      <div className={styles.grid} aria-hidden="true">
        {Array.from({ length: SKELETON_COUNT }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: sabit sayıda, sırasız iskelet kartı.
          <ProductCardSkeleton key={i} quiet />
        ))}
      </div>
    </div>
  );
}
