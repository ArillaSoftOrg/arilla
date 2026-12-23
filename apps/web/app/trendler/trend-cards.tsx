import { TREND_THUMBNAIL_COUNT, type TrendSummary } from "@arilla/core";
import { formatStartingPrice, TrendCollectionCard } from "@arilla/ui";
import { moreProductsLabel } from "./trend-copy.ts";
import styles from "./trendler.module.css";

/** `/trendler/<slug>` - tek yerden uretilir (kart, ana sayfa ve testler ayni adresi kullanir). */
export function trendHref(slug: string): string {
  return `/trendler/${slug}`;
}

/** Ilk ekrandaki (ilk satir) kapaklar gecikmeden yuklenir. */
const EAGER_COVER_COUNT = 3;

function TrendCardItem({
  trend,
  eager,
  highPriority,
  variant,
}: {
  trend: TrendSummary;
  eager: boolean;
  highPriority: boolean;
  variant: "default" | "editorial";
}) {
  return (
    <li className={styles.gridItem}>
      <TrendCollectionCard
        id={String(trend.id)}
        title={trend.title}
        description={trend.description}
        href={trendHref(trend.slug)}
        heroImageUrl={trend.heroImageUrl}
        heroImageCandidates={trend.heroCandidates}
        // Baslik baglantisi zaten adi tasir; kapak dekoratif.
        heroImageAlt=""
        heroImageLoading={eager ? "eager" : "lazy"}
        heroImageFetchPriority={highPriority ? "high" : undefined}
        variant={variant}
        products={trend.thumbnails.map((thumb) => ({
          id: String(thumb.productId),
          title: thumb.title,
          brand: thumb.brandName ?? undefined,
          imageUrl: thumb.imageUrl,
          imageAlt: "",
        }))}
        productsVisible={TREND_THUMBNAIL_COUNT}
        productCount={trend.productCount}
        startingPriceLabel={
          trend.startingPrice === null ? undefined : formatStartingPrice(trend.startingPrice)
        }
        moreProductsLabel={moreProductsLabel}
      />
    </li>
  );
}

/**
 * Trend kartlari izgarasi: telefon 1, tablet 2, masaustu 3 sutun. Liste
 * semantigi, her kart tek baglanti. `eagerFirst` yalnizca sayfanin ilk
 * izgarasinda verilir (LCP adayi).
 */
export function TrendCardGrid({
  trends,
  eagerFirst = false,
  labelledBy,
}: {
  trends: readonly TrendSummary[];
  eagerFirst?: boolean;
  labelledBy?: string;
}) {
  return (
    // biome-ignore lint/a11y/noRedundantRoles: list-style:none WebKit'te liste rolunu dusurur.
    <ul role="list" className={styles.grid} aria-labelledby={labelledBy}>
      {trends.map((trend, index) => (
        <TrendCardItem
          key={trend.id}
          trend={trend}
          eager={eagerFirst && index < EAGER_COVER_COUNT}
          highPriority={eagerFirst && index === 0}
          variant="default"
        />
      ))}
    </ul>
  );
}

/** Ana sayfa editoryal şeridinin kartları (karar 0263): `<li>` listesi, kapsayıcı `HomeTrendsRail`. */
export function EditorialTrendItems({
  trends,
  eagerFirst = false,
}: {
  trends: readonly TrendSummary[];
  eagerFirst?: boolean;
}) {
  return trends.map((trend, index) => (
    <TrendCardItem
      key={trend.id}
      trend={trend}
      eager={eagerFirst && index < EAGER_COVER_COUNT}
      highPriority={eagerFirst && index === 0}
      variant="editorial"
    />
  ));
}
