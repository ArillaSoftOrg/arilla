import {
  getPublicTrendsPage,
  getTrendBySlug,
  pickRelatedTrends,
  readAppUrl,
  serializeJsonLd,
} from "@arilla/core";
import { getDatabase } from "@arilla/db";
import { Section } from "@arilla/ui";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { SavedProductsProvider } from "../../favorites/saved-products.tsx";
import { requireProductAccess } from "../../lib/dal.ts";
import { trendShareMetadata } from "../../lib/share-metadata.ts";
import { TREND_COPY } from "../trend-copy.ts";
import styles from "../trend-detail.module.css";
import { ContinueExploring, TrendDetailHero, TrendProductGrid } from "../trend-detail.tsx";
import { trendJsonLd } from "../trend-json-ld.ts";
import { trendEyebrow } from "../trend-page-model.ts";
import { isTrendSlug } from "../trend-slug.ts";

/** `generateMetadata` ve sayfa ayni istekte ayni trendi iki kez okumasin. */
const getTrend = cache(async (slug: string) =>
  isTrendSlug(slug) ? getTrendBySlug(getDatabase(), slug) : null,
);

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  // Kapali urunun basligi/aciklamasi da sizmasin: meta veri de kapidan gecer.
  await requireProductAccess();
  const { slug } = await params;
  const detail = await getTrend(slug);
  if (!detail) return {};
  // Koleksiyon sayfasi: Article/BlogPosting yapisal verisi YOK (urun listesi, makale degil).
  // Yayinlanmamis/esik alti trend yukarida `null` doner: onizlemeye hicbir alani girmez.
  // Gorunur trend indekslenebilir; yayin penceresi noindex sebebi degildir (karar 0158).
  return trendShareMetadata({
    slug: detail.trend.slug,
    title: detail.trend.title,
    description: detail.trend.description,
    heroImageUrl: detail.trend.heroImageUrl,
    hasSiteUrl: Boolean(readAppUrl()),
    indexable: detail.trend.indexable,
  });
}

/**
 * `/trendler/<slug>`: kisa kapak (geri baglantisi, baslik, tek cumle aciklama)
 * ve dogrudan urun izgarasi. Makale/blog govdesi YOKTUR. Urun karti mevcut
 * `ProductCard`; tiklama `/urun/<slug>` fiyat karsilastirma sayfasina gider.
 * Gecersiz/yayinlanmamis/yeterli urunu olmayan trend 404.
 */
export default async function TrendDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const user = await requireProductAccess();
  const { slug } = await params;
  const detail = await getTrend(slug);
  if (!detail) notFound();

  const { trend, products } = detail;
  // Ust satir etiketi ve "Keşfetmeye devam et": yalniz mevcut genel liste (takvim politikasina uyar);
  // yeni oneri algoritmasi yok, bkz. `pickRelatedTrends`. Hata/bos durumda bolum cizilmez.
  const page = await getPublicTrendsPage(getDatabase()).catch(() => null);
  const labels: Record<string, string> = {};
  for (const term of [...(page?.taxonomy.categories ?? []), ...(page?.showcases ?? [])]) {
    labels[term.slug] = term.label;
  }
  const classified = page?.trends.find((item) => item.id === trend.id);
  const own = classified ?? trend;
  const eyebrowOf = (item: typeof trend) => {
    const primary = item.classification?.primary;
    return (primary ? labels[primary] : null) ?? trendEyebrow(item, "", labels);
  };
  const related = pickRelatedTrends(own, page?.trends ?? []).map((item) => ({
    trend: item,
    eyebrow: eyebrowOf(item),
  }));
  // BreadcrumbList + ItemList: yalniz izgaradaki urunler, ayni sirayla; fiyat/marka yok.
  const jsonLd = trendJsonLd({ siteUrl: readAppUrl(), trend, products });
  return (
    <Section spacing="none" aria-labelledby="trend-baslik" className={styles.page}>
      {jsonLd.map((data) => (
        <script
          key={String(data["@type"])}
          type="application/ld+json"
          // biome-ignore lint/security/noDangerouslySetInnerHtml: schema.org JSON-LD; basliklar DB'den gelir, serializeJsonLd </script> kacisini engeller.
          dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }}
        />
      ))}
      <a href="/trendler" className={styles.back} aria-label={TREND_COPY.backAria}>
        <span aria-hidden="true">←</span> {TREND_COPY.back}
      </a>
      <div className={styles.main}>
        <TrendDetailHero
          trend={trend}
          eyebrow={eyebrowOf(own)}
          shareUrl={`${readAppUrl() ?? ""}/trendler/${trend.slug}`}
        />
        <SavedProductsProvider signedIn={Boolean(user)}>
          <TrendProductGrid products={products} />
        </SavedProductsProvider>
      </div>
      <ContinueExploring trends={related} />
    </Section>
  );
}
