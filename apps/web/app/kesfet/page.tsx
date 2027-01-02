import {
  DISCOVERY_RESERVE_LIMIT,
  getDiscoveryReserve,
  getDiscoverySlots,
  getHomepageProducts,
  getPersonalizedDiscovery,
  todaySlotDate,
} from "@arilla/core";
import { getDatabase } from "@arilla/db";
import type { Metadata } from "next";
import { toDiscoveryItems } from "../discovery-adapter.ts";
import { SavedProductsProvider } from "../favorites/saved-products.tsx";
import { HOME_COPY } from "../home-copy.ts";
import { requireProductAccess } from "../lib/dal.ts";
import { SITE_BRAND } from "../site-config.ts";
import { KesfetView } from "./kesfet-view.tsx";

export const metadata: Metadata = {
  title: `Keşfet – ${SITE_BRAND}`,
  description: HOME_COPY.kesfetDescription,
  alternates: { canonical: "/kesfet" },
};

/** Kişisel bölümün görünür ürün sayısı; fazlası gizli yedek olarak gelir (karar 0371). */
const PERSONAL_SHOWN = 12;
/** Soğuk başlangıç vitrininin görünür ürün sayısı. */
const FALLBACK_SHOWN = 20;

/**
 * docs/pages.md "/kesfet": "Bugün öne çıkanlar" (curated) -> "Kullanıcıların
 * bulduğu" (organic, yalnızca kayıt varsa) -> creator koleksiyonları.
 * Creator koleksiyonları bölümü burada yok - F bloğu (MVP-2) henüz
 * başlamadı.
 *
 * Ana sayfanın keşif bölümüyle aynı `DiscoverGrid` + `DiscoverCard` (masonry, karar 0254)
 * (tek kart + tek ızgara); satırlar aynı adaptörden (`toDiscoveryItems`)
 * geçer. Burada demo düşüşü YOK - yalnızca gerçek `discovery_slot`.
 * Seçilmiş içerik "Kullanıcıların bulduğu" altında gösterilmez (kural 11).
 */
export default async function KesfetPage() {
  const user = await requireProductAccess();
  const db = getDatabase();
  const day = todaySlotDate();
  const [items, personalRows, reserve] = await Promise.all([
    getDiscoverySlots(db, day),
    // Yalnizca girisli kullanicinin kendi rizali etkinliginden; sinyal yoksa bos. Fazlasi yedek (karar 0371).
    user
      ? getPersonalizedDiscovery(db, user.id, day, PERSONAL_SHOWN + DISCOVERY_RESERVE_LIMIT)
      : Promise.resolve([]),
    getDiscoveryReserve(db, day),
  ]);

  const curated = toDiscoveryItems(items.filter((item) => item.source === "curated"));
  const organic = toDiscoveryItems(items.filter((item) => item.source === "organic"));
  // Soguk baslangic: gunluk slot yoksa kategorilere dagitilmis katalog vitrini.
  const fallbackRows =
    curated.length === 0 && organic.length === 0
      ? toDiscoveryItems(
          await getHomepageProducts(db, day, FALLBACK_SHOWN + DISCOVERY_RESERVE_LIMIT),
        )
      : [];
  const personalAll = toDiscoveryItems(personalRows);
  const useFallback = fallbackRows.length > 0;
  return (
    <SavedProductsProvider signedIn={Boolean(user)}>
      <KesfetView
        personal={personalAll.slice(0, PERSONAL_SHOWN)}
        personalReserve={personalAll.slice(PERSONAL_SHOWN)}
        curated={curated.length > 0 ? curated : fallbackRows.slice(0, FALLBACK_SHOWN)}
        curatedReserve={
          useFallback ? fallbackRows.slice(FALLBACK_SHOWN) : toDiscoveryItems(reserve.curated)
        }
        organic={organic}
        organicReserve={useFallback ? [] : toDiscoveryItems(reserve.organic)}
      />
    </SavedProductsProvider>
  );
}
