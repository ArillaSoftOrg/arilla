"use client";

import { createContext, type ReactNode, useContext, useLayoutEffect, useRef } from "react";
import { watchEntrances } from "./chat-entrance.ts";
import { RevealTurn } from "./chat-markdown.tsx";
import { isRevealTurn, revealTurnKey } from "./chat-reveal.ts";
import styles from "./sohbet.module.css";

/**
 * Canlı yanıt: bu tarayıcı oturumunda gönderilen turlar `chat-reveal`de işaretlidir; yalnız onların
 * metni ve bileşenleri geçişle görünür. Geçmiş sohbet, yenileme ve sekme değişimi animasyonsuzdur.
 * Gerçek model akışı DEĞİLDİR: yalnız gerçekten gelen bölümlerin sunumudur (hazır içerik bekletilmez).
 */
const ConversationContext = createContext("");

export function LiveProvider({
  conversationId,
  children,
}: {
  conversationId: string;
  children: ReactNode;
}) {
  return (
    <ConversationContext.Provider value={conversationId}>{children}</ConversationContext.Provider>
  );
}

/** Asistan mesajının gövdesi. */
export function ChatAssistantBody({ seq, children }: { seq: number; children: ReactNode }) {
  const key = revealTurnKey(useContext(ConversationContext), seq);
  const turn = isRevealTurn(key) ? key : null;
  const body = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!turn || !body.current) return;
    return watchEntrances(body.current, turn);
  }, [turn]);
  return (
    <div ref={body} className={styles.assistantBody}>
      <RevealTurn turn={turn}>{children}</RevealTurn>
    </div>
  );
}
