import { listCampaigns } from "@arilla/core";
import { getDatabase } from "@arilla/db";
import Link from "next/link";
import { requireCapability } from "../../lib/dal.ts";
import styles from "../admin.module.css";
import { CampaignStatus, EmptyPanel, Notice, PageHeader, Pager, Panel } from "../admin-ui.tsx";
import { EmailTabs } from "../eposta/email-tabs.tsx";
import { formatCount, formatDateOrDash, formatDateTime, positiveInt } from "../format.ts";
import { TableScroll } from "../table-scroll-client.tsx";
import layout from "./campaigns.module.css";

/**
 * Pazarlama e-postası kampanyaları (docs/decisions/0048). Yalnızca
 * `marketing.manage` (yönetici). Listeden gönderim yapılmaz: gerçek gönderim
 * yalnızca kampanya sayfasında, test ve onaydan sonra.
 */
export default async function CampaignsPage({
  searchParams,
}: {
  searchParams: Promise<{ sayfa?: string }>;
}) {
  const { actor } = await requireCapability("marketing.manage");
  const page = positiveInt((await searchParams).sayfa) ?? 1;
  const { rows, hasNext } = await listCampaigns(getDatabase(), actor, page);

  return (
    <div className={styles.page}>
      <PageHeader
        title="E-posta kampanyaları"
        actions={
          <Link href="/yonetim/kampanyalar/yeni" className={layout.cta}>
            Yeni kampanya
          </Link>
        }
      >
        <p className={styles.muted}>
          Yalnızca pazarlama e-postası iznini vermiş, doğrulanmış adresli hesaplara gider. İzin, her
          ileti gönderilmeden hemen önce yeniden denetlenir.
        </p>
      </PageHeader>
      <EmailTabs active="kampanya" />

      {rows.length === 0 ? (
        <EmptyPanel
          title="Henüz kampanya yok."
          description="İlk taslağı Yeni kampanya ile oluştur."
        />
      ) : (
        <Panel id="kampanya-listesi" title="Kampanya listesi" flush>
          <TableScroll>
            <table className={`${styles.table} ${styles.tableStack}`}>
              <caption className={styles.srOnly}>Kampanyalar</caption>
              <thead>
                <tr>
                  <th scope="col">Kampanya</th>
                  <th scope="col">Durum</th>
                  <th scope="col">Oluşturma</th>
                  <th scope="col">Oluşturan</th>
                  <th scope="col" className={styles.num}>
                    Alıcı
                  </th>
                  <th scope="col" className={styles.num}>
                    Sağlayıcıya verildi
                  </th>
                  <th scope="col" className={styles.num}>
                    Başarısız
                  </th>
                  <th scope="col" className={styles.num}>
                    Atlandı
                  </th>
                  <th scope="col">Gönderim / bitiş</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.publicId}>
                    <td data-label="Kampanya">
                      <Link href={`/yonetim/kampanyalar/${row.publicId}`}>{row.title}</Link>
                      <br />
                      <span className={styles.meta}>{row.subject}</span>
                    </td>
                    <td data-label="Durum">
                      <CampaignStatus status={row.status} />
                    </td>
                    <td data-label="Oluşturma" className={styles.nowrap}>
                      {formatDateTime(row.createdAt)}
                    </td>
                    <td data-label="Oluşturan">{row.creatorLabel ?? "—"}</td>
                    <td data-label="Alıcı" className={styles.num}>
                      {row.recipientCount === null ? "—" : formatCount(row.recipientCount)}
                    </td>
                    <td data-label="Sağlayıcıya verildi" className={styles.num}>
                      {formatCount(row.counts.sent)}
                    </td>
                    <td data-label="Başarısız" className={styles.num}>
                      {formatCount(row.counts.failed)}
                    </td>
                    <td data-label="Atlandı" className={styles.num}>
                      {formatCount(row.counts.skipped)}
                    </td>
                    <td data-label="Gönderim / bitiş">
                      {formatDateOrDash(row.sendStartedAt)}
                      <br />
                      <span className={styles.meta}>{formatDateOrDash(row.completedAt)}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        </Panel>
      )}
      <Notice>
        "Sağlayıcıya verildi", e-posta sağlayıcısının iletiyi kabul ettiği anlamına gelir; alıcının
        kutusuna ulaştığını göstermez.
      </Notice>
      <Pager
        prev={page > 1 ? `/yonetim/kampanyalar?sayfa=${page - 1}` : null}
        next={hasNext ? `/yonetim/kampanyalar?sayfa=${page + 1}` : null}
        label={`Sayfa ${page}`}
      />
    </div>
  );
}
