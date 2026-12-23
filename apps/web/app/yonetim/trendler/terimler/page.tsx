import { listTrendTerms, type TrendTermRow } from "@arilla/core";
import { getDatabase } from "@arilla/db";
import Link from "next/link";
import { requireCapability } from "../../../lib/dal.ts";
import styles from "../../admin.module.css";
import { DataTable, EmptyPanel, Notice, PageHeader, Panel, StatusBadge } from "../../admin-ui.tsx";
import { formatCount } from "../../format.ts";
import { TermActionsClient, TermCreateClient } from "./term-actions-client.tsx";

const PATH = "/yonetim/trendler";

/**
 * Kategori ve tema terimleri (karar 0317, `trends.manage`): oluşturma, etiket, gizleme, sıra ve
 * kullanım sayıları. Terimler silinmez; gizlenir. Yeni atamada gizli terim sunulmaz, mevcut atamalar
 * korunur. Kamuya açık /trendler bu terimleri henüz OKUMAZ (F3).
 */
export default async function TrendTermsPage() {
  const { actor } = await requireCapability("trends.manage");
  const terms = await listTrendTerms(getDatabase(), actor);
  const sections = [
    {
      kind: "category" as const,
      title: "Kategoriler",
      rows: terms.filter((t) => t.kind === "category"),
    },
    { kind: "theme" as const, title: "Temalar", rows: terms.filter((t) => t.kind === "theme") },
  ];
  return (
    <div className={styles.page}>
      <PageHeader
        title="Kategori ve temalar"
        description="Koleksiyonların ana kategorisi, ikincil kategorileri ve temaları buradaki terimlerden seçilir. Sıra, sayfadaki sekme ve bölüm sırasıdır. Temalarda ayrıca tekilleştirme önceliği vardır (düşük sayı yüksek öncelik): birden çok temadaki koleksiyon en yüksek öncelikli temanın şeridinde görünür; sıra bundan bağımsızdır."
        actions={<Link href={PATH}>Trendlere dön</Link>}
      />
      {sections.map((section) => (
        <Panel
          key={section.kind}
          id={section.kind}
          title={section.title}
          description={`${formatCount(section.rows.length)} terim; gizli: ${formatCount(section.rows.filter((t) => !t.isVisible).length)}.`}
          actions={<TermCreateClient kind={section.kind} />}
          flush={section.rows.length > 0}
        >
          <DataTable<TrendTermRow>
            rows={section.rows}
            rowKey={(row) => row.id}
            stack
            empty={<EmptyPanel title="Terim yok" />}
            columns={[
              { key: "order", header: "Sıra", numeric: true, cell: (row) => row.sortOrder },
              {
                key: "label",
                header: "Etiket",
                cell: (row) => (
                  <span className={styles.list}>
                    <span>{row.label}</span>
                    <span className={styles.meta}>{row.slug}</span>
                  </span>
                ),
              },
              {
                key: "visible",
                header: "Görünürlük",
                cell: (row) => (
                  <StatusBadge tone={row.isVisible ? "success" : "neutral"}>
                    {row.isVisible ? "Görünür" : "Gizli"}
                  </StatusBadge>
                ),
              },
              ...(section.kind === "theme"
                ? [
                    {
                      key: "rank",
                      header: "Tekilleştirme önceliği (düşük = yüksek)",
                      numeric: true,
                      cell: (row: TrendTermRow) => row.dedupeRank,
                    },
                    {
                      key: "description",
                      header: "Açıklama",
                      cell: (row: TrendTermRow) =>
                        row.description ?? <span className={styles.meta}>Yok</span>,
                    },
                  ]
                : []),
              {
                key: "usage",
                header: "Kullanım (koleksiyon)",
                numeric: true,
                cell: (row) => formatCount(row.trendCount),
              },
              {
                key: "actions",
                header: "İşlem",
                cell: (row) => (
                  <TermActionsClient
                    row={{
                      id: row.id,
                      kind: row.kind,
                      label: row.label,
                      isVisible: row.isVisible,
                      dedupeRank: row.dedupeRank,
                      description: row.description,
                      kindOrder: section.rows.map((t) => t.id),
                      index: section.rows.indexOf(row),
                    }}
                  />
                ),
              },
            ]}
          />
        </Panel>
      ))}
      <Notice title="Kurallar">
        Slug oluşturulduktan sonra değişmez. Kategori ve tema slug&apos;ları ortak olarak tekildir
        ve sayfa adresleriyle çakışan değerler reddedilir. Bir koleksiyonun ana kategorisi isteğe
        bağlıdır; ikincil kategori sayısında sınır yoktur.
      </Notice>
    </div>
  );
}
