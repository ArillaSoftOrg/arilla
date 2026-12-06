import { getDiscoverySlots, todaySlotDate } from "@arilla/core";
import { getDatabase } from "@arilla/db";
import type { Metadata } from "next";
import { toDiscoveryItems } from "../discovery-adapter.ts";
import { loadDiscoveryItems } from "../discovery-load.ts";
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
 * geçer. Demo düşüşü YOK. Günün seçimi (`discovery_slot`) görselli kayıt içermiyorsa
 * ana sayfayla aynı gerçek katalog vitrini (`loadDiscoveryItems`) nötr "Keşfet"
 * başlığıyla gösterilir; "Bugün öne çıkanlar" ya da "Kullanıcıların bulduğu"
 * olarak etiketlenmez (kural 11).
 */
export default async function KesfetPage() {
  await requireProductAccess();
  const db = getDatabase();
  const items = await getDiscoverySlots(db, todaySlotDate());
  const hasSlotImages = items.some((item) => item.primaryImageUrl !== null);
  const showcase = hasSlotImages ? [] : toDiscoveryItems(await loadDiscoveryItems());

  const curated = toDiscoveryItems(items.filter((item) => item.source === "curated"));
  const organic = toDiscoveryItems(items.filter((item) => item.source === "organic"));
  return <KesfetView curated={curated} organic={organic} showcase={showcase} />;
}
