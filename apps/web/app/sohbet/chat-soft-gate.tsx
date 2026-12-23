"use client";

import { type ReactNode, useEffect, useSyncExternalStore } from "react";
import { addHiddenSoft, hiddenSoftKey, parseHiddenSoft } from "./chat-flow.ts";

function read(conversationId: string): number[] {
  try {
    return parseHiddenSoft(window.sessionStorage.getItem(hiddenSoftKey(conversationId)));
  } catch {
    return [];
  }
}

const subscribe = () => () => {};

/**
 * Soru bekleyen mesajda sonuçlar çizilmez; bu işaret o mesajın sonuçlarının bu oturumda kullanıcıya
 * HİÇ gösterilmediğini kaydeder (yalnız konuşma kimliği ve sıra numarası; metin yok). Akış buna
 * bağlı değildir: depolama yoksa/dolduysa sessizce atlanır.
 */
export function SoftHiddenMark({ conversationId, seq }: { conversationId: string; seq: number }) {
  useEffect(() => {
    try {
      const next = addHiddenSoft(read(conversationId), seq);
      window.sessionStorage.setItem(hiddenSoftKey(conversationId), JSON.stringify(next));
    } catch {
      // Depolama yok: mevcut davranış korunur.
    }
  }, [conversationId, seq]);
  return null;
}

/**
 * Cevaplanmış yumuşak soru mesajının sonuçları: bu oturumda gizlenmişse çizilmez (cevap sırasında
 * hiç görünmemiş sonuçlar sonradan küçültülmüş şerit olarak da çıkmaz). İşaret yoksa (eski kayıtlar,
 * başka tarayıcı) sonuçlar mevcut küçültülmüş haliyle kalır; kayıt gösterilip gösterilmediğini
 * güvenilir biçimde söylemediği için körlemesine gizlenmez.
 */
export function SoftSupersededGate({
  conversationId,
  seq,
  children,
}: {
  conversationId: string;
  seq: number;
  children: ReactNode;
}) {
  const hidden = useSyncExternalStore(
    subscribe,
    () => read(conversationId).includes(seq),
    () => false,
  );
  return hidden ? null : <>{children}</>;
}
