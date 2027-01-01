import {
  CATALOG_PUBLISH_LIMIT_MAX,
  CATALOG_PUBLISH_LIMIT_MIN,
  getCatalogPublishSettingsForAdmin,
} from "@arilla/core";
import { getDatabase } from "@arilla/db";
import { requireCapability } from "../../../lib/dal.ts";
import styles from "../../admin.module.css";
import { Notice, PageHeader, Panel, StatusText } from "../../admin-ui.tsx";
import { formatCount, formatDateOrDash } from "../../format.ts";
import { TableScroll } from "../../table-scroll-client.tsx";
import { saveCatalogPublishLimitAction } from "./actions.ts";

/**
 * Katalog yayın kotası (karar 0231, `catalog.write`). Sunucu bileşeni: her mağaza satırında
 * küçük bir form ve sunucu eylemi; istemci betiği yok.
 */
export const dynamic = "force-dynamic";

const SOURCE_TEXT: Record<string, string> = {
  admin: "yönetim ayarı",
  cli: "komut satırı",
  default: "varsayılan",
};

export default async function CatalogPublishPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; hata?: string }>;
}) {
  const { actor } = await requireCapability("catalog.write");
  const params = await searchParams;
  const rows = await getCatalogPublishSettingsForAdmin(getDatabase(), actor);

  return (
    <div className={styles.page}>
      <PageHeader
        title="Katalog yayını"
        description="Gece katalog işi, hazır bekleyen ürünlerden her koşuda en fazla buradaki kota kadarını aramaya açar. Değişiklik bir sonraki koşuda geçerli olur; çalışan koşuyu etkilemez."
      />

      {params.ok ? <Notice tone="success">Kota kaydedildi.</Notice> : null}
      {params.hata ? <Notice tone="error">{params.hata}</Notice> : null}

      <Notice tone="info">
        Kota {formatCount(CATALOG_PUBLISH_LIMIT_MIN)} ile {formatCount(CATALOG_PUBLISH_LIMIT_MAX)}{" "}
        arasında olabilir. Yayın, koşunun süre bütçesi dolunca ya da veritabanı yükü yükselince
        kotaya ulaşmadan da durur; kalan ürünler sonraki koşuda yayınlanır. 1.000.000 ürün yaklaşık
        25 dakika sürer.
      </Notice>

      <Panel id="kotalar" title="Mağaza kotaları" flush>
        {rows.length === 0 ? (
          <p className={styles.muted}>Katalog aktarımı yapılan mağaza yok.</p>
        ) : (
          <TableScroll>
            <table className={styles.table}>
              <caption className={styles.srOnly}>Mağaza kotaları</caption>
              <thead>
                <tr>
                  <th scope="col">Mağaza</th>
                  <th scope="col" className="num">
                    Kota
                  </th>
                  <th scope="col">Son koşu</th>
                  <th scope="col" className="num">
                    Son koşuda yayınlanan
                  </th>
                  <th scope="col">Değiştir</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.merchantId}>
                    <td>
                      {row.merchantName}
                      <div className={styles.meta}>{row.merchantSlug}</div>
                    </td>
                    <td className="num">
                      {row.publishLimit === null ? (
                        <span className={styles.muted}>ayar yok (komut satırı)</span>
                      ) : (
                        formatCount(row.publishLimit)
                      )}
                      <div className={styles.meta}>{formatDateOrDash(row.updatedAt)}</div>
                    </td>
                    <td>
                      {row.lastRunStatus ? <StatusText status={row.lastRunStatus} /> : "—"}
                      <div className={styles.meta}>
                        {formatDateOrDash(row.lastRunAt)}
                        {row.lastRunLimit !== null
                          ? ` · kota ${formatCount(row.lastRunLimit)} (${SOURCE_TEXT[row.lastRunLimitSource ?? ""] ?? row.lastRunLimitSource ?? "?"})`
                          : null}
                      </div>
                    </td>
                    <td className="num">
                      {row.lastRunPublished === null ? "—" : formatCount(row.lastRunPublished)}
                    </td>
                    <td>
                      <form action={saveCatalogPublishLimitAction}>
                        <input type="hidden" name="merchantId" value={row.merchantId} />
                        <input
                          type="number"
                          name="publishLimit"
                          aria-label={`${row.merchantName} yayın kotası`}
                          min={CATALOG_PUBLISH_LIMIT_MIN}
                          max={CATALOG_PUBLISH_LIMIT_MAX}
                          step={1000}
                          required
                          defaultValue={row.publishLimit ?? undefined}
                        />{" "}
                        <button type="submit">Kaydet</button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        )}
      </Panel>
    </div>
  );
}
