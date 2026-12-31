import { TREND_THUMBNAIL_COUNT, type TrendSummary } from "@arilla/core";
import { FallbackImage } from "@arilla/ui";
import type { CSSProperties } from "react";
import { trendHref } from "./trend-cards.tsx";
import { TREND_COPY, trendProductCountLabel } from "./trend-copy.ts";
import { TrendMeta } from "./trend-meta.tsx";
import styles from "./trendler-editorial.module.css";

/** Kolaj en az bu kadar urun gorseliyle kurulur; azsa tek urun gorseli kullanilir. */
export const COLLAGE_MIN_IMAGES = 3;

/**
 * `sizes`: kartin GERCEK yerlesim genisligi (tarayici bununla `srcset` adayini secer; DPR'yi kendisi
 * katar). Degerler `trendler-editorial.module.css` izgarasindan: sayfa kenar boslugu 16-32 px,
 * 12 sutun >=1024 px. Gercek olcumle `e2e/trend-cover-ui` dogrular.
 */
export const COVER_SIZES = {
  // Telefon: tam genislik; >=768 px: 7/12 sutun.
  feature: "(min-width: 768px) 58vw, 100vw",
  // 2 sutun (<1024 px; uclu satirin ilki telefonda tam genislik), >=1024 px uclu satir 4/12.
  plain: "(min-width: 1024px) 33vw, 50vw",
  // 2 / 3 / 5 sutun.
  compact: "(min-width: 1024px) 20vw, (min-width: 640px) 33vw, 50vw",
  // Iki koleksiyonlu sekme (ikili satir, `cover` kirpmasi, 3:2 kaynak): gereken genislik kutunun
  // yuksekligi x 1,5. >=1344 px 515 px yukseklik -> 773 px; altinda kap daraldikca kuculur.
  // Iki sutunda (<1024 px) 4:5 kutu: sutun x 1,875 (= 93,75vw eksi bosluklar).
  duo: "(min-width: 1344px) 773px, (min-width: 1024px) calc(62.5vw - 67px), (min-width: 640px) calc(93.75vw - 67px), calc(93.75vw - 45px)",
  // Detay hero: >=768 px iki sutunun solu (en cok ~%52), altinda tam genislik.
  hero: "(min-width: 768px) 52vw, 100vw",
} as const;

/** Ikili duzende en buyuk kapak adayi: tam boyut (1536+) dosya indirilmez (karar 0388). */
export const DUO_MAX_COVER_WIDTH = 960;

/** `srcset`ten `maxWidth`ten genis adaylari atar; hicbiri kalmazsa liste oldugu gibi kalir. */
function capSrcSet(srcSet: string | null | undefined, maxWidth?: number): string | undefined {
  if (!srcSet) return undefined;
  if (maxWidth === undefined) return srcSet;
  const kept = srcSet
    .split(", ")
    .filter((candidate) => Number.parseInt(candidate.split(" ").at(-1) ?? "", 10) <= maxWidth);
  return kept.length > 0 ? kept.join(", ") : srcSet;
}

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

/** Özel kapağın odak noktası `--cover-focal` olarak geçer; yoksa stil hiç yazılmaz (varsayılan merkez). */
function coverFocalStyle(trend: TrendSummary, kind: string): CSSProperties | undefined {
  if (kind !== "cover" || !trend.heroFocal) return undefined;
  const pct = (n: number) => `${Math.round(n * 1000) / 10}%`;
  return {
    "--cover-focal": `${pct(trend.heroFocal.x)} ${pct(trend.heroFocal.y)}`,
  } as CSSProperties;
}

/**
 * Kapak alani. Gorseller dekoratiftir (`alt=""`): kartin adi baslik baglantisindadir. Kolajda en
 * fazla 4 urun; kirik gorsel yerine havuzdaki sonraki urun denenir (`FallbackImage`).
 */
