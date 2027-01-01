import {
  type AdminStat,
  type CatalogFreshness,
  type CatalogQualityReport,
  capabilitiesFor,
  readCatalogFreshness,
  readCatalogQualityReport,
} from "@arilla/core";
import { getDatabase } from "@arilla/db";
import Link from "next/link";
import { requireCapability } from "../../../lib/dal.ts";
import styles from "../../admin.module.css";
import {
  FindingList,
  KeyValues,
  KpiCard,
  Notice,
  PageHeader,
  Panel,
  Section,
  SeverityBadge,
} from "../../admin-ui.tsx";
import { formatCount, formatDateTime, formatPercent, imageStatusLabel } from "../../format.ts";
import { StatStamp } from "../../stat-stamp.tsx";

/**
 * Katalog kalitesi (karar 0053). SALT OKUNUR: her denetim zaman aşımlı ve
 * sınırlı (en çok 10 örnek). Düzeltme kontrolü yok; bulgu, sorunu
 * gösteren filtrelenmiş listeye ve örnek varlıklara bağlanır.
 */
export default async function CatalogQualityPage() {
  const { actor } = await requireCapability("catalog.read");
  const allowed = capabilitiesFor(actor.role);
  // Karar 0368: ikisi de toplu işin yazdığı özetten okunur; biri yoksa diğeri yine gösterilir.
  const [report, fresh] = await Promise.all([
    readCatalogQualityReport(getDatabase(), actor),
    readCatalogFreshness(getDatabase(), actor),
  ]);

  return (
    <div className={styles.page}>
      <PageHeader title="Katalog kalitesi">
        <p className={styles.muted}>
          Sayılar günlük toplu işte hesaplanır. Çalışmayan denetim "Bilinmiyor" olarak görünür,
          sağlıklı sayılmaz.
        </p>
      </PageHeader>

      <Freshness stat={fresh} />
      <Findings stat={report} allowed={allowed} />
    </div>
  );
}

function Freshness({ stat }: { stat: AdminStat<CatalogFreshness> }) {
  const fresh = stat.state === "ready" ? stat.data : null;
  return (
    <Section
      id="tazelik"
      title="Tazelik, stok, görsel ve fiyat"
      description="Aktif teklifler üzerinden sayım; tazelik kaynakta son görülme zamanıdır ve hesaplama anına göredir."
    >
      <StatStamp label="Tazelik sayıları" stat={stat} />
      {fresh ? <FreshnessCards fresh={fresh} /> : null}
    </Section>
  );
}

function FreshnessCards({ fresh }: { fresh: CatalogFreshness }) {
  const staleTone = fresh.staleOffers > 0 ? "warning" : "neutral";
  return (
    <>
      <div className={styles.kpiGrid}>
        <KpiCard
          label="Son 24 saatte görülen teklif"
          value={formatPercent(fresh.seen24h, fresh.activeOffers)}
          note={`${formatCount(fresh.seen24h)} / ${formatCount(fresh.activeOffers)} aktif teklif`}
          basis="count"
        />
        <KpiCard
          label={`${fresh.staleOfferDays} günden eski teklif`}
          value={formatCount(fresh.staleOffers)}
          note={`Son 7 günde görülen: ${formatCount(fresh.seen7d)}`}
          tone={staleTone}
          basis="count"
          href="/yonetim/katalog/teklifler?durum=stale"
        />
        <KpiCard
          label="Stokta olmayan teklif"
          value={formatCount(fresh.outOfStock)}
          note={`Stokta: ${formatCount(fresh.inStock)} · ${formatPercent(fresh.outOfStock, fresh.activeOffers)} stoksuz`}
          basis="count"
        />
        <KpiCard
          label="Görselsiz aktif teklif"
          value={formatCount(fresh.activeOffersWithoutImage)}
          note="Ana görsel ve etkin galeri görseli yok"
          tone={fresh.activeOffersWithoutImage > 0 ? "warning" : "neutral"}
          basis="count"
        />
        <KpiCard
          label="Liste fiyatı şişirilmiş ürün"
          value={formatCount(fresh.inflatedListPrice)}
          note="Fiyat özeti işinin işareti (product_price_stats)"
          basis="count"
        />
        <KpiCard
          label="Kırık görsel"
          value="—"
          note="Görsel canlılığı denetlenmiyor (status='broken' yazılmıyor)"
          basis="unmeasured"
        />
      </div>
      {fresh.images.length > 0 ? (
        <Panel
          id="galeri"
          title={`Galeri görselleri (offer_image${fresh.imagesEstimated ? ", yaklaşık" : ""})`}
        >
          <KeyValues
            items={fresh.images.map((row) => [
              imageStatusLabel(row.status),
              formatCount(row.count),
            ])}
          />
        </Panel>
      ) : null}
    </>
  );
}

