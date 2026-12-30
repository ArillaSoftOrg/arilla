import {
  type ChatLinkPayload,
  chatLinkFailureCopy,
  describeLinkPreferences,
  getChatLinkView,
  isChatImageEnabled,
  type LinkSource,
  loadChatLinkResults,
  noteLeagueLinkResult,
  runExternalShadow,
} from "@arilla/core";
import { getDatabase } from "@arilla/db";
import { ProductImage, VisuallyHidden } from "@arilla/ui";
import { verifySession } from "../lib/dal.ts";
import { WebGridItems, WebOnlyResults } from "../lib/search/web-search-section.tsx";
import { startWebSearch } from "../lib/search/web-search-start.ts";
import { CHAT_LINK_COPY } from "./chat-copy.ts";
import {
  droppedNote,
  formatSourcePrice,
  hasLinkResults,
  linkScreenFor,
  unappliedNote,
} from "./chat-link-model.ts";
import { ChatLinkWaitClient } from "./chat-link-wait-client.tsx";
import { ChatResultGrid } from "./chat-results.tsx";
import styles from "./sohbet.module.css";

/**
 * Kaynak kartı: bağlam, katalog ürünü DEĞİL. Dış bağlantı yalnızca katalogda bir
 * `offer` varsa `/git/` üzerinden verilir (kural 8: attribution kaydı olmadan
 * merchant linki yok); yoksa bağlantı gösterilmez.
 */
function ChatLinkSource({
  source,
  offerId,
  headingId,
}: {
  source: LinkSource;
  offerId: number | null;
  headingId: string;
}) {
  const price = formatSourcePrice(source);
  return (
    <aside className={styles.linkSource} aria-labelledby={headingId}>
      {source.imageUrl ? (
        <div className={styles.linkSourceImage}>
          <ProductImage
            src={source.imageUrl}
            alt={source.title ?? source.site}
            aspectRatio={1}
            fit="contain"
            loading="lazy"
          />
        </div>
      ) : null}
      <div className={styles.linkSourceBody}>
        <p className={styles.linkSourceLabel} id={headingId}>
          {CHAT_LINK_COPY.sourceLabel} · {source.site}
        </p>
        {source.title ? <p className={styles.linkSourceTitle}>{source.title}</p> : null}
        {source.brand ? <p className={styles.resultsNote}>{source.brand}</p> : null}
        {price ? <p className={styles.linkSourcePrice}>{price}</p> : null}
        <p className={styles.resultsNote}>{CHAT_LINK_COPY.sourceNote}</p>
        {offerId !== null ? (
          <a
            className={styles.seeAll}
            href={`/git/${offerId}?surface=search`}
            target="_blank"
            rel="nofollow noopener noreferrer"
          >
            {CHAT_LINK_COPY.sourceOpen}
          </a>
        ) : null}
      </div>
    </aside>
  );
}

function FailureBlock({ code }: { code: string }) {
  const copy = chatLinkFailureCopy(code, { imageEnabled: isChatImageEnabled() });
  return (
    <div className={styles.results} data-link-state="failed" role="alert">
      <h3 className={styles.resultsHeading}>{copy.title}</h3>
      <p className={styles.resultsNote}>{copy.description}</p>
    </div>
  );
}

/**
 * Link `notice` mesajının altındaki sonuç bloğu (karar 0090). Durum her gösterimde
 * `requestId` ile okunur: sayfa yenilemek aynı sonucu verir. Ürünler yalnızca
 * mevcut arama katmanından gelir; hata sohbeti bozmaz, yalnız bu blok kısa bir
 * mesaja döner. Sorgu hiç açılmadıysa (`requestId` yok) mesaj metni hatayı zaten
 * söyler: ek blok yok.
 */
