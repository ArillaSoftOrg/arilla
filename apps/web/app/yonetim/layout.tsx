import { adminHostPolicy, hasCapability, isSourceFlagEnabled, publicSiteHref } from "@arilla/core";
import { SkipLink } from "@arilla/ui";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { requireCapability } from "../lib/dal.ts";
import { SITE_BRAND } from "../site-config.ts";
import styles from "./admin.module.css";
import { AdminActivity } from "./admin-activity-client.tsx";
import { ADMIN_NAV } from "./admin-nav.ts";
import {
  AdminBreadcrumbs,
  AdminMobileNav,
  AdminNavClient,
  AdminSubTabs,
} from "./admin-nav-client.tsx";

export const metadata: Metadata = {
  title: "Yönetim",
  robots: { index: false, follow: false },
};

const ROLE_LABEL: Record<string, string> = {
  moderator: "Moderatör",
  admin: "Yönetici",
};

/**
 * `/yonetim` kabuğu (docs/decisions/0039, 0083). Buradaki `requireCapability`
 * yalnızca kolaylıktır: layout her gezinmede yeniden çalışmaz ve server
 * action'ları korumaz. Her sayfa ve action kendi yeteneğini ayrıca ister.
 *
 * Düzen: ≥ 1024px'te sabit yan menü + üst çubukta konum yolu; daha darda
 * üst çubukta "Menü" düğmesi aynı menüyü çekmecede açar. Menü sunucuda
 * yetkiye göre süzülür; gizlenen bağlantı yetki değildir.
 */
export default async function YonetimLayout({ children }: { children: ReactNode }) {
  const { user } = await requireCapability("admin.access");
  const sections = ADMIN_NAV.map((group) => ({
    label: group.label,
    items: group.items.flatMap((row) => {
      const tabs = row.tabs
        .filter((item) => hasCapability(user.role, item.capability))
        .filter((item) => !item.collectionSource || isSourceFlagEnabled(item.collectionSource))
        .map(({ href, label, description, children }) => ({ href, label, description, children }));
      const first = tabs[0];
      if (!first) return [];
      const description = row.description ?? first.description;
      return [{ href: first.href, label: row.label, description, ownTabs: row.ownTabs, tabs }];
    }),
  })).filter((group) => group.items.length > 0);
  const roleLabel = ROLE_LABEL[user.role] ?? user.role;
  // Ayrı yönetim ana makinesinde (karar 0056) "/" konsola döner; public site mutlak adresle.
  const siteHref = publicSiteHref(adminHostPolicy());

  return (
    <div className={styles.shell}>
      <SkipLink>İçeriğe geç</SkipLink>
      <AdminActivity />
      <aside className={styles.sidebar} aria-label="Yönetim menüsü">
        <div className={styles.brand}>
          <a href="/yonetim" className={styles.brandLink}>
            {/* Marka işareti: uygulama ikonu (karar 0084); ad metinde, ikon dekoratif. */}
            {/* biome-ignore lint/performance/noImgElement: 32px uygulama ikonu (Next metadata rotası, 180px PNG); optimizasyon gerekmez. */}
            <img src="/apple-icon.png" alt="" className={styles.brandMark} width={32} height={32} />
            <span className={styles.brandTitle}>
              {SITE_BRAND}
              <span className={styles.brandSub}>Yönetim konsolu</span>
            </span>
          </a>
          <span className={styles.roleBadge}>{roleLabel}</span>
        </div>
        <div className={styles.sidebarScroll}>
          <AdminNavClient sections={sections} />
        </div>
        <div className={styles.sidebarFooter}>
          <a href={siteHref} className={styles.navLink}>
            Siteye dön
          </a>
        </div>
      </aside>
      <div className={styles.mainColumn}>
        <header className={styles.topbar}>
          <AdminMobileNav
            sections={sections}
            brand={SITE_BRAND}
            roleLabel={roleLabel}
            siteHref={siteHref}
          />
          <AdminBreadcrumbs sections={sections} />
        </header>
        <main id="icerik" className={styles.main} tabIndex={-1}>
          <AdminSubTabs sections={sections} />
          {children}
        </main>
      </div>
    </div>
  );
}
