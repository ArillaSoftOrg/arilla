import type { PriceDropItem } from "@arilla/core";
import { PriceDropCard } from "@arilla/ui";
import { PRICE_DROP_COPY } from "./copy.ts";

export function DropCard({
  item,
  position,
  total,
  aliexpressVariants,
}: {
  item: PriceDropItem;
  position: number;
  total: number;
  aliexpressVariants: boolean;
}) {
  return (
    <PriceDropCard
      href={`/urun/${item.slug}`}
      title={item.title}
      meta={[item.brandName, item.merchantName].filter(Boolean).join(" · ")}
      imageUrl={item.imageUrl}
      currency={item.currency}
      currentPrice={item.currentPrice}
      referencePrice={item.referencePrice}
      savings={item.savings}
      dropPercent={item.dropPercent}
      spark={item.spark}
      approxTry={item.approxTry}
      position={position}
      total={total}
      note={item.method === "previous" ? PRICE_DROP_COPY.previousNote : undefined}
      savingsLabel={PRICE_DROP_COPY.savings}
      aliexpressVariants={aliexpressVariants}
    />
  );
}
