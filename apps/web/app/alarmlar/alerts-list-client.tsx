"use client";

import { Badge, Button, formatTRY, ProductCard } from "@arilla/ui";
import { useRouter } from "next/navigation";
import { useState } from "react";
import grid from "../kaydettiklerim/page.module.css";
import { deleteAlertAction } from "./actions.ts";
import styles from "./alerts.module.css";

export interface AlertsListClientItem {
  alertId: number;
  slug: string;
  title: string;
  primaryImageUrl: string | null;
  /** Urunun guncel en dusuk fiyati (kurus); yoksa "—". */
  minPrice: number | null;
  kind: "price_drop" | "any_drop" | "restock" | "size_restock";
  targetPrice: number | null;
  sizeNorm: string | null;
  isActive: boolean;
}

const KIND_LABEL: Record<AlertsListClientItem["kind"], string> = {
  price_drop: "Fiyat",
  any_drop: "Fiyat",
  restock: "Stok",
  size_restock: "Beden",
};

function detailText(item: AlertsListClientItem): string | null {
  if (item.kind === "price_drop" && item.targetPrice !== null) {
    return `${formatTRY(item.targetPrice)} altına düşünce`;
  }
  if (item.kind === "size_restock" && item.sizeNorm) {
    return `${item.sizeNorm} bedeni gelince`;
  }
  return null;
}

export function AlertsListClient({ items }: { items: AlertsListClientItem[] }) {
  const router = useRouter();
  const [pendingId, setPendingId] = useState<number | null>(null);

  async function handleDelete(alertId: number) {
    setPendingId(alertId);
    try {
      await deleteAlertAction(alertId);
      router.refresh();
    } finally {
      setPendingId(null);
    }
  }

  return (
    // biome-ignore lint/a11y/noRedundantRoles: `list-style: none` Safari/VoiceOver'da liste rolunu dusurur.
    <ul role="list" className={grid.grid}>
      {items.map((item) => {
        const detail = detailText(item);
        return (
          <li key={item.alertId} className={grid.item}>
            <div className={grid.cardSlot}>
              <ProductCard
                quiet
                href={`/urun/${item.slug}`}
                title={item.title}
                imageUrl={item.primaryImageUrl}
                minPrice={item.minPrice}
              />
            </div>
            <div className={styles.meta}>
              <Badge>{KIND_LABEL[item.kind]}</Badge>
              {!item.isActive ? <Badge>Gönderildi</Badge> : null}
              {detail ? <span className={styles.detail}>{detail}</span> : null}
            </div>
            <Button
              type="button"
              variant="secondary"
              className={styles.remove}
              aria-label={`Alarmı kaldır: ${item.title}`}
              disabled={pendingId === item.alertId}
              onClick={() => handleDelete(item.alertId)}
            >
              Kaldır
            </Button>
          </li>
        );
      })}
    </ul>
  );
}
