import {
  USER_LIST_ANALYTICS,
  USER_LIST_PROVIDERS,
  USER_LIST_ROLES,
  type UserListPage,
} from "@arilla/core";
import Link from "next/link";
import type { ReactNode } from "react";
import styles from "../admin.module.css";
import { Pager, Panel, Stat, StatStrip, StatusBadge } from "../admin-ui.tsx";
import {
  formatCount,
  formatCounterSince,
  formatDateOrDash,
  formatDateTime,
  hrefWith,
  listAnalyticsLabel,
  roleLabel,
  signupProviderLabel,
} from "../format.ts";
import { TableScroll } from "../table-scroll-client.tsx";

const BASE = "/yonetim/kullanicilar";

/**
 * Adres satırı parametreleri Türkçe; değerler İngilizce enum. Core her
 * değeri allowlist ile yeniden doğrular, burada yalnızca eşlenir.
 */
export const LIST_QUERY_KEYS = {
  sort: "sirala",
  cursor: "imlec",
  provider: "yontem",
  role: "rol",
  analytics: "analitik",
  createdFrom: "kayit_bas",
  createdTo: "kayit_bit",
  lastActiveFrom: "aktif_bas",
  lastActiveTo: "aktif_bit",
} as const;

export type ListSearchParams = Partial<
  Record<(typeof LIST_QUERY_KEYS)[keyof typeof LIST_QUERY_KEYS], string | string[]>
>;

