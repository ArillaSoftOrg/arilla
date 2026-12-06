import { getDiscoverySlots, getHomepageProducts, todaySlotDate } from "@arilla/core";
import { getDatabase } from "@arilla/db";
import type { toDiscoveryItems } from "./discovery-adapter.ts";

/**
 * Keşif satırları (ana sayfa `#kesfet` ve `/kesfet` ortak): gerçek `discovery_slot`;
 * görselli kayıt yoksa gerçek katalogdan günlük, deterministik vitrin
 * (`getHomepageProducts`, istek yolunda yazma yok). Hata: boş liste.
 */
export async function loadDiscoveryItems(): Promise<Parameters<typeof toDiscoveryItems>[0]> {
  try {
    const db = getDatabase();
    const day = todaySlotDate();
    const slots = await getDiscoverySlots(db, day);
    return slots.some((item) => item.primaryImageUrl !== null)
      ? slots
      : await getHomepageProducts(db, day);
  } catch (error) {
    // Yalnızca hata sınıfı/kodu - sorgu ayrıntısı veya bağlantı bilgisi loga düşmez
    // (CLAUDE.md: hata kayıtlarında kişisel veri yok).
    const code =
      error instanceof Error
        ? `${error.name}${"code" in error ? `:${String(error.code)}` : ""}`
        : "unknown";
    console.warn(
      `[kesif] discovery_slot sorgusu basarisiz, bos liste ile devam ediliyor (${code})`,
    );
    return [];
  }
}
