import { listTrendShowcases, type ShowcaseAdminRow } from "@arilla/core";
import { getDatabase } from "@arilla/db";
import Link from "next/link";
import { requireCapability } from "../../../lib/dal.ts";
import styles from "../../admin.module.css";
import { DataTable, EmptyPanel, Notice, PageHeader, Panel, StatusBadge } from "../../admin-ui.tsx";
import { formatCount } from "../../format.ts";
import { TermCreateClient } from "../terimler/term-actions-client.tsx";
import { SHOWCASE_PHASE, showcaseWindow } from "./phase.ts";
import { LimitDialog, MoveShowcaseDialog } from "./showcase-client.tsx";

const PATH = "/yonetim/trendler";

/** Tematik vitrinler (karar 0359, `trends.manage`): sıra, durum, görünürlük ve sınır. */
export default async function TrendShowcasesPage() {
  const { actor } = await requireCapability("trends.manage");
  const { rows, limit } = await listTrendShowcases(getDatabase(), actor);
  const ids = rows.map((row) => row.id);
  return (
    <div className={styles.page}>
      <PageHeader
        title="Tematik vitrinler"
        description="Trendler sayfasındaki tematik bölümler. Vitrin bir temadır; koleksiyonlar kopyalanmaz ve ana kategorilerinde kalır."
        actions={<Link href={PATH}>Trendlere dön</Link>}
      />
      <Panel
        id="vitrinler"
        title="Vitrinler"
        description={`${formatCount(rows.length)} vitrin; sayfada en çok ${limit} tanesi gösterilir, şu an ${formatCount(rows.filter((r) => r.shown).length)}.`}
        actions={
          <span className={styles.row}>
            <LimitDialog limit={limit} />
            <TermCreateClient kind="theme" noun="vitrin" />
          </span>
        }
        flush={rows.length > 0}
      >
        <DataTable<ShowcaseAdminRow>
          label="Vitrinler"
          rows={rows}
          rowKey={(row) => row.id}
          stack
          empty={<EmptyPanel title="Vitrin yok" />}
          columns={[
            {
              key: "label",
              header: "Vitrin",
              cell: (row) => (
                <span className={styles.list}>
                  <Link href={`${PATH}/vitrinler/${row.id}`}>{row.label}</Link>
                  <span className={styles.meta}>{row.slug}</span>
                </span>
              ),
            },
            {
              key: "phase",
              header: "Durum",
              cell: (row) => (
                <span className={styles.list}>
                  <StatusBadge tone={SHOWCASE_PHASE[row.phase].tone}>
                    {SHOWCASE_PHASE[row.phase].label}
                  </StatusBadge>
                  {row.isVisible ? null : <span className={styles.meta}>Tema gizli</span>}
                </span>
              ),
            },
            {
              key: "window",
              header: "Tarih",
              cell: (row) => showcaseWindow(row.firstDay, row.lastDay),
            },
            {
              key: "members",
              header: "Koleksiyon (yayında / toplam)",
              numeric: true,
              cell: (row) => `${row.liveMemberCount} / ${row.memberCount}`,
            },
            { key: "shown", header: "Sayfada", cell: (row) => (row.shown ? "Görünüyor" : "Yok") },
            {
              key: "order",
              header: "Sıra",
              cell: (row) => (
                <span className={styles.row}>
                  <MoveShowcaseDialog ids={ids} index={ids.indexOf(row.id)} step={-1} />
                  <MoveShowcaseDialog ids={ids} index={ids.indexOf(row.id)} step={1} />
                </span>
              ),
            },
          ]}
        />
      </Panel>
      <Notice title="Görünme koşulu">
        Vitrin yayında, tarihleri içinde, teması görünür ve en az bir yayındaki koleksiyonu olmalı.
        Boş vitrin hiçbir zaman gösterilmez.
      </Notice>
    </div>
  );
}
