import { readSeoDiagnostics, type SeoSample } from "@arilla/core";
import { getDatabase } from "@arilla/db";
import Link from "next/link";
import { requireCapability } from "../../lib/dal.ts";
import styles from "../admin.module.css";
import { ErrorNotice, KeyValues, KpiCard, Notice, PageHeader, Section } from "../admin-ui.tsx";
import { formatCount, formatDateOrDash, formatDateTime, hrefWith } from "../format.ts";
import { StatStamp } from "../stat-stamp.tsx";
import { TableScroll } from "../table-scroll-client.tsx";

function Samples({ items, quality }: { items: SeoSample[]; quality: string }) {
  if (items.length === 0) return <p className={styles.muted}>Yok.</p>;
  return (
    <ul className={styles.list}>
      {items.map((item) => (
        <li key={item.id}>
          <Link href={`/yonetim/katalog/urunler/${item.id}`}>{item.title}</Link>
        </li>
      ))}
      <li>
        <Link href={hrefWith("/yonetim/katalog/urunler", { kalite: quality })}>Tümünü gör</Link>
      </li>
    </ul>
  );
}

function SeoHeader() {
  return (
    <PageHeader title="SEO tanısı">
      <p className={styles.muted}>
        Arilla'nın kendi katalog ve sitemap verisinden üretilir. Search Console verisi değildir:
        tarama, dizine ekleme, gösterim ya da tıklama sayısı burada yok.
      </p>
    </PageHeader>
  );
}

/**
 * İç SEO tanısı (Faz 7). Yalnızca Arilla'nın kendi verisi ve sitemap kuralı;
 * Google Search Console verisi DEĞİLDİR.
 */
export default async function SeoPage() {
  const { actor } = await requireCapability("catalog.read");
  // Karar 0368: ürün tablosu sayfa açılışında taranmaz; toplu işin özeti okunur.
  const stat = await readSeoDiagnostics(getDatabase(), actor);
  if (stat.state !== "ready") {
    return (
      <div className={styles.page}>
        <SeoHeader />
        <StatStamp label="SEO tanısı" stat={stat} />
      </div>
    );
  }
  const seo = stat.data;
  const p = seo.products;

  return (
    <div className={styles.page}>
      <SeoHeader />
      <StatStamp label="SEO tanısı" stat={stat} />

      <section className={styles.tiles} aria-label="Ürün sayfası sinyalleri">
        <KpiCard label="Toplam ürün" value={formatCount(p.total)} />
        <KpiCard
          label="Görselsiz"
          value={formatCount(p.missingImage)}
          note="Sitemap'e girmez, JSON-LD eksik"
          tone={p.missingImage > 0 ? "warning" : "neutral"}
        />
        <KpiCard label="Markasız" value={formatCount(p.missingBrand)} note="JSON-LD brand yok" />
        <KpiCard label="Fiyatsız" value={formatCount(p.missingPrice)} note="JSON-LD offers yok" />
        <KpiCard
          label="Kategorisiz"
          value={formatCount(p.missingCategory)}
          note="Sitemap'e girmez"
        />
        <KpiCard
          label="Keşfedilmeyen kategoride"
          value={formatCount(p.nonDiscoverableCategory)}
          note="Bilerek dışarıda"
        />
        <KpiCard
          label="Tek mağazalı"
          value={formatCount(p.singleOffer)}
          note="14 gün fiyat geçmişi bekler"
        />
        <KpiCard label="Aktif mağazası yok" value={formatCount(p.noOffers)} />
      </section>

      <Section id="sitemap" title="Ürün sitemap'i">
        {seo.sitemapCarriedFrom ? (
          <p className={styles.statusWarn}>
            {`Son koşuda hesaplanamadı; ${formatDateTime(new Date(seo.sitemapCarriedFrom))} tarihli sonuç gösteriliyor.`}
          </p>
        ) : null}
        {seo.sitemap ? (
          <>
            <KeyValues
              items={[
                ["Uygun ürün (noindex almaz)", formatCount(seo.sitemap.eligibleTotal)],
                ["Parça sayısı", formatCount(seo.sitemap.shardCount)],
                ["Parça boyutu (üst sınır)", formatCount(seo.sitemap.shardSize)],
                ["En büyük ürün kimliği", formatCount(seo.sitemap.maxProductId)],
              ]}
            />
            <TableScroll>
              <table className={styles.table}>
                <caption className={styles.srOnly}>Ürün sitemap parçaları</caption>
                <thead>
                  <tr>
                    <th scope="col">Parça</th>
                    <th scope="col" className={styles.num}>
                      Uygun ürün
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {seo.sitemap.shards.map((shard) => (
                    <tr key={shard.shard}>
                      <td className={styles.mono}>{`/sitemaps/urun/${shard.shard}.xml`}</td>
                      <td className={styles.num}>{formatCount(shard.eligible)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
            {seo.sitemap.eligibleTotal === 0 ? (
              <Notice>
                Hiçbir ürün sitemap koşulunu sağlamıyor (2+ teklif ya da 14 gün fiyat geçmişi,
                görsel, keşfedilebilir kategori).
              </Notice>
            ) : null}
          </>
        ) : (
          <ErrorNotice>Sitemap uygunluk sayımı hesaplanamadı.</ErrorNotice>
        )}
      </Section>

      <div className={styles.twoColumns}>
        <Section id="gorselsiz" title="Görselsiz örnekler">
          <Samples items={seo.samples.missingImage} quality="no_image" />
        </Section>
        <Section id="markasiz" title="Markasız örnekler">
          <Samples items={seo.samples.missingBrand} quality="no_brand" />
        </Section>
        <Section id="fiyatsiz" title="Fiyatsız örnekler">
          <Samples items={seo.samples.missingPrice} quality="no_price" />
        </Section>
      </div>

      <Section id="slug" title="Eski adresler (301 yönlendirme)">
        {seo.slugHistory.conflicts > 0 ? (
          <ErrorNotice>
            {`${seo.slugHistory.conflicts} eski adres başka bir canlı ürünün adresiyle çakışıyor.`}
          </ErrorNotice>
        ) : null}
        <KeyValues
          items={[
            ["Kayıtlı eski adres", formatCount(seo.slugHistory.total)],
            ["Canlı ürünle çakışan", formatCount(seo.slugHistory.conflicts)],
          ]}
        />
        {seo.slugHistory.recent.length > 0 ? (
          <ul className={styles.list}>
            {seo.slugHistory.recent.map((row) => (
              <li key={row.oldSlug} className={styles.mono}>
                {`/urun/${row.oldSlug} → /urun/${row.currentSlug} · ${formatDateOrDash(row.createdAt)}`}
              </li>
            ))}
          </ul>
        ) : null}
      </Section>
    </div>
  );
}
