import { istanbulToday, listReports } from "@arilla/core";
import { getDatabase } from "@arilla/db";
import { Button } from "@arilla/ui";
import Link from "next/link";
import { requireCapability } from "../../lib/dal.ts";
import styles from "../admin.module.css";
import { DataTable, EmptyPanel, FilterField, Notice, PageHeader, Panel } from "../admin-ui.tsx";
import { formatDateOrDash } from "../format.ts";
import { generateReportAction } from "./actions.ts";

export const dynamic = "force-dynamic";

type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function RaporlarPage({ searchParams }: { searchParams: Search }) {
  const { actor } = await requireCapability("reports.read");
  const [reports, params] = await Promise.all([listReports(getDatabase(), actor), searchParams]);
  const today = istanbulToday();

  return (
    <div className={styles.page}>
      <PageHeader
        title="Raporlar"
        description="Dönemlik kullanım raporu. Her rapor numaralanır, değiştirilmeden saklanır ve yalnız toplam sayı içerir."
      />
      {params.hata === "donem" ? (
        <Notice tone="warning">
          Dönem geçersiz: başlangıç bitişten sonra olamaz, bitiş bugünü aşamaz, en çok 366 gün.
        </Notice>
      ) : null}
      <Panel id="yeni" title="Yeni rapor">
        <form action={generateReportAction} className={`${styles.filters} ${styles.filterBar}`}>
          <FilterField label="Başlangıç">
            <input type="date" name="from" required defaultValue={`${today.slice(0, 7)}-01`} />
          </FilterField>
          <FilterField label="Bitiş">
            <input type="date" name="to" required defaultValue={today} max={today} />
          </FilterField>
          <div className={styles.filterActions}>
            <Button type="submit" variant="accent">
              Rapor oluştur
            </Button>
          </div>
        </form>
      </Panel>
      <Panel id="liste" title="Oluşturulan raporlar" flush>
        <DataTable
          label="Oluşturulan raporlar"
          stack
          rows={reports}
          rowKey={(row) => row.number}
          empty={<EmptyPanel title="Henüz rapor yok" />}
          columns={[
            {
              key: "number",
              header: "Rapor no",
              cell: (row) => <Link href={`/yonetim/raporlar/${row.number}`}>{row.number}</Link>,
            },
            { key: "period", header: "Dönem", cell: (row) => `${row.from} – ${row.to}` },
            { key: "version", header: "Sürüm", numeric: true, cell: (row) => row.version },
            { key: "at", header: "Üretim", cell: (row) => formatDateOrDash(row.generatedAt) },
          ]}
        />
      </Panel>
    </div>
  );
}
