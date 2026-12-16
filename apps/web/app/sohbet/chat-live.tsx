"use client";

import { createContext, type ReactNode, useContext } from "react";
import styles from "./sohbet.module.css";

/**
 * Canlı yanıt işareti: bu tarayıcı oturumunda az önce gönderilen turun yanıtının sırası. Yalnız o
 * mesaj hafif giriş geçişiyle görünür; geçmiş sohbet, yenileme ve sekme değişimi animasyonsuzdur.
 * Gerçek model akışı DEĞİLDİR: yalnız gerçekten gelen bölümlerin sunumudur (hazır içerik bekletilmez).
 */
const LiveContext = createContext<number | null>(null);

export function LiveProvider({ seq, children }: { seq: number | null; children: ReactNode }) {
  return <LiveContext.Provider value={seq}>{children}</LiveContext.Provider>;
}

/** Asistan mesajının gövdesi; canlıysa `data-live` ile CSS geçişi açılır. */
export function ChatAssistantBody({ seq, children }: { seq: number; children: ReactNode }) {
  const live = useContext(LiveContext) === seq;
  return (
    <div className={styles.assistantBody} {...(live ? { "data-live": "" } : {})}>
      {children}
    </div>
  );
}
