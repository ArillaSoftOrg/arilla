"use client";

import { Button } from "@arilla/ui";
import { trackEvent } from "../lib/track-event.ts";
import { CHAT_COPY } from "./chat-copy.ts";
import { useChatProductTools } from "./chat-product-context.tsx";
import type { ChatToolProduct } from "./chat-product-model.ts";

/** Sohbet içi karşılaştırmadan mevcut ayrıntılı karşılaştırma panelini (güncel veriler) açar. */
export function ChatCompareOpen({ products }: { products: ChatToolProduct[] }) {
  const tools = useChatProductTools();
  if (!tools) return null;
  return (
    <Button
      variant="secondary"
      onClick={() => {
        trackEvent("compare_products", {
          compared_count: products.length,
          ...(products[0] ? { item_id: String(products[0].productId) } : {}),
        });
        tools.compare(products);
      }}
    >
      {CHAT_COPY.compareOpen}
    </Button>
  );
}
