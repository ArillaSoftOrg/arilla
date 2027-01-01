import {
  type AdminTrendRow,
  allowedTrendTransitions,
  isTrendStatus,
  listTrendClassifications,
  listTrendsForAdmin,
  TREND_STATUSES,
  type TrendClassificationSummary,
} from "@arilla/core";
import { getDatabase } from "@arilla/db";
import Link from "next/link";
import { requireCapability } from "../../lib/dal.ts";
import styles from "../admin.module.css";
import {
  DataBasis,
  DataTable,
  EmptyPanel,
  Notice,
  PageHeader,
  Panel,
  StatusBadge,
  Tabs,
} from "../admin-ui.tsx";
import { formatCount, hrefWith, trendCurationLabel, trendStatusLabel } from "../format.ts";
import {
  formatWindow,
  hasLegacyBoundary,
  matchesScheduleFilter,
  PHASE_TONE,
  phaseLabel,
  SCHEDULE_FILTERS,
  WARNING_TEXT,
} from "./schedule-ui.ts";
import { TrendActionsClient } from "./trend-actions-client.tsx";

const PATH = "/yonetim/trendler";

const CLASS_FILTERS = [
  ["primary", "Ana kategorili"],
  ["secondary_only", "Yalnız ikincil kategorili"],
  ["uncategorized", "Kategorisiz"],
] as const;
// Karar 0318: kapak kaydı. `missing_record` = özel kapak var ama kaynak/hak kaydı yok (eski kapaklar).
const COVER_FILTERS = [
  ["eksik", "Kaynak kaydı eksik", "missing_record"],
  ["var", "Kaynak kaydı var", "recorded"],
  ["yok", "Özel kapak yok", "none"],
] as const;
const SOURCE_FILTERS = [
  ["editor", "Editör yönetiyor"],
  ["migration", "Migration / eski yazma kaynaklı"],
] as const;

/**
 * Trend yönetimi (karar 0086, `trends.manage`, yalnızca yönetici). Görünürlük
 * public kuralla aynı hesaplanır (yayında + gösterilebilir ürün eşiği).
 * Değişiklikler gerekçe + taze giriş ister ve denetime yazılır. Koleksiyon
 * oluşturma ve elle seçilmiş ürünler `/yonetim/trendler/[id]` (karar 0149).
 */
