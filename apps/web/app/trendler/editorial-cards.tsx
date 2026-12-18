import { TREND_THUMBNAIL_COUNT, type TrendSummary } from "@arilla/core";
import { FallbackImage } from "@arilla/ui";
import { trendHref } from "./trend-cards.tsx";
import { TREND_COPY, trendProductCountLabel } from "./trend-copy.ts";
import { type TrendTabKey, trendEyebrowKey } from "./trend-page-model.ts";
import type { TrendThemeKey } from "./trend-taxonomy.ts";
import styles from "./trendler-editorial.module.css";

/** Kolaj en az bu kadar urun gorseliyle kurulur; azsa tek urun gorseli kullanilir. */
export const COLLAGE_MIN_IMAGES = 3;

export type TrendCoverKind = "cover" | "collage" | "product" | "placeholder";

/**
 * Kapak secimi (karar 0316 §7): ozel kapak (`heroSource = 'trend'`) varsa o; yoksa koleksiyonun urun
 * gorsellerinden kolaj; kolaja yetmiyorsa tek urun gorseli; hic gorsel yoksa yer tutucu.
 */
export function trendCoverKind(trend: TrendSummary): TrendCoverKind {
  if (trend.heroSource === "trend") return "cover";
  if (trend.thumbnails.length >= COLLAGE_MIN_IMAGES) return "collage";
  if (trend.heroCandidates.length > 0) return "product";
  return "placeholder";
}

type CardContext = TrendTabKey | TrendThemeKey | "all";

function eyebrowLabel(trend: TrendSummary, context: CardContext): string | null {
  const eyebrow = trendEyebrowKey(trend, context);
  if (!eyebrow) return null;
  return eyebrow.kind === "topic" ? TREND_COPY.topics[eyebrow.key] : TREND_COPY.themes[eyebrow.key];
}

/**
 * Kapak alani. Gorseller dekoratiftir (`alt=""`): kartin adi baslik baglantisindadir. Kolajda en
 * fazla 4 urun; kirik gorsel yerine havuzdaki sonraki urun denenir (`FallbackImage`).
 */
function TrendCover({
  trend,
  eager = false,
  highPriority = false,
}: {
  trend: TrendSummary;
  eager?: boolean;
  highPriority?: boolean;
}) {
  const kind = trendCoverKind(trend);
  const loading = eager ? "eager" : "lazy";
  if (kind === "collage") {
    const visible = Math.min(trend.thumbnails.length, TREND_THUMBNAIL_COUNT);
    const tiles = Array.from({ length: visible }, (_, index) => {
      const candidates = [trend.thumbnails[index]?.imageUrl];
      // Kirik tile icin havuzdaki (gorunmeyen) sonraki urunler yedek.
      for (let next = index + visible; next < trend.thumbnails.length; next += visible) {
        candidates.push(trend.thumbnails[next]?.imageUrl);
      }
      return candidates.filter((url): url is string => Boolean(url));
    });
    return (
      <div className={styles.collage} data-tiles={visible} aria-hidden="true">
        {tiles.map((srcs, index) => (
          <div key={srcs[0] ?? index} className={styles.collageTile}>
            <FallbackImage
              srcs={srcs}
              alt=""
              fit="contain"
              loading={loading}
              fetchPriority={highPriority && index === 0 ? "high" : undefined}
              className={styles.collageImage}
              placeholderClassName={styles.collagePlaceholder}
            />
          </div>
        ))}
      </div>
    );
  }
  if (kind === "placeholder") {
    return <div className={styles.coverPlaceholder} aria-hidden="true" />;
  }
  return (
    <div className={styles.cover} data-kind={kind}>
      <FallbackImage
        srcs={trend.heroCandidates}
        alt=""
        fit={kind === "product" ? "contain" : "cover"}
        loading={loading}
        fetchPriority={highPriority ? "high" : undefined}
        className={styles.coverImage}
        placeholderClassName={styles.coverPlaceholder}
      />
    </div>
  );
}

/**
 * Buyuk yatay editoryal kart: kapak solda, metin sagda (telefonda alt alta). Tek baglanti baslikta;
 * kartin tamami o baglantiyla tiklanir (gorunmez genisletme). Fiyat yok (karar 0316 §6).
 */
export function TrendFeatureCard({
  trend,
  context,
  headingLevel = 3,
  eager = false,
}: {
  trend: TrendSummary;
  context: CardContext;
  headingLevel?: 2 | 3;
  eager?: boolean;
}) {
  const Heading = headingLevel === 2 ? "h2" : "h3";
  const eyebrow = eyebrowLabel(trend, context);
  return (
    <article className={styles.feature}>
      <div className={styles.featureMedia}>
        <TrendCover trend={trend} eager={eager} highPriority={eager} />
      </div>
      <div className={styles.featureBody}>
        {eyebrow ? <p className={styles.eyebrow}>{eyebrow}</p> : null}
        <Heading className={styles.featureTitle}>
          <a href={trendHref(trend.slug)} className={styles.cardLink}>
            {trend.title}
          </a>
        </Heading>
        <p className={styles.featureDescription}>{trend.description}</p>
        <p className={styles.featureMeta}>
          <span>{trendProductCountLabel(trend.productCount)}</span>
          <span className={styles.featureCta} aria-hidden="true">
            {TREND_COPY.exploreCollection} <span className={styles.arrow}>→</span>
          </span>
        </p>
      </div>
    </article>
  );
}

/** Cercevesiz koleksiyon karti: kapak, ust satir, baslik, iki satir aciklama, urun sayisi. */
export function TrendPlainCard({
  trend,
  context,
  eager = false,
}: {
  trend: TrendSummary;
  context: CardContext;
  eager?: boolean;
}) {
  const eyebrow = eyebrowLabel(trend, context);
  return (
    <article className={styles.plain}>
      <div className={styles.plainMedia}>
        <TrendCover trend={trend} eager={eager} />
      </div>
      {eyebrow ? <p className={styles.eyebrow}>{eyebrow}</p> : null}
      <h3 className={styles.plainTitle}>
        <a href={trendHref(trend.slug)} className={styles.cardLink}>
          {trend.title}
        </a>
      </h3>
      <p className={styles.plainDescription}>{trend.description}</p>
      <p className={styles.plainMeta}>{trendProductCountLabel(trend.productCount)}</p>
    </article>
  );
}

/** "Tüm koleksiyonlar" icin kompakt kart: kapak + baslik + urun sayisi. */
export function TrendCompactCard({ trend }: { trend: TrendSummary }) {
  return (
    <article className={styles.compact}>
      <div className={styles.compactMedia}>
        <TrendCover trend={trend} />
      </div>
      <h3 className={styles.compactTitle}>
        <a href={trendHref(trend.slug)} className={styles.cardLink}>
          {trend.title}
        </a>
      </h3>
      <p className={styles.plainMeta}>{trendProductCountLabel(trend.productCount)}</p>
    </article>
  );
}