export function TrendCover({
  trend,
  eager = false,
  highPriority = false,
  sizes,
  maxCoverWidth,
}: {
  trend: TrendSummary;
  eager?: boolean;
  highPriority?: boolean;
  /** Kartin gercek yerlesim genisligi (`COVER_SIZES`); yalniz yuklenmis ozel kapakta kullanilir. */
  sizes?: string;
  /** Verilirse bundan genis `srcset` adaylari (tam boyut kapak) sunulmaz. */
  maxCoverWidth?: number | undefined;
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
          // Kare konumu sabittir; iki urun ayni gorsel adresini paylasabilir, adres anahtar olamaz.
          // biome-ignore lint/suspicious/noArrayIndexKey: sabit konumlu kareler, yeniden siralanmaz.
          <div key={index} className={styles.collageTile}>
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
    <div className={styles.cover} data-kind={kind} style={coverFocalStyle(trend, kind)}>
      <FallbackImage
        srcs={trend.heroCandidates}
        srcSet={kind === "cover" ? capSrcSet(trend.heroSrcSet, maxCoverWidth) : undefined}
        sizes={kind === "cover" ? sizes : undefined}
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
  eyebrow,
  headingLevel = 3,
  eager = false,
  cta = false,
}: {
  trend: TrendSummary;
  /** Ust satir etiketi (`trendEyebrow`); yoksa null. */
  eyebrow: string | null;
  headingLevel?: 2 | 3;
  eager?: boolean;
  /** Büyük kartın altında "Koleksiyonu keşfet →" yazısı (dekoratif; bağlantı başlıktadır). */
  cta?: boolean;
}) {
  const Heading = headingLevel === 2 ? "h2" : "h3";
  return (
    <article className={styles.feature}>
      <div className={styles.featureMedia}>
        <TrendCover trend={trend} eager={eager} highPriority={eager} sizes={COVER_SIZES.feature} />
      </div>
      <div className={styles.featureBody}>
        <Heading className={styles.featureTitle}>
          <a href={trendHref(trend.slug)} className={styles.cardLink}>
            {trend.title}
          </a>
        </Heading>
        <TrendMeta
          category={eyebrow}
          productCount={trend.productCount}
          className={styles.featureMeta}
        />
        <p className={styles.featureDescription}>{trend.description}</p>
        {cta ? (
          <p className={styles.featureCta} aria-hidden="true">
            {TREND_COPY.exploreCollection} <span className={styles.arrow}>→</span>
          </p>
        ) : null}
      </div>
    </article>
  );
}

/** Cercevesiz koleksiyon karti: kapak, ust satir, baslik, iki satir aciklama, urun sayisi. */
export function TrendPlainCard({
  trend,
  eyebrow,
  eager = false,
  highPriority = false,
  duo = false,
}: {
  trend: TrendSummary;
  /** Ust satir etiketi (`trendEyebrow`); yoksa null. */
  eyebrow: string | null;
  eager?: boolean;
  /** Yalniz sayfanin LCP adayi olan kapak (ekranda tek). */
  highPriority?: boolean;
  /** Iki koleksiyonlu sekmenin yan yana karti: `sizes` kirpmaya gore, en buyuk aday 960 px. */
  duo?: boolean;
}) {
  return (
    <article className={styles.plain}>
      <div className={styles.plainMedia}>
        <TrendCover
          trend={trend}
          eager={eager}
          highPriority={highPriority}
          sizes={duo ? COVER_SIZES.duo : COVER_SIZES.plain}
          maxCoverWidth={duo ? DUO_MAX_COVER_WIDTH : undefined}
        />
      </div>
      <h3 className={styles.plainTitle}>
        <a href={trendHref(trend.slug)} className={styles.cardLink}>
          {trend.title}
        </a>
      </h3>
      <TrendMeta
        category={eyebrow}
        productCount={trend.productCount}
        className={styles.plainMeta}
      />
      <p className={styles.plainDescription}>{trend.description}</p>
    </article>
  );
}

/** "Tüm koleksiyonlar" icin kompakt kart: kapak + baslik + urun sayisi. */
export function TrendCompactCard({ trend }: { trend: TrendSummary }) {
  return (
    <article className={styles.compact}>
      <div className={styles.compactMedia}>
        <TrendCover trend={trend} sizes={COVER_SIZES.compact} />
      </div>
      <h3 className={styles.compactTitle}>
        <a href={trendHref(trend.slug)} className={styles.cardLink}>
          {trend.title}
        </a>
      </h3>
      <p className={styles.compactMeta}>{trendProductCountLabel(trend.productCount)}</p>
    </article>
  );
}