export default async function TrendsAdminPage({
  searchParams,
}: {
  searchParams: Promise<{
    durum?: string;
    sinif?: string;
    kaynak?: string;
    kapak?: string;
    takvim?: string;
  }>;
}) {
  const { actor } = await requireCapability("trends.manage");
  const params = await searchParams;
  const status = isTrendStatus(params.durum) ? params.durum : undefined;
  const list = await listTrendsForAdmin(getDatabase(), actor, { status });
  // Karar 0317: sınıflandırma filtreleri. Sınıf: ana kategorili / yalnız ikincil / kategorisiz.
  // Kaynak: editörün yönettiği / migration ve eski yazma kaynaklı (editör henüz devralmadı).
  const summaries = new Map<number, TrendClassificationSummary>(
    (await listTrendClassifications(getDatabase(), actor)).map((c) => [c.trendId, c]),
  );
  const cls = CLASS_FILTERS.find(([value]) => value === params.sinif)?.[0];
  const source = SOURCE_FILTERS.find(([value]) => value === params.kaynak)?.[0];
  const coverFilter = COVER_FILTERS.find(([value]) => value === params.kapak);
  const scheduleFilter = SCHEDULE_FILTERS.find(([value]) => value === params.takvim)?.[0];
  const matches = (row: AdminTrendRow, ignore?: "sinif" | "kaynak" | "kapak" | "takvim") => {
    const c = summaries.get(row.id);
    if (!c) return false;
    if (cls && ignore !== "sinif" && c.state !== cls) return false;
    if (source && ignore !== "kaynak" && c.owned !== (source === "editor")) return false;
    if (coverFilter && ignore !== "kapak" && row.coverState !== coverFilter[2]) return false;
    if (scheduleFilter && ignore !== "takvim" && !matchesScheduleFilter(scheduleFilter, row)) {
      return false;
    }
    return true;
  };
  const allRows = list.rows;
  list.rows = allRows.filter((row) => matches(row));
  const cover = coverFilter?.[0];
  const filtered = Boolean(status || cls || source || cover || scheduleFilter);
  const keep = {
    durum: status,
    sinif: cls,
    kaynak: source,
    kapak: cover,
    takvim: scheduleFilter,
  };
  const total = list.counts.reduce((sum, row) => sum + row.count, 0);
  const visible = list.rows.filter((row) => row.listedNow).length;
  const hiddenAfterPolicy = list.rows.filter(
    (row) => row.listedNow && !row.listedAfterPolicy,
  ).length;

  return (
    <div className={styles.page}>
      <PageHeader
        title="Trendler"
        description={`Koleksiyonlar: yayın durumu, görünürlük, öne çıkarma, sıra ve ürünler. Bir trend yalnızca yayındaysa ve en az ${list.minProducts} gösterilebilir ürünü (görselli, fiyatlı, stokta) varsa /trendler'de görünür; daha azıyla yayına alınamaz.`}
        actions={
          <span className={styles.row}>
            <Link href={`${PATH}/yeni`}>Yeni koleksiyon</Link>
            <Link href={`${PATH}/vitrinler`}>Tematik vitrinler</Link>
            <Link href={`${PATH}/terimler`}>Kategori ve temalar</Link>
            <Link href={`${PATH}/denetim`}>Eşdeğerlik denetimi</Link>
            <Tabs
              label="Durum"
              items={[
                {
                  href: hrefWith(PATH, { ...keep, durum: undefined }),
                  label: "Tümü",
                  active: !status,
                  count: total,
                },
                ...TREND_STATUSES.map((value) => ({
                  href: hrefWith(PATH, { ...keep, durum: value }),
                  label: trendStatusLabel(value),
                  active: status === value,
                  count: list.counts.find((row) => row.status === value)?.count ?? 0,
                })),
              ]}
            />
          </span>
        }
      />

      <Panel
        id="siniflandirma"
        title="Kategori ve tema filtreleri"
        description="Kategorisiz, yalnız ikincil kategorili ve migration kaynaklı atamaları ayırt eder. Bir koleksiyon editör devralınca (kategori/tema seçicisinde ilk kayıt) 'Editör yönetiyor' olur."
      >
        <div className={styles.list}>
          <Tabs
            label="Sınıflandırma"
            items={[
              {
                href: hrefWith(PATH, { ...keep, sinif: undefined }),
                label: "Tümü",
                active: !cls,
                count: allRows.filter((row) => matches(row, "sinif")).length,
              },
              ...CLASS_FILTERS.map(([value, label]) => ({
                href: hrefWith(PATH, { ...keep, sinif: value }),
                label,
                active: cls === value,
                count: allRows.filter(
                  (row) => matches(row, "sinif") && summaries.get(row.id)?.state === value,
                ).length,
              })),
            ]}
          />
          <Tabs
            label="Kaynak"
            items={[
              {
                href: hrefWith(PATH, { ...keep, kaynak: undefined }),
                label: "Tüm kaynaklar",
                active: !source,
                count: allRows.filter((row) => matches(row, "kaynak")).length,
              },
              ...SOURCE_FILTERS.map(([value, label]) => ({
                href: hrefWith(PATH, { ...keep, kaynak: value }),
                label,
                active: source === value,
                count: allRows.filter(
                  (row) =>
                    matches(row, "kaynak") && summaries.get(row.id)?.owned === (value === "editor"),
                ).length,
              })),
            ]}
          />
        </div>
      </Panel>

      <Panel
        id="kapak-filtre"
        title="Kapak kaydı"
        description="Özel kapağı olup kaynak ve kullanım hakkı kaydı girilmemiş (eski) koleksiyonları ayırır. Kaydı koleksiyon sayfasındaki Kapak görseli bölümünden tamamla."
      >
        <Tabs
          label="Kapak kaydı"
          items={[
            {
              href: hrefWith(PATH, { ...keep, kapak: undefined }),
              label: "Tümü",
              active: !cover,
              count: allRows.filter((row) => matches(row, "kapak")).length,
            },
            ...COVER_FILTERS.map(([value, label, state]) => ({
              href: hrefWith(PATH, { ...keep, kapak: value }),
              label,
              active: cover === value,
              count: allRows.filter((row) => matches(row, "kapak") && row.coverState === state)
                .length,
            })),
          ]}
        />
      </Panel>

      <Panel
        id="takvim-filtre"
        title="Yayın takvimi"
        description={
          list.policyEnabled
            ? "Takvim politikası AÇIK: yaklaşan ve biten koleksiyonlar public listelerde görünmez."
            : `Takvim politikası KAPALI: faz bilgisi yalnız bilgilendirir, public görünürlük değişmez. Politika açılırsa şu an listelenen ${formatCount(hiddenAfterPolicy)} koleksiyon listeden çıkar.`
        }
      >
        <Tabs
          label="Takvim"
          items={[
            {
              href: hrefWith(PATH, { ...keep, takvim: undefined }),
              label: "Tümü",
              active: !scheduleFilter,
              count: allRows.filter((row) => matches(row, "takvim")).length,
            },
            ...SCHEDULE_FILTERS.map(([value, label]) => ({
              href: hrefWith(PATH, { ...keep, takvim: value }),
              label,
              active: scheduleFilter === value,
              count: allRows.filter(
                (row) => matches(row, "takvim") && matchesScheduleFilter(value, row),
              ).length,
            })),
          ]}
        />
      </Panel>

      <Panel
        id="liste"
        title={status ? `${trendStatusLabel(status)} trendler` : "Tüm trendler"}
        description={`Listede ${formatCount(list.rows.length)} trend; public listede görünen: ${formatCount(visible)}. Sıra: public sıralama (sort_order).`}
        actions={<DataBasis kind="count" />}
        flush={list.rows.length > 0}
      >
        <DataTable<AdminTrendRow>
          label="Trendler"
          rows={list.rows}
          rowKey={(row) => row.id}
          stack
          empty={<EmptyPanel title="Bu durumda trend yok" />}
          columns={[
            { key: "order", header: "Sıra", numeric: true, cell: (row) => row.sortOrder },
            {
              key: "title",
              header: "Trend",
              cell: (row) => (
                <span className={styles.list}>
                  <Link href={`${PATH}/${row.id}`}>{row.title}</Link>
                  <span className={styles.meta}>{`/${row.slug}`}</span>
                </span>
              ),
            },
            {
              key: "classification",
              header: "Kategori / tema",
              cell: (row) => {
                const c = summaries.get(row.id);
                if (!c) return <span className={styles.meta}>—</span>;
                return (
                  <span className={styles.list}>
                    <span>
                      {c.state === "primary"
                        ? c.primaryLabel
                        : c.state === "secondary_only"
                          ? "Ana kategori yok (yalnız ikincil)"
                          : "Kategorisiz"}
                    </span>
                    {c.secondaryLabels.length > 0 ? (
                      <span
                        className={styles.meta}
                      >{`İkincil: ${c.secondaryLabels.join(", ")}`}</span>
                    ) : null}
                    {c.themeLabels.length > 0 ? (
                      <span className={styles.meta}>{`Tema: ${c.themeLabels.join(", ")}`}</span>
                    ) : null}
                    <StatusBadge tone={c.owned ? "success" : "neutral"}>
                      {c.owned ? "Editör" : "Migration / eski yazma"}
                    </StatusBadge>
                  </span>
                );
              },
            },
            {
              key: "cover",
              header: "Kapak",
              cell: (row) =>
                row.coverState === "missing_record" ? (
                  <StatusBadge tone="warning">Kaynak kaydı eksik</StatusBadge>
                ) : row.coverState === "recorded" ? (
                  <StatusBadge tone="success">Kayıtlı</StatusBadge>
                ) : (
                  <span className={styles.meta}>Otomatik kolaj</span>
                ),
            },
            {
              key: "curation",
              header: "Ürün seçimi",
              cell: (row) => trendCurationLabel(row.curation),
            },
            {
              key: "status",
              header: "Yayın durumu",
              cell: (row) => (
                <StatusBadge tone={row.status === "published" ? "success" : "neutral"}>
                  {trendStatusLabel(row.status)}
                </StatusBadge>
              ),
            },
            {
              key: "visible",
              header: "Public görünürlük",
              cell: (row) => (
                <span className={styles.list}>
                  {row.listedNow ? (
                    <StatusBadge tone="success">Listede</StatusBadge>
                  ) : row.visible ? (
                    <StatusBadge tone="warning">Listede değil (takvim)</StatusBadge>
                  ) : row.status === "published" ? (
                    <StatusBadge tone="warning">{`Eşik altı (${row.showableProducts}/${list.minProducts})`}</StatusBadge>
                  ) : (
                    <span className={styles.meta}>—</span>
                  )}
                  {row.visible && !row.listedNow ? (
                    <span className={styles.meta}>
                      Adres açık{row.indexableNow ? ", aranabilir" : ", noindex"}
                    </span>
                  ) : null}
                  {!list.policyEnabled && row.listedNow && !row.listedAfterPolicy ? (
                    <span className={styles.meta}>Politika açılınca listeden çıkar</span>
                  ) : null}
                </span>
              ),
            },
            {
              key: "products",
              header: "Ürün (gösterilebilir / bağlı)",
              numeric: true,
              cell: (row) =>
                `${formatCount(row.showableProducts)} / ${formatCount(row.linkedProducts)}`,
            },
            {
              key: "featured",
              header: "Öne çıkan",
              cell: (row) => (row.featured ? "Evet" : "Hayır"),
            },
            {
              key: "window",
              header: "Takvim",
              cell: (row) => (
                <span className={styles.list}>
                  <StatusBadge tone={PHASE_TONE[row.phase]}>
                    {phaseLabel(row.phase, row.trendType)}
                  </StatusBadge>
                  {row.phase !== "permanent" && (row.activeFrom || row.activeUntil) ? (
                    <span className={styles.meta}>
                      {formatWindow(row.activeFrom, row.activeUntil)}
                      {hasLegacyBoundary(row.activeFrom, row.activeUntil)
                        ? " (eski saatli kayıt)"
                        : ""}
                    </span>
                  ) : null}
                  {row.warnings.map((code) => (
                    <span key={code} className={styles.meta}>{`Uyarı: ${WARNING_TEXT[code]}`}</span>
                  ))}
                </span>
              ),
            },
            {
              key: "actions",
              header: "İşlem",
              cell: (row) => {
                const index = list.rows.indexOf(row);
                return (
                  <TrendActionsClient
                    row={{
                      id: row.id,
                      title: row.title,
                      status: row.status,
                      featured: row.featured,
                      transitions: allowedTrendTransitions(row.status),
                      belowThreshold: row.showableProducts < list.minProducts,
                      // Sıra komşusu filtre dışı olabilir: yalnızca tam listede kenar gizlenir.
                      isFirst: !filtered && index === 0,
                      isLast: !filtered && index === list.rows.length - 1,
                    }}
                  />
                );
              },
            },
          ]}
        />
      </Panel>

      <Notice title="Kapsam">
        Otomatik koleksiyonların ürünlerini curate toplu işi (services/ingest/curate) seçer; elle
        seçilmiş koleksiyonların ürünleri, ayrıntıları, yayın penceresi ve kapak görseli koleksiyon
        sayfasından yönetilir ve curate onlara dokunmaz. Her değişiklik gerekçesiyle denetim kaydına
        yazılır.
      </Notice>
    </div>
  );
}
