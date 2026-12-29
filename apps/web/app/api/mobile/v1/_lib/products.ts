/** Ürün kartı: web'in fiyat/kaynak kuralları (`chatToolProduct`) aynen kullanılır. */
import { displayTitleMap, type ForeignPrice, type MobileProduct } from "@arilla/core";
import { chatToolProduct } from "../../../../sohbet/chat-product-display.ts";

export interface CardInput {
  productId: number;
  slug: string;
  title: string;
  primaryImageUrl: string | null;
  brandName?: string | null;
  minPrice: number | null;
  offerCount?: number;
  priceFromVariants?: boolean;
  foreignPrice?: ForeignPrice;
  merchantName?: string | null;
}

export function mobileProducts(items: readonly CardInput[]): MobileProduct[] {
  const titles = displayTitleMap(items);
  return items.map((item) => {
    const card = chatToolProduct({ ...item, brandName: item.brandName ?? null });
    return {
      productId: card.productId,
      slug: card.slug,
      title: titles.get(item.productId) ?? card.title,
      brand: card.brand,
      imageUrl: card.imageUrl,
      price: card.displayPrice,
      source: card.sourceLabel ?? null,
      meta: card.meta,
    };
  });
}