/** Tek değer; dizi gelirse (aynı anahtar iki kez) yok sayılır. */
export function single(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function shortId(publicId: string): string {
  return publicId.slice(0, 8);
}

const WEEK_MS = 7 * 86_400_000;

/** Yalnız ekrandaki sayfanın satırlarından: ek sorgu yok, toplam değildir. */
function pageStats(rows: UserListPage["rows"]) {
  const since = Date.now() - WEEK_MS;
  const count = (test: (row: UserListPage["rows"][number]) => boolean) => rows.filter(test).length;
  return [
    ["Sayfadaki hesap", rows.length],
    ["Sayfada, 7 günde kaydolan", count((row) => row.createdAt.getTime() >= since)],
    ["Sayfada, 7 günde aktif", count((row) => (row.lastActiveAt?.getTime() ?? 0) >= since)],
    [
      "Sayfada yönetici ve moderatör",
      count((row) => row.role === "admin" || row.role === "moderator"),
    ],
    ["Sayfada analitik rızalı", count((row) => row.analyticsConsent === "accepted")],
  ] as const;
}

export function UserListSection({ page, search }: { page: UserListPage; search?: ReactNode }) {
  const { filters, sort } = page;
  // İmleç dışındaki durum: filtre ve sıralama sayfalar arasında korunur.
  const state: Record<string, string | undefined> = {
    [LIST_QUERY_KEYS.sort]: sort === "created" ? undefined : sort,
    [LIST_QUERY_KEYS.provider]: filters.provider,
    [LIST_QUERY_KEYS.role]: filters.role,
    [LIST_QUERY_KEYS.analytics]: filters.analytics,
    [LIST_QUERY_KEYS.createdFrom]: filters.createdFrom,
    [LIST_QUERY_KEYS.createdTo]: filters.createdTo,
    [LIST_QUERY_KEYS.lastActiveFrom]: filters.lastActiveFrom,
    [LIST_QUERY_KEYS.lastActiveTo]: filters.lastActiveTo,
  };
  const pageHref = (cursor: string | null) =>
    cursor ? hrefWith(BASE, { ...state, [LIST_QUERY_KEYS.cursor]: cursor }) : null;
  const hasFilters = Object.values(state).some(Boolean);

  return (
    <>
      <p className={styles.meta}>
        Aşağıdaki sayılar yalnız bu sayfada listelenen hesaplardan hesaplanır; genel kullanıcı
        istatistiği değildir.
      </p>
      <StatStrip label="Bu sayfadaki hesaplar" cards>
        {pageStats(page.rows).map(([label, value]) => (
          <Stat key={label} label={label} value={formatCount(value)} />
        ))}
      </StatStrip>

      <div className={styles.filterCard}>
        {search}
        <form
          action={BASE}
          method="get"
          className={`${styles.filters} ${styles.filterGrid}`}
          aria-label="Listeyi filtrele"
        >
          <label className={styles.filterField}>
            <span className={styles.filterLabel}>Sıralama</span>
            <select name={LIST_QUERY_KEYS.sort} defaultValue={sort}>
              <option value="created">Kayıt tarihi</option>
              <option value="last_active">Son aktif</option>
            </select>
          </label>
          <label className={styles.filterField}>
            <span className={styles.filterLabel}>Kayıt yöntemi</span>
            <select name={LIST_QUERY_KEYS.provider} defaultValue={filters.provider ?? ""}>
              <option value="">Tümü</option>
              {USER_LIST_PROVIDERS.map((value) => (
                <option key={value} value={value}>
                  {signupProviderLabel(value)}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.filterField}>
            <span className={styles.filterLabel}>Rol</span>
            <select name={LIST_QUERY_KEYS.role} defaultValue={filters.role ?? ""}>
              <option value="">Tümü</option>
              {USER_LIST_ROLES.map((value) => (
                <option key={value} value={value}>
                  {roleLabel(value)}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.filterField}>
            <span className={styles.filterLabel}>Analitik rızası</span>
            <select name={LIST_QUERY_KEYS.analytics} defaultValue={filters.analytics ?? ""}>
              <option value="">Tümü</option>
              {USER_LIST_ANALYTICS.map((value) => (
                <option key={value} value={value}>
                  {listAnalyticsLabel(value)}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.filterField}>
            <span className={styles.filterLabel}>Kayıt (başlangıç)</span>
            <input
              type="date"
              name={LIST_QUERY_KEYS.createdFrom}
              defaultValue={filters.createdFrom}
            />
          </label>
          <label className={styles.filterField}>
            <span className={styles.filterLabel}>Kayıt (bitiş)</span>
            <input type="date" name={LIST_QUERY_KEYS.createdTo} defaultValue={filters.createdTo} />
          </label>
          <label className={styles.filterField}>
            <span className={styles.filterLabel}>Son aktif (başlangıç)</span>
            <input
              type="date"
              name={LIST_QUERY_KEYS.lastActiveFrom}
              defaultValue={filters.lastActiveFrom}
            />
          </label>
          <label className={styles.filterField}>
            <span className={styles.filterLabel}>Son aktif (bitiş)</span>
            <input
              type="date"
              name={LIST_QUERY_KEYS.lastActiveTo}
              defaultValue={filters.lastActiveTo}
            />
          </label>
          <div className={styles.filterActions}>
            <button type="submit">Filtrele</button>
            {hasFilters ? <Link href={BASE}>Temizle</Link> : null}
          </div>
        </form>
      </div>
      {sort === "last_active" ? (
        <p className={styles.meta}>
          Son aktif sıralamasında yalnızca aktifliği kaydedilmiş hesaplar görünür.
        </p>
      ) : null}

      <Panel
        id="liste"
        title="Kullanıcı listesi"
        description="Sayfa başına 50 hesap; toplam sayı gösterilmez. Liste görüntüleme denetim kaydına yazılır (yalnızca kullanılan filtrelerin adları)."
        flush={page.rows.length > 0}
      >
        {page.rows.length === 0 ? (
          <p className={styles.muted}>Bu filtreye uyan hesap yok.</p>
        ) : (
          <TableScroll>
            <table className={`${styles.table} ${styles.tableStack} ${styles.compactStack}`}>
              <caption className={styles.srOnly}>Kullanıcı listesi</caption>
              <thead>
                <tr>
                  <th scope="col">Hesap</th>
                  <th scope="col">Kayıt yöntemi</th>
                  <th scope="col">Rol</th>
                  <th scope="col">Kayıt</th>
                  <th scope="col">Son aktif</th>
                  <th scope="col">Giriş sayısı</th>
                  <th scope="col">Analitik rızası</th>
                </tr>
              </thead>
              <tbody>
                {page.rows.map((row) => (
                  <tr key={row.publicId}>
                    <td data-label="Hesap">
                      <Link href={`${BASE}/${row.publicId}`} className={styles.mono}>
                        {shortId(row.publicId)}
                      </Link>
                      <div className={styles.meta}>{row.emailMasked ?? "E-posta yok"}</div>
                    </td>
                    <td data-label="Kayıt yöntemi">{signupProviderLabel(row.signupProvider)}</td>
                    <td data-label="Rol">
                      {row.role === "user" ? (
                        roleLabel(row.role)
                      ) : (
                        <StatusBadge tone={row.role === "admin" ? "warning" : "neutral"}>
                          {roleLabel(row.role)}
                        </StatusBadge>
                      )}
                    </td>
                    <td data-label="Kayıt" className={styles.nowrap}>
                      {formatDateTime(row.createdAt)}
                    </td>
                    <td data-label="Son aktif">
                      <span className={styles.nowrap}>
                        {row.lastActiveAt ? formatDateTime(row.lastActiveAt) : "Bilinmiyor"}
                      </span>
                      {row.lastSignInAt ? (
                        <div className={`${styles.meta} ${styles.nowrap}`}>
                          Son giriş {formatDateOrDash(row.lastSignInAt)}
                          {row.lastSignInDerived ? (
                            <span className={styles.tag}>türetilmiş</span>
                          ) : null}
                        </div>
                      ) : null}
                    </td>
                    <td data-label="Giriş sayısı">
                      {formatCounterSince(row.signInCount, row.serviceCountersSince)}
                    </td>
                    <td data-label="Analitik rızası">
                      {row.analyticsConsent === "accepted" ? (
                        <StatusBadge tone="success">
                          {listAnalyticsLabel(row.analyticsConsent)}
                        </StatusBadge>
                      ) : (
                        <span className={styles.muted}>
                          {listAnalyticsLabel(row.analyticsConsent)}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        )}
      </Panel>
      <Pager
        first={page.prevCursor ? hrefWith(BASE, state) : null}
        prev={pageHref(page.prevCursor)}
        next={pageHref(page.nextCursor)}
      />
    </>
  );
}
