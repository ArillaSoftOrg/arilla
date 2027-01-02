import { getReport, type ReportRow } from "@arilla/core";
import { getDatabase } from "@arilla/db";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireCapability } from "../../../lib/dal.ts";
import styles from "../../admin.module.css";
import { DataTable, PageHeader, Panel, Stat, StatStrip } from "../../admin-ui.tsx";
import { formatCount } from "../../format.ts";
import { PrintButton } from "./print-button-client.tsx";

export const dynamic = "force-dynamic";

const STATUS = {
  measured: "Ölçüldü",
  archived: "Arşivden",
  unmeasured: "Ölçülemedi",
} as const;

const generatedFormat = new Intl.DateTimeFormat("tr-TR", {
  dateStyle: "long",
  timeStyle: "short",
  timeZone: "Europe/Istanbul",
});

/** Unmeasured is written out; a segment the source cannot separate is a dash. */
function value(row: ReportRow, segment: keyof ReportRow["values"]): string {
  const count = row.values[segment];
  if (count !== null) return formatCount(count);
  return row.status === "unmeasured" && segment === "all" ? "Ölçülemedi" : "–";
}

export default async function RaporPage({ params }: { params: Promise<{ number: string }> }) {
  const { actor } = await requireCapability("reports.read");
  const report = await getReport(getDatabase(), actor, (await params).number);
  if (!report) notFound();
  const { document, sha256 } = report;

  return (
    <div className={styles.page}>
      <PageHeader
        title={`ManiCepte kullanım raporu ${document.number}`}
        description={`Dönem ${document.from} – ${document.to} (Europe/Istanbul)${
          document.incomplete ? "; son gün tamamlanmadan alındı" : ""
        }. Üretim ${generatedFormat.format(new Date(document.generatedAt))}. Sürüm ${
          document.version
        }, tanım sürümü ${document.definitionVersion}.`}
        actions={
          <div className={`${styles.filterActions} ${styles.noPrint}`}>
            <PrintButton />
            <a href={`/yonetim/raporlar/${document.number}/csv`} download>
              CSV indir
            </a>
            <Link href="/yonetim/raporlar">Raporlara dön</Link>
          </div>
        }
      />
      <StatStrip label="Ölçüm durumu" cards>
        {(Object.keys(STATUS) as (keyof typeof STATUS)[]).map((status) => (
          <Stat
            key={status}
            label={STATUS[status]}
            value={formatCount(document.rows.filter((row) => row.status === status).length)}
            note="ölçüm"
          />
        ))}
      </StatStrip>
      <Panel id="sayilar" title="Sayılar" flush>
        <DataTable
          label="Rapor sayıları"
          rows={document.rows}
          rowKey={(row) => row.metric}
          stack
          columns={[
            { key: "label", header: "Ölçüm", cell: (row) => row.label },
            {
              key: "external",
              header: "Dış hesap",
              numeric: true,
              cell: (row) => value(row, "external"),
            },
            { key: "staff", header: "Ekip", numeric: true, cell: (row) => value(row, "staff") },
            { key: "guest", header: "Misafir", numeric: true, cell: (row) => value(row, "guest") },
            { key: "all", header: "Tümü", numeric: true, cell: (row) => value(row, "all") },
            { key: "status", header: "Durum", cell: (row) => STATUS[row.status] },
          ]}
        />
      </Panel>
      <Panel id="yontem" title="Kaynaklar ve yöntem">
        <ul>
          <li>
            Sayılar ManiCepte’nin kendi veritabanından alınmıştır; bağımsız denetimden geçmemiştir.
          </li>
          <li>
            “Ekip” yönetici ve moderatör rollü hesaplardır; diğer hesaplar “dış hesap” sayılır.
            Ayrım rapor anındaki role göredir. Silinen hesaplar sayılmaz.
          </li>
          <li>Hesap sayısı gerçek kişi sayısı değildir. Sayılar birbirine eklenmemelidir.</li>
          {document.rows
            .filter((row) => row.note)
            .map((row) => (
              <li key={row.metric}>
                {row.label}: {row.note} {row.source === "-" ? "" : `(${row.source})`}
              </li>
            ))}
        </ul>
      </Panel>
      <Panel id="dogrulama" title="Bütünlük ve imza">
        <p>CSV dosyasının SHA-256 özeti:</p>
        <p>
          <code style={{ overflowWrap: "anywhere" }}>{sha256}</code>
        </p>
        <p>
          Özet, dosyanın sonradan değişmediğini gösterir; içindeki verinin doğruluğunu kanıtlamaz.
        </p>
        <p>Yetkili adı soyadı:</p>
        <p>Tarih ve imza:</p>
      </Panel>
    </div>
  );
}
