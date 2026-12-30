"use client";

import {
  isProgressView,
  PROGRESS_DEFAULT_LABEL,
  type ProgressView,
  progressLabelOf,
} from "@arilla/core/chat-progress";
import { useEffect, useState } from "react";

const OPENING_MAX = 200;

/** Sunucu en geç 10 sn'de bir anlık durum yollar; bundan uzun sessizlikte eski aşama ekranda bırakılmaz. */
export const PROGRESS_SILENCE_MS = 15_000;
/** Art arda bu kadar kopmadan sonra yeniden bağlanılmaz. */
const MAX_ERRORS = 5;

/**
 * İlerleme akışını dinler; `onView(null)` varsayılan metne dönüş demektir. Yalnız izlenen `seq` kabul edilir ve
 * kapatıldıktan sonra gelen olaylar yok sayılır. Dönen işlev akışı kapatır.
 */
export function listenProgress(
  conversationId: string,
  userMessageSeq: number,
  onView: (view: ProgressView | null) => void,
  onOpening: (text: string) => void = () => {},
): () => void {
  if (typeof EventSource === "undefined") return () => {};
  let closed = false;
  let errors = 0;
  let silence: ReturnType<typeof setTimeout> | undefined;
  const source = new EventSource(
    `/api/sohbet/${encodeURIComponent(conversationId)}/olaylar?ilerleme=1&seq=${userMessageSeq}`,
  );
  const close = () => {
    closed = true;
    clearTimeout(silence);
    source.close();
  };
  source.addEventListener("progress", (event) => {
    if (closed) return;
    try {
      const data = JSON.parse((event as MessageEvent<string>).data) as {
        seq?: unknown;
        stage?: unknown;
        opening?: unknown;
      };
      if (data.seq !== userMessageSeq) return;
      errors = 0;
      clearTimeout(silence);
      silence = setTimeout(() => onView(null), PROGRESS_SILENCE_MS);
      onView(isProgressView(data.stage) ? data.stage : null);
      if (typeof data.opening === "string" && data.opening.length <= OPENING_MAX) {
        onOpening(data.opening);
      }
    } catch {
      // Bozuk olay yok sayılır.
    }
  });
  // Sunucu 60 sn'de kapatır ve `EventSource` kendisi yeniden bağlanır; sürekli hata varsa bırakılır.
  source.onerror = () => {
    if (closed) return;
    errors++;
    if (errors < MAX_ERRORS) return;
    close();
    onView(null);
  };
  return close;
}

/** `seq` izlenirken gösterge metni ve (varsa) başlangıç cümlesi; `null` iken dinlenmez. */
export function useTurnProgress(
  conversationId: string,
  seq: number | null,
): { label: string; opening: string | null } {
  const [state, setState] = useState<{ seq: number; view: ProgressView | null } | null>(null);
  const [opening, setOpening] = useState<{ seq: number; text: string } | null>(null);
  useEffect(() => {
    if (seq === null) return;
    const close = listenProgress(
      conversationId,
      seq,
      (view) => setState({ seq, view }),
      (text) => setOpening({ seq, text }),
    );
    return () => {
      close();
      setState(null);
      setOpening(null);
    };
  }, [conversationId, seq]);
  // Önceki turun son aşaması yeni turda bir kare bile görünmez.
  return {
    label:
      state !== null && state.seq === seq ? progressLabelOf(state.view) : PROGRESS_DEFAULT_LABEL,
    opening: opening !== null && opening.seq === seq ? opening.text : null,
  };
}
