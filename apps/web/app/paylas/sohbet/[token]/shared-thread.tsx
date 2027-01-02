import {
  CHAT_RESULT_LIMIT,
  type ChatMessageView,
  isAliExpressImageVariantsEnabled,
  type SearchIntent,
  searchByIntent,
} from "@arilla/core";
import { getDatabase } from "@arilla/db";
import { ProductCard, VisuallyHidden } from "@arilla/ui";
import { SaveHeart } from "../../../favorites/saved-products.tsx";
import { cardTitles } from "../../../lib/card-titles.ts";
import { MasonryGrid } from "../../../lib/masonry/masonry-grid.tsx";
import { cardPriceProps } from "../../../lib/search/search-results.tsx";
import { ChatMarkdown } from "../../../sohbet/chat-markdown.tsx";
import { sortModeFor } from "../../../sohbet/chat-sort.ts";
import { CHAT_SHARE_COPY as COPY } from "../../../sohbet/share-copy.ts";
import styles from "../../../sohbet/sohbet.module.css";

/** Ziyaretci basina en fazla bu kadar arama bloğu canli sorgulanir (en yenileri). */
const LIVE_RESULT_BLOCKS = 2;

/**
 * Paylasilan sohbetin SALT OKUNUR cizimi (karar 0256). `ChatThread` / `ChatResults` bilerek
 * kullanilmaz: oylar, urun araclari, sekmeler ve ucretli internet aramasi bu sayfada yoktur ve
 * herkese acik bir sayfa model cagrisini tetikleyemez (CLAUDE.md degismez kural 1). Urunler
 * yalnizca katalog aramasindan (`searchByIntent`) gelir; sonuc kopyalanmaz, fiyat gunceldir.
 */
export async function SharedThread({ messages }: { messages: readonly ChatMessageView[] }) {
  const searchSeqs = messages
    .filter((m) => m.role === "assistant" && m.kind === "search" && m.intent)
    .map((m) => m.seq);
  const live = new Set(searchSeqs.slice(-LIVE_RESULT_BLOCKS));

  return (
    <ol className={styles.thread} aria-label={COPY.threadLabel}>
      {messages.map((message) => {
        if (message.role === "user") {
          return (
            <li key={message.id} className={`${styles.row} ${styles.rowUser}`}>
              <VisuallyHidden as="span">{COPY.userSaid}: </VisuallyHidden>
              <p className={`${styles.bubble} ${styles.bubbleUser}`}>
                {message.kind === "skip" ? "—" : message.content}
              </p>
            </li>
          );
        }
        const intent = message.kind === "search" ? message.intent : null;
        return (
          <li key={message.id} className={`${styles.row} ${styles.rowAssistant}`}>
            <VisuallyHidden as="span">{COPY.assistant}: </VisuallyHidden>
            <div className={styles.assistantBody}>
              <ChatMarkdown text={message.content} />
              {intent && live.has(message.seq) ? (
                <SharedResults intent={intent} headingId={`paylas-sonuc-${message.seq}`} />
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

async function SharedResults({ intent, headingId }: { intent: SearchIntent; headingId: string }) {
  let items: Awaited<ReturnType<typeof searchByIntent>>["outcome"]["items"] = [];
  try {
    const result = await searchByIntent(getDatabase(), intent, {
      pageSize: CHAT_RESULT_LIMIT,
      sort: sortModeFor("secilen"),
    });
    items = result.outcome.items;
  } catch (error) {
    // Yalnizca sinif adi: hata mesaji arama metnini tasiyabilir.
    console.error("[paylas] search failed", error instanceof Error ? error.name : "unknown");
    return <p className={styles.resultsNote}>{COPY.resultsUnavailable}</p>;
  }
  if (items.length === 0) return <p className={styles.resultsNote}>{COPY.noResults}</p>;
  const aliexpressVariants = isAliExpressImageVariantsEnabled();
  const titles = cardTitles(items);
  return (
    <section className={styles.results} aria-labelledby={headingId}>
      <VisuallyHidden as="h3" id={headingId}>
        {COPY.threadLabel}
      </VisuallyHidden>
      <MasonryGrid variant="chat" labelledBy={headingId}>
        {items.map((item, index) => (
          <li key={item.productId} className={styles.resultItem}>
            <ProductCard
              href={`/urun/${item.slug}`}
              title={item.title}
              displayTitle={titles.get(item.productId)}
              brand={item.brandName}
              imageUrl={item.primaryImageUrl}
              imageLoading={index < 4 ? "eager" : "lazy"}
              aliexpressVariants={aliexpressVariants}
              smartMedia
              quiet
              action={<SaveHeart productId={item.productId} title={item.title} />}
              {...cardPriceProps(item, { merchantOnlySource: true })}
            />
          </li>
        ))}
      </MasonryGrid>
    </section>
  );
}
