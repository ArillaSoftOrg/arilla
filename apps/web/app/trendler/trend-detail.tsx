import type { TrendProductItem, TrendSummary } from "@arilla/core";
import { formatStartingPrice, formatTRY, ProductImage } from "@arilla/ui";
import { offerCountLabel } from "../lib/search/search-results.tsx";
import { ShareButtonClient } from "../share-button-client.tsx";
import { COVER_SIZES, TrendCover } from "./editorial-cards.tsx";
import { trendHref } from "./trend-cards.tsx";
import { TREND_COPY, trendProductCountLabel, trendUpcomingNote } from "./trend-copy.ts";
import styles from "./trend-detail.module.css";

/** Ilk ekrandaki (mobilde ilk iki satir) urun gorselleri gecikmeden yuklenir. */
const EAGER_PRODUCT_COUNT = 4;

/** Izgara sutununun gercek genisligi: 2 / 3 / 4 sutun (`trend-detail.module.css`), kenar boslugu 16-32 px. */
const PRODUCT_SIZES =
  "(min-width: 1024px) calc((min(100vw, 1280px) - 112px) / 4), (min-width: 640px) calc((100vw - 80px) / 3), calc((100vw - 44px) / 2)";

/** Hero: solda 3:2 kapak, sagda kategori, serif baslik, aciklama, urun sayisi, sade paylasim. */
export function TrendDetailHero({
  trend,
  eyebrow,
  shareUrl,
}: {
  trend: TrendSummary;
  /** Ana kategori / tema etiketi (DB); yoksa null. */
  eyebrow: string | null;
  shareUrl: string;
}) {
  return (
    <header className={styles.hero}>
      <div className={styles.heroMedia} data-testid="trend-cover">
        <TrendCover trend={trend} eager highPriority sizes={COVER_SIZES.hero} />
      </div>
      <div className={styles.heroBody}>
        {eyebrow ? <p className={styles.eyebrow}>{eyebrow}</p> : null}
        <h1 id="trend-baslik" className={styles.title}>
          {trend.title}
        </h1>
        <p className={styles.description}>{trend.description}</p>
        <p className={styles.count}>{trendProductCountLabel(trend.productCount)}</p>
        {trend.scheduleNote ? (
          <p className={styles.note} role="note">
            {trend.scheduleNote === "season_ended"
              ? TREND_COPY.seasonEnded
              : trend.scheduleNote === "upcoming"
                ? trendUpcomingNote(trend.scheduleStartDay)
                : TREND_COPY.campaignEnded}
          </p>
        ) : null}
        <ShareButtonClient url={shareUrl} title={trend.title} subject="trend" quiet />
      </div>
    </header>
  );
}

/**
 * Editoryal urun karti: cercevesiz, gorsel odakli. Kartin tamami tek baglanti (`/urun/<slug>`);
 * gorsel dekoratif (`alt=""`), adi baslik tasir. Fotograf KIRPILMAZ (`contain`): urun uzerindeki
 * yazilar gorunur kalir. Fiyat/marka/magaza sayisi yalniz katalog verisidir; hicbiri hesaplanmaz.
 */
function TrendProductCard({ item, index }: { item: TrendProductItem; index: number }) {
  const stores = offerCountLabel(item.offerCount);
  return (
    <a href={`/urun/${item.slug}`} className={styles.card}>
      <span className={styles.tile}>
        {item.primaryImageUrl ? (
          <ProductImage
            src={item.primaryImageUrl}
            alt=""
            fit="contain"
            loading={index < EAGER_PRODUCT_COUNT ? "eager" : "lazy"}
            sizes={PRODUCT_SIZES}
            className={styles.image}
          />
        ) : null}
      </span>
      <span className={styles.cardBody}>
        {/* Marka yoksa da satir yeri ayrilir: baslik, fiyat ve magaza satiri kartlar arasi hizali kalir. */}
        <span className={styles.brand}>{item.brandName}</span>
        <span className={styles.productTitle}>{item.title}</span>
        <span className={styles.price}>
          {item.minPrice === null
            ? "—"
            : item.priceFromVariants
              ? formatStartingPrice(item.minPrice)
              : formatTRY(item.minPrice)}
        </span>
        {stores ? <span className={styles.stores}>{stores}</span> : null}
      </span>
    </a>
  );
}

export function TrendProductGrid({ products }: { products: readonly TrendProductItem[] }) {
  return (
    <section className={styles.productsSection} aria-labelledby="trend-urunler-baslik">
      <h2 id="trend-urunler-baslik" className={styles.productsTitle}>
        {TREND_COPY.productsSectionTitle}
      </h2>
      <ProductList products={products} />
    </section>
  );
}

function ProductList({ products }: { products: readonly TrendProductItem[] }) {
  return (
    <ul
      // biome-ignore lint/a11y/noRedundantRoles: list-style:none WebKit'te liste rolunu dusurur.
      role="list"
      className={styles.products}
      aria-label={TREND_COPY.productsHeading}
      data-testid="trend-products"
    >
      {products.map((item, index) => (
        <li key={item.productId} className={styles.productItem}>
          <TrendProductCard item={item} index={index} />
        </li>
      ))}
    </ul>
  );
}

/** Kucuk koleksiyon karti: kapak (3:2), ust satir, serif baslik, urun sayisi. */
function RelatedCard({ trend, eyebrow }: { trend: TrendSummary; eyebrow: string | null }) {
  return (
    <article className={styles.related}>
      <div className={styles.relatedMedia}>
        <TrendCover trend={trend} sizes={COVER_SIZES.compact} />
      </div>
      {eyebrow ? <p className={styles.eyebrow}>{eyebrow}</p> : null}
      <h3 className={styles.relatedTitle}>
        <a href={trendHref(trend.slug)} className={styles.relatedLink}>
          {trend.title}
        </a>
      </h3>
      <p className={styles.count}>{trendProductCountLabel(trend.productCount)}</p>
    </article>
  );
}

/** Footer oncesi: baska guncel koleksiyonlar (en cok 4). Bos listede bolum hic cizilmez. */
export function ContinueExploring({
  trends,
}: {
  trends: readonly { trend: TrendSummary; eyebrow: string | null }[];
}) {
  if (trends.length === 0) return null;
  return (
    <section className={styles.continue} aria-labelledby="trend-devam-baslik">
      <div className={styles.continueHead}>
        <h2 id="trend-devam-baslik" className={styles.continueTitle}>
          {TREND_COPY.continueExploring}
        </h2>
        <a href="/trendler" className={styles.continueAll}>
          {TREND_COPY.allLink} <span aria-hidden="true">→</span>
        </a>
      </div>
      {/* biome-ignore lint/a11y/noRedundantRoles: list-style:none WebKit'te liste rolunu dusurur. */}
      <ul role="list" className={styles.relatedList}>
        {trends.map(({ trend, eyebrow }) => (
          <li key={trend.id} className={styles.relatedItem}>
            <RelatedCard trend={trend} eyebrow={eyebrow} />
          </li>
        ))}
      </ul>
    </section>
  );
}
