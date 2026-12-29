"use client";

import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useState, useTransition } from "react";
import { retryChatSearchAction } from "./actions.ts";
import { CHAT_COPY } from "./chat-copy.ts";
import styles from "./sohbet.module.css";

/** Süren aramayı izleme aralığı; render zaten sunucuda bekler, burada yalnız yeniden sorulur. */
const RUNNING_REFRESH_MS = 4_000;

/**
 * "Tekrar dene" (karar 0346). Sayfayı yeniden yüklemez: yazılmakta olan mesaj ve kaydırma korunur.
 * Çift tıklama burada engellenir ama asıl koruma sunucudaki satır kilididir.
 */
export function ChatSearchRetry({
  conversationId,
  messageSeq,
  tab,
}: {
  conversationId: string;
  messageSeq: number;
  tab: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [failed, setFailed] = useState(false);
  return (
    <>
      <button
        type="button"
        className={styles.searchRetry}
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            setFailed(false);
            const status = await retryChatSearchAction(conversationId, messageSeq, tab)
              .then((result) => result.status)
              .catch(() => "unavailable" as const);
            if (status === "unavailable" || status === "not_found") setFailed(true);
            else router.refresh();
          })
        }
      >
        {pending ? CHAT_COPY.searchRetrying : CHAT_COPY.retryLabel}
      </button>
      {failed ? (
        <p className={styles.resultsNote} role="status">
          {CHAT_COPY.searchRetryFailed}
        </p>
      ) : null}
    </>
  );
}

/**
 * Sonuçlar okunamadı: yalnız sunucu bölümü yeniden çizilir. Tam sayfa yenilemesi yapılmaz; taslak,
 * fotoğraf, seçili sekme ve sohbet yerinde kalır.
 */
export function ChatResultsReload() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <button
      type="button"
      className={styles.searchRetry}
      disabled={pending}
      onClick={() => startTransition(() => router.refresh())}
    >
      {pending ? CHAT_COPY.searchRetrying : CHAT_COPY.reloadResultsLabel}
    </button>
  );
}

/** Arama başka bir sekmede ya da istekte sürüyor: yeni arama başlatmadan sonucu bekler. */
export function ChatSearchRunning() {
  const router = useRouter();
  useEffect(() => {
    const timer = window.setInterval(() => router.refresh(), RUNNING_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [router]);
  return null;
}

/** Yalnız tarayıcı belleği; sunucuda ASLA yazılmaz (kullanıcılar arası paylaşılan modül). */
const keptWebResults = new Map<string, ReactNode>();

/**
 * Ödenmiş internet sonuçlarını yalnız bu açık sayfanın belleğinde tutar: tekrar deneme (başarılı da
 * olsa) onları silmez ve sunucu yeni ücretli çağrı yapmaz. Hiçbir depoya yazılmaz (karar 0102); sayfa
 * yenilenince gider ve bunun nedeni `note` ile söylenir (karar 0346).
 */
export function KeepWebResults({
  id,
  children,
  note = null,
}: {
  id: string;
  children?: ReactNode;
  note?: string | null;
}) {
  // İlk çizim sunucuyla aynı olmalı; saklanan içerik bağlandıktan sonra okunur.
  const [kept, setKept] = useState<ReactNode>(null);
  useEffect(() => {
    if (children) keptWebResults.set(id, children);
    setKept(keptWebResults.get(id) ?? null);
  }, [id, children]);
  const shown = children ?? kept;
  if (shown) return <>{shown}</>;
  return note ? <p className={styles.resultsNote}>{note}</p> : null;
}
