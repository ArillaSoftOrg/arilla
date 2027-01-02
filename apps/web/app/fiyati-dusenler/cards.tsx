import type { PriceDropItem } from "@arilla/core";
import { PriceDropCard } from "@arilla/ui";
import { SaveHeart } from "../favorites/saved-products.tsx";
import { PRICE_DROP_COPY } from "./copy.ts";

export function DropCard({
  item,
  aliexpressVariants,
}: {
  item: PriceDropItem;
  aliexpressVariants: boolean;
}) {
  return (
    <PriceDropCard
      href={`/urun/${item.slug}${item.method === "market" ? "#fiyat-gecmisi" : ""}`}
      title={item.title}
      brand={item.brandName}
      store={item.merchantName}
      imageUrl={item.imageUrl}
      currency={item.currency}
      currentPrice={item.currentPrice}
      referencePrice={item.referencePrice}
      savings={item.savings}
      dropPercent={item.dropPercent}
      spark={item.spark}
      approxTry={item.approxTry}
      note={
        item.method === "market"
          ? PRICE_DROP_COPY.marketNote(item.verifiedAt)
          : item.method === "previous"
            ? PRICE_DROP_COPY.previousNote
            : undefined
      }
      savingsLabel={PRICE_DROP_COPY.savings}
      aliexpressVariants={aliexpressVariants}
      action={<SaveHeart productId={item.productId} title={item.title} />}
    />
  );
}
