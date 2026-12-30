"use client";

import { createContext, type ReactNode, useContext, useLayoutEffect } from "react";
import { ChatMarkdown, RevealTurn } from "./chat-markdown.tsx";
import { markRevealTurn } from "./chat-reveal.ts";
import styles from "./sohbet.module.css";

/**
 * Karar 0374: canlı turda süren işi söyleyen tek satır. Metin yalnız sunucunun bildirdiği gerçek aşamadır;
 * süreye bağlı geçiş yoktur. Gösterge tek yerde (sohbetin sonunda) çizilir ve sonuç bloğu bağlanınca kalkar.
 */
export function TurnProgressLine({ label }: { label: string }) {
  return (
    <div className={`${styles.row} ${styles.rowAssistant}`}>
      <div className={styles.progressLine} role="status" aria-atomic="true">
        {label}
      </div>
    </div>
  );
}

/**
 * Geçici başlangıç cümlesi: asistan yanıtıyla aynı yazı biçiminde, aynı okuma hızında. Yanıt hazır olunca yazım
 * yarıda olsa bile kaldırılır; sohbet geçmişine girmez.
 */
export function TurnOpening({ turnKey, text }: { turnKey: string; text: string }) {
  markRevealTurn(turnKey);
  return (
    <div className={`${styles.row} ${styles.rowAssistant}`} data-turn-opening="">
      <RevealTurn turn={turnKey}>
        <ChatMarkdown text={text} />
      </RevealTurn>
    </div>
  );
}

export interface LiveTurnValue {
  /** Sonucu beklenen asistan mesajının sırası; `null`: canlı bekleme yok. */
  liveSeq: number | null;
  ready: (assistantSeq: number) => void;
}

export const LiveTurnContext = createContext<LiveTurnValue>({ liveSeq: null, ready: () => {} });

/** Bir asistan mesajının içeriği çizildi (arama bloğunda `Suspense` sınırının İÇİNDE durur). */
export function TurnReady({ seq }: { seq: number }) {
  const { liveSeq, ready } = useContext(LiveTurnContext);
  useLayoutEffect(() => {
    if (liveSeq === seq) ready(seq);
  }, [liveSeq, seq, ready]);
  return null;
}

/** Canlı turun sonuç bekleme bloğu çizilmez: gösterge tektir, giriş metni nihai yanıtla birlikte görünür. */
export function HideWhileLive({ seq, children }: { seq: number; children: ReactNode }) {
  const { liveSeq } = useContext(LiveTurnContext);
  return liveSeq === seq ? null : children;
}
