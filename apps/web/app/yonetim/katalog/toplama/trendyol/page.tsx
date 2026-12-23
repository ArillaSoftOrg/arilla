import { isSourceFlagEnabled } from "@arilla/core";
import { notFound } from "next/navigation";
import { requireCapability } from "../../../../lib/dal.ts";
import { CollectionHub, type CollectionHubParams } from "../collection-hub.tsx";
import { COLLECTION_TRENDYOL_PATH } from "../document-load.ts";

/**
 * Tek toplama merkezinin Trendyol sekmesiyle açılan yolu (karar 0230). Trendyol eklentisinin
 * (0.3.x) aktarım betiği yalnız bu yola eşleştiği için ayrı yol korunur; içerik kök yolla aynıdır.
 * `TRENDYOL_COLLECTION_ENABLED` kapalıyken yol yoktur (0118).
 */
export const dynamic = "force-dynamic";

export default async function TrendyolCollectionPage({
  searchParams,
}: {
  searchParams: Promise<CollectionHubParams>;
}) {
  // Yetki bayraktan ÖNCE denetlenir (yönetim alanının varlığı sezdirilmez).
  await requireCapability("catalog.write");
  if (!isSourceFlagEnabled("trendyol")) notFound();
  return (
    <CollectionHub
      page={COLLECTION_TRENDYOL_PATH}
      initialSource="trendyol"
      params={await searchParams}
    />
  );
}
