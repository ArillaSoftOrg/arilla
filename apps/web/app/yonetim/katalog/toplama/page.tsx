import { requireCapability } from "../../../lib/dal.ts";
import { CollectionHub, type CollectionHubParams } from "./collection-hub.tsx";
import { COLLECTION_PAGE_PATH } from "./document-load.ts";

/**
 * Katalog toplama: tek toplama merkezi (karar 0230; 0117 Hepsiburada, 0118 Trendyol). Toplama
 * yöneticinin KENDİ tarayıcısında çalışır; kullanıcılar kaynağa istek göndermez, arama hazır
 * PostgreSQL kataloğundan yanıtlanır. Kota sunucuda zorunludur.
 */
export const dynamic = "force-dynamic";

export default async function CatalogCollectionPage({
  searchParams,
}: {
  searchParams: Promise<CollectionHubParams>;
}) {
  // Yetki, bileşen çizilmeden ÖNCE sayfada denetlenir (bileşen ayrıca yeniden denetler).
  await requireCapability("catalog.write");
  return (
    <CollectionHub
      page={COLLECTION_PAGE_PATH}
      initialSource="hepsiburada"
      params={await searchParams}
    />
  );
}
