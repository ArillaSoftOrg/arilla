"use client";

import type { LiveLinkResult } from "@arilla/core";
import { useState, useTransition } from "react";
import { resolveChatLiveLinkAction } from "./actions.ts";
import styles from "./chat-live.module.css";
import { CHAT_LIVE_COPY, formatLiveKurus, LISTING_COPY, liveLinkNotes } from "./chat-live-model.ts";

/**
 * Tıklama anında mağaza bağlantısı çözümler (karar 0322). Bağlantı yoksa (çıkış kapalı, süre doldu, kota) sunucunun
 * dürüst iletisi gösterilir; sahte bağlantı üretilmez. Dış bağlantı yalnız sunucu `url` verdiyse çizilir.
 */
export function ChatLiveLinkButton({
  conversationId,
  refId,
  listing = false,
}: {
  conversationId: string;
  refId: string;
  /** İkinci el ilan kartı (karar 0342): yalnız metinler farklıdır. */
  listing?: boolean;
}) {
  const [result, setResult] = useState<LiveLinkResult | null>(null);
  const [pending, start] = useTransition();
  /**
   * Çıkış jetonu TEK KULLANIMLIKTIR: tıklanan bağlantı tüketilir. Tıklamadan sonra aynı bağlantıyı yeniden açmak
   * ("tekrar tıklama") ölü bağlantı olmasın diye, sunucunun oturum önbelleğinden yeni jeton alınır. Sağlayıcıya GİDİLMEZ
   * ve kredi harcanmaz (çözümlenmiş teklifler oturum kaydındadır); önbellek yoksa sessizce eski durum kalır.
   */
  const renewTokens = () => {
    window.setTimeout(() => {
      void resolveChatLiveLinkAction(conversationId, refId)
        .then((next) => {
          if (next.status === "ok") setResult(next);
        })
        .catch(() => undefined);
    }, 1500);
  };
  return (
    <div className={styles.linkBox}>
      <button
        type="button"
        className={styles.linkButton}
        disabled={pending}
        onClick={() =>
          start(async () => {
            setResult(await resolveChatLiveLinkAction(conversationId, refId));
          })
        }
      >
        {pending
          ? CHAT_LIVE_COPY.linkBusy
          : listing
            ? LISTING_COPY.linkButton
            : CHAT_LIVE_COPY.linkButton}
      </button>
      {result ? (
        <div role="status" className={styles.linkResult}>
          <p>{result.message}</p>
          {result.goPath ? (
            <p>
              <a href={result.goPath} target="_blank" rel="nofollow noopener" onClick={renewTokens}>
                {listing ? LISTING_COPY.linkOpen : CHAT_LIVE_COPY.linkOpen}
                {result.seller ? ` · ${result.seller}` : ""}
                {result.currentPriceKurus !== null
                  ? ` · ${formatLiveKurus(result.currentPriceKurus)}`
                  : ""}
              </a>
            </p>
          ) : null}
          {liveLinkNotes(result).map((note) => (
            <p key={note}>{note}</p>
          ))}
          {result.alternatives.length > 0 ? (
            <div>
              <p>{CHAT_LIVE_COPY.alternativesTitle}</p>
              <ul>
                {result.alternatives.map((alt) => (
                  <li key={alt.goPath}>
                    <a
                      href={alt.goPath}
                      target="_blank"
                      rel="nofollow noopener"
                      onClick={renewTokens}
                    >
                      {alt.seller}
                      {alt.priceKurus !== null ? ` · ${formatLiveKurus(alt.priceKurus)}` : ""}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
