import { listForms } from "@arilla/core";
import { getDatabase } from "@arilla/db";
import Link from "next/link";
import { requireCapability } from "../../lib/dal.ts";
import styles from "../admin.module.css";
import {
  EmptyPanel,
  PageHeader,
  Pager,
  Panel,
  Stat,
  StatStrip,
  StatusBadge,
} from "../admin-ui.tsx";
import { formatCount, formatDateTime, positiveInt, statusLabel } from "../format.ts";
import layout from "../kampanyalar/campaigns.module.css";
import { TableScroll } from "../table-scroll-client.tsx";

const KIND_LABELS = { survey: "Anket", onboarding: "Onboarding" } as const;
const AUDIENCE_LABELS = {
  public: "Herkese açık",
  authenticated: "Giriş yapmış",
  early_access: "Erken erişim",
} as const;

/**
 * Form / anket merkezi (docs/decisions/0058). Yalnızca `forms.manage`
 * (yönetici). Geri bildirimden (`/geri-bildirim`) ayrıdır: burada bizim
 * kullanıcıya sorduğumuz yapılandırılmış sorular yönetilir.
 */
export default async function FormsPage({
  searchParams,
}: {
  searchParams: Promise<{ sayfa?: string }>;
}) {
  const { actor } = await requireCapability("forms.manage");
  const page = positiveInt((await searchParams).sayfa) ?? 1;
  const { rows, hasNext } = await listForms(getDatabase(), actor, page);

  return (
    <div className={styles.page}>
      <PageHeader
        title="Formlar"
        actions={
          <Link href="/yonetim/formlar/yeni" className={layout.cta}>
            Yeni form oluştur
          </Link>
        }
      >
        <p className={styles.muted}>
          Yayınlanan formlar <code>/anket/&lt;adres&gt;</code> bağlantısıyla paylaşılır.
        </p>
      </PageHeader>

      {rows.length > 0 ? (
        <StatStrip label="Bu sayfadaki formlar" cards>
          <Stat label="Bu sayfadaki form" value={formatCount(rows.length)} />
          <Stat
            label="Yayında"
            value={formatCount(rows.filter((row) => row.status === "published").length)}
          />
          <Stat
            label="Taslak"
            value={formatCount(rows.filter((row) => row.status === "draft").length)}
          />
          <Stat
            label="Kapalı"
            value={formatCount(rows.filter((row) => row.status === "closed").length)}
          />
        </StatStrip>
      ) : null}

      {rows.length === 0 ? (
        <EmptyPanel title="Henüz form yok." description="İlk formu oluştur." />
      ) : (
        <Panel id="form-listesi" title="Form listesi" flush>
          <TableScroll>
            <table className={`${styles.table} ${styles.tableStack}`}>
              <caption className={styles.srOnly}>Formlar</caption>
              <thead>
                <tr>
                  <th scope="col">Başlık</th>
                  <th scope="col">Tür</th>
                  <th scope="col">Durum</th>
                  <th scope="col">Hedef kitle</th>
                  <th scope="col" className={styles.num}>
                    Yanıt
                  </th>
                  <th scope="col">Oluşturma</th>
                  <th scope="col">İşlemler</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td data-label="Başlık">
                      <Link href={`/yonetim/formlar/${row.id}`}>{row.title}</Link>
                      <br />
                      <span className={styles.meta}>/anket/{row.slug}</span>
                    </td>
                    <td data-label="Tür">{KIND_LABELS[row.kind]}</td>
                    <td data-label="Durum">
                      <StatusBadge tone={row.status === "published" ? "success" : "neutral"}>
                        {statusLabel(row.status)}
                      </StatusBadge>
                    </td>
                    <td data-label="Hedef kitle">{AUDIENCE_LABELS[row.audience]}</td>
                    <td data-label="Yanıt" className={styles.num}>
                      {formatCount(row.responseCount)}
                    </td>
                    <td data-label="Oluşturma" className={styles.nowrap}>
                      {formatDateTime(row.createdAt)}
                    </td>
                    <td data-label="İşlemler">
                      <Link href={`/yonetim/formlar/${row.id}`}>
                        {row.status === "published" ? "Düzenle / Kapat" : "Düzenle / Aç"}
                      </Link>
                      {" · "}
                      <Link href={`/yonetim/formlar/${row.id}/sonuclar`}>Sonuçlar</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        </Panel>
      )}
      <Pager
        prev={page > 1 ? `/yonetim/formlar?sayfa=${page - 1}` : null}
        next={hasNext ? `/yonetim/formlar?sayfa=${page + 1}` : null}
        label={`Sayfa ${page}`}
      />
    </div>
  );
}
