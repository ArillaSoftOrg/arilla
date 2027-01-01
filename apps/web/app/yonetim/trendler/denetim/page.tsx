import { type DriftItem, getTrendEquivalenceReport, type LossItem } from "@arilla/core";
import { getDatabase } from "@arilla/db";
import Link from "next/link";
import { requireCapability } from "../../../lib/dal.ts";
import styles from "../../admin.module.css";
import {
  DataBasis,
  DataTable,
  EmptyPanel,
  Notice,
  PageHeader,
  Panel,
  StatusBadge,
} from "../../admin-ui.tsx";
import { formatCount } from "../../format.ts";

const PATH = "/yonetim/trendler";

const DRIFT_LABELS: Record<string, string> = {
  primary_mismatch: "Ana kategori eski değerle uyuşmuyor",
  themes_mismatch: "Temalar eski değerlerle uyuşmuyor",
  unexpected_secondary: "Sahiplenilmemiş koleksiyonda ikincil kategori var",
  category_projection_mismatch: "Eski kategori alanı ilişkilerden türetilenle farklı",
};
const LOSS_LABELS: Record<string, string> = {
  primary_not_in_legacy: "Ana kategori eski beş değerde yok",
  student_theme_hidden_by_primary:
    "Ana kategori + Öğrenci teması: eski alan yalnız ana kategoriyi taşır",
  secondary_categories: "İkincil kategoriler eski modelde yok",
  extra_themes: "Ek temalar eski modelde yok",
  seasonal_theme_differs_from_type: "Sezonluk teması tür alanından ayrışmış",
};

/**
 * Eşdeğerlik denetimi (karar 0317): eski `trend.category` / `trend_type` ile yeni ilişkilerin tutarlılığı.
 * SALT OKUNUR; hiçbir şey yazmaz ya da düzeltmez. Gerçek sapma, beklenen eski-model temsil kaybı ve
 * sahiplenilmemiş koleksiyonlar ayrı gösterilir. F3 (okuma geçişi) yalnız sapma yokken başlar.
 */
export default async function TrendEquivalencePage() {
  const { actor } = await requireCapability("trends.manage");
  const report = await getTrendEquivalenceReport(getDatabase(), actor);
  const drift = [...report.unowned.drift, ...report.owned.drift];
  return (
    <div className={styles.page}>
      <PageHeader
        title="Eşdeğerlik denetimi"
        description="Eski kategori alanı ile yeni kategori/tema ilişkilerinin tutarlılığı. Salt okunur: düzeltme yapmaz."
        actions={<Link href={PATH}>Trendlere dön</Link>}
      />
      <Panel
        id="ozet"
        title="Özet"
        actions={<DataBasis kind="count" />}
        description={
          report.clean
            ? "Gerçek sapma yok."
            : `Gerçek sapma var: ${formatCount(drift.length)} koleksiyon.`
        }
      >
        <p data-testid="equivalence-status">
          <StatusBadge tone={report.clean ? "success" : "warning"}>
            {report.clean ? "Temiz" : "Sapma var"}
          </StatusBadge>{" "}
          {`Toplam ${formatCount(report.total)} koleksiyon · editör yönetiminde ${formatCount(report.owned.count)} (tutarlı ${formatCount(report.owned.consistent)}) · sahiplenilmemiş ${formatCount(report.unowned.count)}`}
        </p>
      </Panel>

      <Panel
        id="sapma"
        title="Gerçek sapmalar"
        description="Düzeltilmesi gereken tutarsızlıklar. Sahipsiz: eski yazma yansımamış ya da sahip rolle elle değişiklik yapılmış. Sahipli: devirden sonra eski alan değişmiş."
        flush={drift.length > 0}
      >
        <DataTable<DriftItem>
          label="Gerçek sapmalar"
          rows={drift}
          rowKey={(row) => row.trendId}
          stack
          empty={<EmptyPanel title="Gerçek sapma yok" />}
          columns={[
            {
              key: "trend",
              header: "Koleksiyon",
              cell: (row) => <Link href={`${PATH}/${row.trendId}`}>{row.slug}</Link>,
            },
            {
              key: "codes",
              header: "Sapma",
              cell: (row) => row.codes.map((c) => DRIFT_LABELS[c] ?? c).join("; "),
            },
            {
              key: "values",
              header: "Eski alan / türetilen",
              cell: (row) => `${row.legacyCategory} / ${row.projectedCategory}`,
            },
          ]}
        />
      </Panel>

      <Panel
        id="kayip"
        title="Beklenen temsil kayıpları"
        description="Yeni modelin eski modelden fazlasını söylediği tutarlı durumlar. Sapma değildir, geçişi engellemez."
        flush={report.owned.expectedLosses.length > 0}
      >
        <DataTable<LossItem>
          label="Beklenen temsil kayıpları"
          rows={report.owned.expectedLosses}
          rowKey={(row) => row.trendId}
          stack
          empty={<EmptyPanel title="Kayıp yok" />}
          columns={[
            {
              key: "trend",
              header: "Koleksiyon",
              cell: (row) => <Link href={`${PATH}/${row.trendId}`}>{row.slug}</Link>,
            },
            {
              key: "codes",
              header: "Kayıp",
              cell: (row) => row.codes.map((c) => LOSS_LABELS[c] ?? c).join("; "),
            },
          ]}
        />
      </Panel>

      <Notice title="Sahiplenilmemiş koleksiyonlar">
        {`${formatCount(report.unowned.count)} koleksiyonu editör henüz devralmadı; atamaları migration ya da eski yazma kaynaklıdır ve eski değerlerden türetilir. Listeyi Trendler sayfasında "Migration / eski yazma kaynaklı" filtresiyle görebilirsin.`}
      </Notice>
    </div>
  );
}
