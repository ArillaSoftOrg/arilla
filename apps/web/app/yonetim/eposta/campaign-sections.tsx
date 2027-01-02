import type { CampaignListRow, EmailSettings } from "@arilla/core";
import Link from "next/link";
import styles from "../admin.module.css";
import { CampaignStatus, EmptyPanel, Notice, Pager, Panel, Stat, StatStrip } from "../admin-ui.tsx";
import { formatCount, formatDateOrDash } from "../format.ts";
import layout from "../kampanyalar/campaigns.module.css";
import { TableScroll } from "../table-scroll-client.tsx";

const SWITCHES = [
  ["teamNotifications", "Ekibe bildirim", "/yonetim/eposta?s=oto&id=team"],
  ["visitorConfirmations", "Ziyaretçiye onay", "/yonetim/eposta?s=oto&id=visitor"],
  ["priceAlerts", "Fiyat ve stok alarmı", "/yonetim/eposta?s=oto&id=price"],
  ["marketingEmails", "Pazarlama gönderimi", "/yonetim/kampanyalar"],
] as const satisfies readonly (readonly [keyof EmailSettings, string, string])[];

function processed(row: CampaignListRow): number {
  return row.counts.sent + row.counts.failed + row.counts.skipped;
}

/** Genel bakış: anahtar durumları ve en yeni kampanyalar (listenin ilk sayfası). */
export function OverviewSection({
  settings,
  recent,
}: {
  settings: EmailSettings;
  recent: readonly CampaignListRow[];
}) {
  const sending = recent.filter((row) => row.status === "sending");
  const attention = recent.filter((row) => row.status === "draft" || row.counts.failed > 0);

  return (
    <>
      <StatStrip label="Gönderim anahtarları" cards>
        {SWITCHES.map(([key, label, href]) => (
          <Stat key={key} label={label} value={settings[key] ? "Açık" : "Kapalı"} href={href} />
        ))}
      </StatStrip>
      <div className={layout.split}>
        <Panel id="gonderiliyor" title="Şu an gönderiliyor">
          {sending.length === 0 ? (
            <p className={styles.muted}>Son kampanyaların hiçbiri gönderim aşamasında değil.</p>
          ) : (
            sending.map((row) => (
              <label key={row.publicId} className={layout.meter}>
                <Link href={`/yonetim/kampanyalar/${row.publicId}`}>{row.title}</Link>
                <span className={styles.meta}>
                  {formatCount(processed(row))} / {formatCount(row.recipientCount ?? 0)} alıcı
                  işlendi, {formatCount(row.counts.failed)} başarısız,{" "}
                  {formatCount(row.counts.skipped)} atlandı
                </span>
                <progress value={processed(row)} max={row.recipientCount || 1} />
              </label>
            ))
          )}
        </Panel>
        <Panel id="bakilacak" title="Bakılacaklar">
          {attention.length === 0 ? (
            <p className={styles.muted}>Son kampanyalarda taslak ya da başarısız teslim yok.</p>
          ) : (
            <ul className={styles.previewList}>
              {attention.map((row) => (
                <li key={row.publicId}>
                  <Link href={`/yonetim/kampanyalar/${row.publicId}`}>{row.title}</Link>
                  <br />
                  <span className={styles.meta}>
                    {row.status === "draft"
                      ? "Taslak bekliyor"
                      : `${formatCount(row.counts.failed)} başarısız teslim`}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </>
  );
}

/** Gönderimi başlamış kampanyalar. Otomatik e-postalar için gönderim kaydı tutulmuyor. */
export function HistorySection({
  rows,
  page,
  hasNext,
}: {
  rows: readonly CampaignListRow[];
  page: number;
  hasNext: boolean;
}) {
  const started = rows.filter((row) => row.sendStartedAt !== null);
  return (
    <>
      {started.length === 0 ? (
        <EmptyPanel
          title="Bu sayfada gönderim yok."
          description="Gönderimi başlayan kampanyalar burada görünür."
        />
      ) : (
        <Panel id="gonderimler" title="Kampanya gönderimleri" flush>
          <TableScroll>
            <table className={`${styles.table} ${styles.tableStack}`}>
              <caption className={styles.srOnly}>Kampanya gönderimleri</caption>
              <thead>
                <tr>
                  <th scope="col">Kampanya</th>
                  <th scope="col">Durum</th>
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
                {started.map((row) => (
                  <tr key={row.publicId}>
                    <td data-label="Kampanya">
                      <Link href={`/yonetim/kampanyalar/${row.publicId}`}>{row.title}</Link>
                    </td>
                    <td data-label="Durum">
                      <CampaignStatus status={row.status} />
                    </td>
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
      <Pager
        prev={page > 1 ? `/yonetim/eposta?s=gecmis&sayfa=${page - 1}` : null}
        next={hasNext ? `/yonetim/eposta?s=gecmis&sayfa=${page + 1}` : null}
        label={`Sayfa ${page}`}
      />
      <Notice>
        Hesap, form ve alarm e-postaları için gönderim listesi tutulmuyor; burada yalnız kampanyalar
        görünür. "Sağlayıcıya verildi", iletinin alıcının kutusuna ulaştığını göstermez.
      </Notice>
    </>
  );
}