function Findings({
  stat,
  allowed,
}: {
  stat: AdminStat<CatalogQualityReport>;
  allowed: ReturnType<typeof capabilitiesFor>;
}) {
  if (stat.state !== "ready") {
    return (
      <Section id="bulgular" title="Bulgular">
        <StatStamp label="Kalite denetimleri" stat={stat} />
      </Section>
    );
  }
  const report = stat.data;
  const withSamples = report.findings.filter(
    (f) => f.severity !== "healthy" && f.samples.length > 0,
  );
  return (
    <>
      <StatStamp label="Kalite denetimleri" stat={stat} />
      <CarriedNotice report={report} />
      <Section id="bulgular" title="Bulgular">
        <FindingList
          findings={report.findings.filter((f) => f.severity !== "healthy")}
          allowed={allowed}
          empty="Denetlenen her başlık sağlıklı."
        />
      </Section>

      {withSamples.length > 0 ? (
        <Section id="ornekler" title="Örnekler">
          {withSamples.map((finding) => (
            <div key={finding.key} className={styles.qualityGroup}>
              <div className={styles.findingHead}>
                <SeverityBadge severity={finding.severity} />
                <span className={styles.findingTitle}>{finding.title}</span>
              </div>
              <ul className={styles.samples}>
                {finding.samples.map((sample) => {
                  const href =
                    sample.href && (!sample.capability || allowed.has(sample.capability))
                      ? sample.href
                      : null;
                  return (
                    <li key={`${sample.label}-${sample.href ?? ""}`}>
                      {href ? <Link href={href}>{sample.label}</Link> : sample.label}
                      {sample.detail ? (
                        <span className={styles.meta}>{` · ${sample.detail}`}</span>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
              {finding.count !== null && finding.count > finding.samples.length ? (
                <p className={styles.meta}>
                  {`${formatCount(finding.samples.length)} örnek / ${formatCount(finding.count)}`}
                </p>
              ) : null}
            </div>
          ))}
        </Section>
      ) : null}

      <Section id="saglikli" title="Sağlıklı denetimler">
        <ul className={styles.list}>
          {report.findings
            .filter((f) => f.severity === "healthy")
            .map((f) => (
              <li key={f.key}>{f.title}</li>
            ))}
        </ul>
      </Section>
    </>
  );
}

/** Checks that failed in the last run show their earlier result; say which and from when. */
function CarriedNotice({ report }: { report: CatalogQualityReport }) {
  const carried = Object.entries(report.carriedFrom ?? {});
  if (carried.length === 0) return null;
  const titles = carried.map(([key, at]) => {
    const title = report.findings.find((f) => f.key === key)?.title ?? key;
    return `${title} (${formatDateTime(new Date(at))})`;
  });
  return (
    <Notice tone="warning">
      {`Son koşuda hesaplanamayan denetimlerde önceki sonuç gösteriliyor: ${titles.join("; ")}.`}
    </Notice>
  );
}
