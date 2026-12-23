"use client";

import { createContext, type ReactNode, useContext } from "react";
import styles from "./sohbet.module.css";

/**
 * Soru paneli, bekleyen mesajın hemen altında (satır içi) çizilir. Panel durumu `ChatInteractive`te
 * yaşar (seçimler, gönderim hatasında korunur); sunucuda çizilen geçmiş yalnız yerini işaretler.
 * Mobilde panel mesaj kutusunun üstündeki dock'tur (karar 0300): burada `node` boştur.
 */
interface QuestionSlotValue {
  /** Sorunun ait olduğu asistan mesajının sırası. */
  seq: number;
  node: ReactNode;
}

const QuestionSlotContext = createContext<QuestionSlotValue | null>(null);

export function QuestionSlotProvider({
  value,
  children,
}: {
  value: QuestionSlotValue;
  children: ReactNode;
}) {
  return <QuestionSlotContext.Provider value={value}>{children}</QuestionSlotContext.Provider>;
}

/** Bekleyen sorunun yeri: yalnız sorunun ait olduğu mesajda ve panel varken çizilir (tek kopya). */
export function ChatInlineQuestion({ seq }: { seq: number }) {
  const slot = useContext(QuestionSlotContext);
  if (!slot || slot.seq !== seq || !slot.node) return null;
  return <div className={styles.questionSlot}>{slot.node}</div>;
}
