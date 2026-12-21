import {
  type ChatLivePayload,
  defaultLiveSessionStore,
  LIVE_CHAT_CAPABILITIES,
  loadLiveChatCards,
} from "@arilla/core";
import styles from "./chat-live.module.css";
import { ChatLiveLinkButton } from "./chat-live-link-button.tsx";
import { CHAT_LIVE_COPY, liveCardPrice } from "./chat-live-model.ts";

/**
 * Sohbette internetten gelen ürün kartları (karar 0321, Faz C-2). Katalog kartı DEĞİLDİR: ayrı etiket, katalog
 * kimliği yok, karşılaştırma/benzerleri/danışman eylemleri YOK (`LIVE_CHAT_CAPABILITIES`). İçerik veritabanında
 * tutulmaz; kısa ömürlü oturum deposundan okunur, süre dolduysa dürüstçe söylenir.
 */
export async function ChatLiveResults({
  live,
  conversationId,
  headingId,
}: {
  live: ChatLivePayload;
  conversationId: string;
  headingId: string;
}) {
  if (live.status !== "ok" || live.refs.length === 0) return null;
  const loaded = await loadLiveChatCards(defaultLiveSessionStore(), conversationId, live.refs);
  if (loaded.state === "expired") {
    return <p className={styles.note}>{CHAT_LIVE_COPY.expired}</p>;
  }
  return (
    <section className={styles.block} aria-labelledby={headingId}>
      <p className={styles.note} id={headingId}>
        {CHAT_LIVE_COPY.sourceNote}
      </p>
      <ul className={styles.list}>
        {loaded.cards.map((card) => (
          <li key={card.ref} className={styles.card}>
            <span className={styles.badge}>{CHAT_LIVE_COPY.sourceBadge}</span>
            <p className={styles.title}>{card.title}</p>
            <p className={styles.price}>
              {liveCardPrice(card)}
              {card.priceKurus !== null ? ` · ${CHAT_LIVE_COPY.priceListed}` : ""}
            </p>
            {card.sellers.length > 0 ? (
              <p className={styles.note}>
                {CHAT_LIVE_COPY.sellersFrom}: {card.sellers.join(", ")} ·{" "}
                {CHAT_LIVE_COPY.offers(card.offerCount)}
              </p>
            ) : null}
            {card.note ? <p className={styles.note}>{card.note}</p> : null}
            {LIVE_CHAT_CAPABILITIES.resolveOnClick ? (
              <ChatLiveLinkButton conversationId={conversationId} refId={card.ref} />
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
