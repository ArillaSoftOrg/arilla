import { listAlerts } from "@arilla/core";
import { getDatabase } from "@arilla/db";
import { EmptyState } from "@arilla/ui";
import type { Metadata } from "next";
import { Suspense } from "react";
import styles from "../account-list-page.module.css";
import { AlertsSkeleton } from "../account-skeletons.tsx";
import { BellIcon } from "../empty-icons.tsx";
import { requireProductUser } from "../lib/dal.ts";
import actions from "../public-actions.module.css";
import { AlertsListClient } from "./alerts-list-client.tsx";

export const metadata: Metadata = {
  title: "Alarmlarım",
  robots: { index: false, follow: false },
};

/** docs/pages.md: "/alarmlar üç alarm türünü tek listede gösterir; tür rozetle ayrılır." */
export default async function AlarmlarPage() {
  const user = await requireProductUser();
  return (
    <Suspense fallback={<AlertsSkeleton />}>
      <AlertsContent userId={user.id} />
    </Suspense>
  );
}

async function AlertsContent({ userId }: { userId: number }) {
  const items = await listAlerts(getDatabase(), userId);

  return (
    <div className={styles.page}>
      <h1 className={styles.title}>Alarmlarım</h1>
      {items.length === 0 ? (
        <EmptyState
          icon={<BellIcon />}
          headingLevel={2}
          title="Alarmın yok."
          description="Bir ürünün fiyatı düşünce ya da bedenin gelince haber verelim."
          action={
            <a href="/kaydettiklerim" className={actions.primary}>
              Kaydettiklerine bak
            </a>
          }
        />
      ) : (
        <AlertsListClient items={items} />
      )}
    </div>
  );
}
