import { listHistory } from "@arilla/core";
import { getDatabase } from "@arilla/db";
import { EmptyState } from "@arilla/ui";
import type { Metadata } from "next";
import styles from "../account-list-page.module.css";
import { HOME_COPY } from "../home-copy.ts";
import { toRecentProducts } from "../home-recent-products.ts";
import { DiscoverGrid } from "../kesfet/discover-grid.tsx";
import { requireProductUser } from "../lib/dal.ts";
import { recentToDiscoveryItems } from "../recent-discovery-items.ts";
import { ClearHistoryButtonClient } from "./clear-history-button-client.tsx";

export const metadata: Metadata = {
  title: "Geçmişim",
  robots: { index: false, follow: false },
};

/**
 * docs/pages.md: "Üçü de aynı kalıp: başlık, liste, boş durum." Liste
 * yalnızca E3'ten sonra dolmaya başlar - bkz. `packages/core/src/account/
 * history.ts` başlığı (product_view yazımı rıza bekliyor).
 */
export default async function GecmisPage() {
  const user = await requireProductUser();
  const items = await listHistory(getDatabase(), user.id);

  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <h1 id="gecmis-baslik" className={styles.title}>
          Geçmişim
        </h1>
        {items.length > 0 ? <ClearHistoryButtonClient /> : null}
      </div>
      {items.length === 0 ? (
        <EmptyState title="Henüz gezindiğin ürün yok." />
      ) : (
        <DiscoverGrid
          items={recentToDiscoveryItems(toRecentProducts(items), HOME_COPY.recentPriceLabel)}
          labelledBy="gecmis-baslik"
          variant="fluid"
          priorityCount={4}
          trackClicks={false}
        />
      )}
    </div>
  );
}
