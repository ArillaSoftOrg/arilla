"use client";

import { useSyncExternalStore } from "react";
import { MOBILE_QUERY } from "./chat-mobile.ts";

function subscribe(onChange: () => void): () => void {
  const media = window.matchMedia(MOBILE_QUERY);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

/** `null`: sunucu ve hidrasyon (genişlik bilinmiyor; CSS karar verir). */
export function useIsMobile(): boolean | null {
  return useSyncExternalStore<boolean | null>(
    subscribe,
    () => window.matchMedia(MOBILE_QUERY).matches,
    () => null,
  );
}
