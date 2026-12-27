"use client";

import { createContext, type ReactNode, useContext, useMemo } from "react";
import { RevealTurn } from "./chat-markdown.tsx";
import { isRevealTurn, revealTurnKey } from "./chat-reveal.ts";
import styles from "./sohbet.module.css";

/**
 * Canlı yanıt işareti: bu tarayıcı oturumunda az önce gönderilen turun yanıtının sırası. Yalnız o
 * mesaj hafif giriş geçişiyle görünür; geçmiş sohbet, yenileme ve sekme değişimi animasyonsuzdur.
 * Gerçek model akışı DEĞİLDİR: yalnız gerçekten gelen bölümlerin sunumudur (hazır içerik bekletilmez).
 */
const LiveContext = createContext<{ seq: number | null; conversationId: string }>({
  seq: null,
  conversationId: "",
});

export function LiveProvider({
  seq,
  conversationId,
  children,
}: {
  seq: number | null;
  conversationId: string;
  children: ReactNode;
}) {
  const value = useMemo(() => ({ seq, conversationId }), [seq, conversationId]);
  return <LiveContext.Provider value={value}>{children}</LiveContext.Provider>;
}

/** Asistan mesajının gövdesi; canlıysa `data-live` ile CSS geçişi açılır. */
export function ChatAssistantBody({ seq, children }: { seq: number; children: ReactNode }) {
  const context = useContext(LiveContext);
  const live = context.seq === seq;
  // Metnin okuma hızı geçiş işaretinden uzun yaşar: etkileşim ya da süre onu yarıda kesmez.
  const turn = revealTurnKey(context.conversationId, seq);
  return (
    <div className={styles.assistantBody} {...(live ? { "data-live": "" } : {})}>
      <RevealTurn turn={isRevealTurn(turn) ? turn : null}>{children}</RevealTurn>
    </div>
  );
}
