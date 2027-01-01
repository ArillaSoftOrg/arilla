"use client";

import { useEffect } from "react";
import { trackEvent } from "./lib/track-event.ts";

const MARK = "mcSearchMeasured";

/**
 * `search`: yapay zekâsız sonuç sayfasında sorgu başına bir kez. Filtre ve sıralama sorguyu
 * değiştirmez; yenileme ve geri tuşu için işaret geçmiş kaydında durur. Metin ölçüme gitmez.
 */
export function SearchSignal({ query }: { query: string }) {
  useEffect(() => {
    const state = (window.history.state ?? {}) as Record<string, unknown>;
    if (state[MARK] === query) return;
    window.history.replaceState({ ...state, [MARK]: query }, "");
    trackEvent("search", {});
  }, [query]);
  return null;
}
