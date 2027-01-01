"use client";

import { useEffect } from "react";
import { takeChatStart } from "./lib/chat-start-flag.ts";
import { trackEvent } from "./lib/track-event.ts";

/** `ai_chat_start`: sohbet sunucuda oluştuktan sonra, açılan sayfada bir kez. */
export function ChatStartSignal() {
  useEffect(() => {
    // Bir tık sonra: tam sayfa yüklemesinde yönlendirici henüz `history`yi sarmamıştır ve
    // silinen işareti adrese geri yazar (yenileme ikinci kez saydırır).
    const timer = window.setTimeout(() => {
      const start = takeChatStart(window.location.href);
      if (!start) return;
      // `null` durum: Next yönlendiricisi yeni adresi benimser.
      window.history.replaceState(null, "", start.cleaned);
      if (start.kind) trackEvent("ai_chat_start", { interaction_type: start.kind });
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);
  return null;
}
