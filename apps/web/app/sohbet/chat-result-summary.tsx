"use client";

import { useEffect, useRef, useState } from "react";
import { CHAT_COPY } from "./chat-copy.ts";

/**
 * "N ürün" (karar 0300): N, ızgarada GERÇEKTEN gösterilen kart sayısıdır (`[data-result-card]`;
 * sonradan eklenen internet kartları dahil, iskelet ve notlar hariç). Izgara henüz yoksa
 * (küçültülmüş eski blok) sunucudaki katalog sayısı kalır.
 */
export function ResultCount({ headingId, initial }: { headingId: string; initial: number }) {
  const [count, setCount] = useState(initial);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    // Satır çizelgenin kendi `section`ı içinde de durabilir: sonuç bloğu aranır.
    const scope = ref.current?.closest("[data-search-mode]");
    if (!scope) return;
    const update = () => {
      const list = scope.querySelector(`ul[aria-labelledby="${headingId}"]`);
      setCount(list ? list.querySelectorAll(":scope > li[data-result-card]").length : initial);
    };
    update();
    const observer = new MutationObserver(update);
    observer.observe(scope, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [headingId, initial]);
  return <span ref={ref}>{CHAT_COPY.summary(count)}</span>;
}