export async function ChatLinkResults({
  link,
  conversationId,
  messageSeq,
  headingId,
  archived = false,
  researched = false,
}: {
  link: ChatLinkPayload;
  conversationId: string;
  messageSeq: number;
  headingId: string;
  /** Karar 0249: önceki bir link bloğu; internet araması yeniden yapılmaz. */
  archived?: boolean;
  /** Karar 0355: cevap üstte araştırılıp yazıldı; okunamayan sayfa hata bloğu gösterilmez. */
  researched?: boolean;
}) {
  // Kuyruğa yazılamayan linkte de adresten arama yapılır (karar 0334).
  if (link.requestId === null && link.errorCode !== "queue_unavailable") return null;
  const db = getDatabase();
  try {
    const view = await getChatLinkView(db, link);
    const screen = linkScreenFor(view);
    if (screen.kind === "pending") {
      return <ChatLinkWaitClient conversationId={conversationId} messageSeq={messageSeq} />;
    }
    const results = await loadChatLinkResults(db, link, view);
    const linkState = view.state === "resolved" ? view.linkState : null;
    if (screen.kind === "failure" && (!results || !hasLinkResults(results))) {
      // Kuyruk hatasında metin mesajın kendisindedir: ikinci kez yazılmaz.
      if (link.requestId === null) return null;
      const hint = results?.fromUrl?.title;
      const fallbackSearch =
        !archived && hint
          ? startWebSearch({ kind: "link", title: hint, brand: null }, (await verifySession())?.id)
          : null;
      return (
        <>
          {researched ? (
            <p className={styles.resultsNote}>{CHAT_LINK_COPY.researchedFromUrlNote}</p>
          ) : (
            <FailureBlock code={screen.code} />
          )}
          {fallbackSearch ? (
            <WebOnlyResults promise={fallbackSearch} variant="chat" catalog={[]} empty={null} />
          ) : null}
        </>
      );
    }
    if (!results) return null;
    // Karar 0381: baglanti arastirmasi urun karti uretti (kanca firlatmaz, eski sohbet puan vermez).
    const viewer = archived ? null : await verifySession().catch(() => null);
    if (viewer) {
      await noteLeagueLinkResult(db, {
        userId: viewer.id,
        conversationId,
        messageSeq,
        productIds: [...results.same, ...results.variants, ...results.similar].map(
          (item) => item.productId,
        ),
      });
    }
    const prefLines = describeLinkPreferences(link.preferences);
    const unapplied = unappliedNote(results.preferences);
    const dropped = droppedNote(results.preferences);
    const sameId = `${headingId}-ayni`;
    const similarId = `${headingId}-benzer`;
    const variantId = `${headingId}-secenek`;
    const sourceId = `${headingId}-kaynak`;
    // Karar 0102: yalnızca çözümlenmiş ürünün başlığı/markası; yapıştırılan adres gitmez.
    const webTitle = linkState?.source.title ?? results.fromUrl?.title ?? null;
    const webSearch =
      !archived && webTitle
        ? startWebSearch(
            { kind: "link", title: webTitle, brand: linkState?.source.brand ?? null },
            (await verifySession())?.id,
          )
        : null;
    // Karar 0357: merkezi dış keşif kararının GÖLGE hesabı (varsayılan kapalı; yalnız log, akışı değiştirmez).
    if (!archived && process.env.CHAT_EXTERNAL_SHADOW) {
      await runExternalShadow({
        userId: (await verifySession().catch(() => null))?.id ?? null,
        conversationId,
        messageSeq,
        source: "link",
        intent: null,
        link: {
          same: results.same.length,
          variants: results.variants.length,
          similar: results.similar.length,
        },
        legacy: { grounding: webSearch !== null, shopping: false },
      });
    }
    const emptyCopy = chatLinkFailureCopy("empty", { imageEnabled: isChatImageEnabled() });
    const emptyNote = (
      <>
        <p className={styles.resultsHeading}>{emptyCopy.title}</p>
        <p className={styles.resultsNote}>{emptyCopy.description}</p>
      </>
    );
    // Karar 0106: internet kartları katalog ızgarasının sonuna eklenir (tek ızgara).
    const webItems = webSearch ? (
      <WebGridItems
        promise={webSearch}
        variant="chat"
        catalog={[...results.same, ...results.variants, ...results.similar].map((item) => ({
          title: item.title,
          imageUrl: item.primaryImageUrl,
        }))}
      />
    ) : null;

    return (
      <section className={styles.results} data-link-state="resolved" aria-labelledby={headingId}>
        <VisuallyHidden as="h3" id={headingId}>
          {CHAT_LINK_COPY.resultsRegion}
        </VisuallyHidden>
        {linkState ? (
          <ChatLinkSource
            source={linkState.source}
            offerId={linkState.offerId}
            headingId={sourceId}
          />
        ) : (
          <p className={styles.resultsNote} data-link-fallback="url">
            {CHAT_LINK_COPY.fromUrlNote(results.fromUrl?.site ?? "")}
          </p>
        )}
        {screen.kind === "resolved" && screen.textOnly ? (
          <p className={styles.resultsNote}>{CHAT_LINK_COPY.textOnlyNote}</p>
        ) : null}
        {prefLines.length > 0 ? (
          <p className={styles.resultsNote}>
            {CHAT_LINK_COPY.preferencesLabel}: {prefLines.join(" · ")}
          </p>
        ) : null}
        {unapplied || dropped ? (
          <ul className={styles.relaxed}>
            {unapplied ? <li className={styles.relaxedItem}>{unapplied}</li> : null}
            {dropped ? <li className={styles.relaxedItem}>{dropped}</li> : null}
          </ul>
        ) : null}
        {results.same.length > 0 ? (
          <>
            <h4 id={sameId} className={styles.resultsHeading}>
              {CHAT_LINK_COPY.sameTitle}
            </h4>
            <p className={styles.resultsNote}>
              {CHAT_LINK_COPY.sameEvidence[results.same[0]?.evidence ?? "gtin"]}
            </p>
            <ChatResultGrid
              items={results.same}
              labelledBy={sameId}
              extra={results.similar.length + results.variants.length === 0 ? webItems : null}
            />
          </>
        ) : null}
        {results.variants.length > 0 ? (
          <>
            <h4 id={variantId} className={styles.resultsHeading}>
              {CHAT_LINK_COPY.variantTitle}
            </h4>
            <ChatResultGrid
              items={results.variants}
              labelledBy={variantId}
              extra={results.similar.length === 0 ? webItems : null}
            />
          </>
        ) : null}
        {results.similar.length > 0 ? (
          <>
            <h4 id={similarId} className={styles.resultsHeading}>
              {CHAT_LINK_COPY.similarTitle}
            </h4>
            <ChatResultGrid items={results.similar} labelledBy={similarId} extra={webItems} />
          </>
        ) : null}
        {hasLinkResults(results) ? null : webSearch ? (
          <WebOnlyResults promise={webSearch} variant="chat" catalog={[]} empty={emptyNote} />
        ) : (
          emptyNote
        )}
      </section>
    );
  } catch (error) {
    // Yalnızca sınıf adı: hata mesajı adres taşıyabilir.
    console.error("[sohbet] link results failed", error instanceof Error ? error.name : "unknown");
    return <FailureBlock code="unexpected" />;
  }
}
