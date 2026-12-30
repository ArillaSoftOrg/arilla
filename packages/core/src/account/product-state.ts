/**
 * Ürün sayfasındaki "Kaydet" ve alarm düğmelerinin sunucudaki gerçek durumu (karar 0366).
 * Yalnız oturumdaki kullanıcının satırları okunur; tetiklenmiş (pasif) alarm "kurulu" sayılmaz.
 */
import { alert, type Database, savedItem } from "@arilla/db";
import { and, desc, eq } from "drizzle-orm";

export interface ProductUserState {
  saved: boolean;
  /** Aktif fiyat alarmının hedefi (kuruş); yoksa null. */
  priceDropTargetKurus: number | null;
  restockAlert: boolean;
  /** Aktif beden/boyut alarmlarının `size_norm` değerleri. */
  sizeAlerts: string[];
}

export async function getProductUserState(
  db: Database,
  input: { userId: number; productId: number },
): Promise<ProductUserState> {
  const [saved, alerts] = await Promise.all([
    db
      .select({ id: savedItem.id })
      .from(savedItem)
      .where(and(eq(savedItem.userId, input.userId), eq(savedItem.productId, input.productId)))
      .limit(1),
    db
      .select({ kind: alert.kind, targetPrice: alert.targetPrice, sizeNorm: alert.sizeNorm })
      .from(alert)
      .where(
        and(
          eq(alert.userId, input.userId),
          eq(alert.productId, input.productId),
          eq(alert.isActive, true),
        ),
      )
      .orderBy(desc(alert.createdAt), desc(alert.id)),
  ]);
  return {
    saved: saved.length > 0,
    priceDropTargetKurus: alerts.find((row) => row.kind === "price_drop")?.targetPrice ?? null,
    restockAlert: alerts.some((row) => row.kind === "restock"),
    sizeAlerts: alerts.flatMap((row) =>
      row.kind === "size_restock" && row.sizeNorm ? [row.sizeNorm] : [],
    ),
  };
}
