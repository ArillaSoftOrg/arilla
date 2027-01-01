import { getSavedPriceChanges, listSavedItems } from "@arilla/core";
import { getDatabase } from "@arilla/db";
import { EmptyState, HeartIcon } from "@arilla/ui";
import type { Metadata } from "next";
import { Suspense } from "react";
import { SavedSkeleton } from "../account-skeletons.tsx";
import { requireProductUser } from "../lib/dal.ts";
import styles from "./page.module.css";
import { SAVED_COPY } from "./saved-copy.ts";
import { SavedItemsListClient } from "./saved-items-list-client.tsx";

export const metadata: Metadata = {
  title: "Kaydettiklerim",
  robots: { index: false, follow: false },
};

/**
 * docs/pages.md: "Üçü de aynı kalıp: başlık, liste, boş durum." Public site
 * kabugunun icinde (layout.tsx); `<main>` ve yatay kenar boslugu kabuktan.
 */
export default async function KaydettiklerimPage() {
  const user = await requireProductUser();
  return (
    <Suspense fallback={<SavedSkeleton />}>
      <SavedContent userId={user.id} />
    </Suspense>
  );
}

async function SavedContent({ userId }: { userId: number }) {
  const db = getDatabase();
  // Karar 0159: kayit anindan beri fiyat degisimi; kullanicinin kayitlari icin tek toplu okuma.
  const [saved, priceChanges] = await Promise.all([
    listSavedItems(db, userId),
    getSavedPriceChanges(db, userId),
  ]);
  const items = saved.map((item) => ({
    ...item,
    priceChange: priceChanges.get(item.productId),
  }));

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        {/* Yumuşak tire yalnız sözcük satıra sığmazsa görünür (büyük yazı, dar ekran). */}
        <h1 className={styles.title}>{SAVED_COPY.title.replace("tikle", "\u00adtikle")}</h1>
        {items.length > 0 ? <p className={styles.count}>{SAVED_COPY.count(items.length)}</p> : null}
      </header>
      {items.length === 0 ? (
        <EmptyState
          icon={<HeartIcon size={20} />}
          headingLevel={2}
          title={SAVED_COPY.emptyTitle}
          description={SAVED_COPY.emptyDescription}
          action={
            <a href="/kesfet" className={styles.emptyAction}>
              {SAVED_COPY.emptyAction}
            </a>
          }
        />
      ) : (
        <SavedItemsListClient items={items} />
      )}
    </div>
  );
}
