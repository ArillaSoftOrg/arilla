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

/**
 * Ana sayfa seridinde kart genisligi (`home-trends-rail.module.css` + `Container` wide):
 * telefonda `min(82vw, 22rem)`, >=768 px uc esit kart, 1280 px icerikte en cok 411 px.
 */
const EDITORIAL_COVER_SIZES =
  "(min-width: 1344px) 411px, (min-width: 1024px) calc((100vw - 112px) / 3), (min-width: 768px) calc((100vw - 96px) / 3), (min-width: 430px) 352px, 82vw";

/**
 * 480 px turevi seritte kullanilmaz: DPR 1 ekranda 411 px'lik kapakta ince dokular gozle gorulur
 * bicimde yumusuyordu. En kucuk aday 960 px'tir.
 */
function editorialSrcSet(srcSet: string | null | undefined): string | undefined {
  return srcSet
    ?.split(", ")
    .filter((candidate) => !candidate.endsWith(" 480w"))
    .join(", ");
}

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
        heroImageSrcSet={variant === "editorial" ? editorialSrcSet(trend.heroSrcSet) : undefined}
        heroImageSizes={variant === "editorial" ? EDITORIAL_COVER_SIZES : undefined}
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

/**
 * Ana sayfa editoryal şeridinin kartları (karar 0263): `<li>` listesi, kapsayıcı `HomeTrendsRail`.
 * Serit tam ekran hero'nun altindadir: hicbir kapak eager ya da yuksek oncelikli istenmez.
 */
export function EditorialTrendItems({ trends }: { trends: readonly TrendSummary[] }) {
  return trends.map((trend) => (
    <TrendCardItem
      key={trend.id}
      trend={trend}
      eager={false}
      highPriority={false}
      variant="editorial"
    />
  ));
}
