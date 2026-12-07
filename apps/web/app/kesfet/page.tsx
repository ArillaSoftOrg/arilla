import {
  getDiscoverySlots,
  getHomepageProducts,
  getPersonalizedDiscovery,
  todaySlotDate,
} from "@arilla/core";
import { getDatabase } from "@arilla/db";
import type { Metadata } from "next";
import { toDiscoveryItems } from "../discovery-adapter.ts";
import { HOME_COPY } from "../home-copy.ts";
import { requireProductAccess } from "../lib/dal.ts";
import { SITE_BRAND } from "../site-config.ts";
import { KesfetView } from "./kesfet-view.tsx";

export const metadata: Metadata = {
  title: `Keşfet – ${SITE_BRAND}`,
  description: HOME_COPY.kesfetDescription,
  alternates: { canonical: "/kesfet" },
};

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
  const [items, personalRows] = await Promise.all([
    getDiscoverySlots(db, day),
    // Yalnizca girisli kullanicinin kendi rizali etkinliginden; sinyal yoksa bos.
    user ? getPersonalizedDiscovery(db, user.id, day, 12) : Promise.resolve([]),
  ]);

  const curated = toDiscoveryItems(items.filter((item) => item.source === "curated"));
  const organic = toDiscoveryItems(items.filter((item) => item.source === "organic"));
  // Soguk baslangic: gunluk slot yoksa kategorilere dagitilmis katalog vitrini.
  const fallback =
    curated.length === 0 && organic.length === 0
      ? toDiscoveryItems(await getHomepageProducts(db, day, 20))
      : [];
  return (
    <KesfetView
      personal={toDiscoveryItems(personalRows)}
      curated={curated.length > 0 ? curated : fallback}
      organic={organic}
    />
  );
}
