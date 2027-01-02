import {
  type ChatLivePayload,
  defaultLiveSessionStore,
  LIVE_CHAT_CAPABILITIES,
  loadLiveChatCards,
} from "@arilla/core";
import styles from "./chat-live.module.css";
import { ChatLiveLinkButton } from "./chat-live-link-button.tsx";
import {
  CHAT_LIVE_COPY,
  LISTING_COPY,
  liveCardPriceLine,
  liveConditionLabel,
} from "./chat-live-model.ts";

/**
 * Sohbette internetten gelen ürün kartları (karar 0322, Faz C-2). Katalog kartı DEĞİLDİR: ayrı etiket, katalog
 * kimliği yok, karşılaştırma/benzerleri/danışman eylemleri YOK (`LIVE_CHAT_CAPABILITIES`). İçerik veritabanında
 * tutulmaz; kısa ömürlü oturum deposundan okunur, süre dolduysa dürüstçe söylenir.
 */
export async function ChatLiveResults({
  live,
  conversationId,
  headingId,
  title,
}: {
  live: ChatLivePayload;
  conversationId: string;
  headingId: string;
  /** Karar 0357: otomatik aramada bölüm başlığı (tam karşılık / benzerler); yoksa yalnız kaynak notu. */
  title?: string;
}) {
  if (live.status !== "ok" || live.refs.length === 0) return null;
  const loaded = await loadLiveChatCards(defaultLiveSessionStore(), conversationId, live.refs);
  if (loaded.state === "expired") {
    return <p className={styles.note}>{CHAT_LIVE_COPY.expired}</p>;
  }
  return (
    <section className={styles.block} aria-labelledby={headingId}>
      {title ? <p className={styles.heading}>{title}</p> : null}
      <p className={styles.note} id={headingId}>
        {live.kind === "secondhand" ? LISTING_COPY.sourceNote : CHAT_LIVE_COPY.sourceNote}
      </p>
      <ul className={styles.list}>
        {loaded.cards.map((card) => (
          <li key={card.ref} className={styles.card}>
            {card.imageSrc ? (
              // Aynı kökenli aktarım (karar 0326): tarayıcı sağlayıcıya/Google'a gitmez. Başlık hemen altında; süs görseli.
              // biome-ignore lint/performance/noImgElement: aynı kökenli, kimlik doğrulamalı aktarım; next/image sunucuda önbellekler (karar 0326)
              <img
                className={styles.thumb}
                src={card.imageSrc}
                alt=""
                width={96}
                height={96}
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
              />
            ) : null}
            <span className={styles.badge}>
              {card.listing ? LISTING_COPY.badge : CHAT_LIVE_COPY.sourceBadge}
            </span>
            {liveConditionLabel(card.condition ?? null) ? (
              <span className={styles.badge} data-condition={card.condition}>
                {liveConditionLabel(card.condition ?? null)}
              </span>
            ) : null}
            <p className={styles.title} title={card.title}>
              {card.title}
            </p>
            <p className={styles.price}>{liveCardPriceLine(card)}</p>
            {card.listing ? (
              <p className={styles.note}>{card.listing.platform}</p>
            ) : card.sellers.length > 0 ? (
              <p className={styles.note}>
                {CHAT_LIVE_COPY.sellersFrom}: {card.sellers.join(", ")} ·{" "}
                {CHAT_LIVE_COPY.offers(card.offerCount)}
              </p>
            ) : null}
            {card.note ? <p className={styles.note}>{card.note}</p> : null}
            {LIVE_CHAT_CAPABILITIES.resolveOnClick ? (
              <ChatLiveLinkButton
                conversationId={conversationId}
                refId={card.ref}
                listing={card.listing !== undefined}
              />
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
