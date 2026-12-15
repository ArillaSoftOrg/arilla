import {
  type ChatMessageView,
  COMPARISON_HISTORY,
  type ResearchRunView,
  type SearchResultItem,
} from "@arilla/core";
import { ProductCardSkeleton, VisuallyHidden } from "@arilla/ui";
import { type ReactNode, Suspense } from "react";
import { ChatAnswerCards } from "./chat-answer-cards.tsx";
import { CHAT_COPY } from "./chat-copy.ts";
import { ChatCopyButton } from "./chat-copy-button.tsx";
import type { ChatActionTarget } from "./chat-intent-controls.tsx";
import { ChatLinkResults } from "./chat-link-results.tsx";
import { ChatMarkdown } from "./chat-markdown.tsx";

import { ChatResearch } from "./chat-research.tsx";
import { ChatResults } from "./chat-results.tsx";
import { ChatPendingRow, ChatUserRow } from "./chat-shell-parts.tsx";
import { type ChatSortKey, parseSortKey } from "./chat-sort.ts";
import { ResultTabs } from "./chat-tabs.tsx";
import styles from "./sohbet.module.css";

function ResultsFallback({
  conversationId,
  sort,
  uxV2 = false,
  intro,
}: {
  conversationId: string;
  sort: ChatSortKey;
  uxV2?: boolean;
  /** Giriş metni aramayı beklemez (karar 0306). */
  intro: ReactNode;
}) {
  return (
    <div className={styles.results} aria-busy="true">
      {uxV2 ? (
        <p className={styles.summary} aria-hidden="true">
          &nbsp;
        </p>
      ) : null}
      {intro}
      <ChatPendingRow label={CHAT_COPY.resultsLoading} />
      <ResultTabs conversationId={conversationId} active={sort} countLabel={null} uxV2={uxV2} />
      <div className={styles.resultGrid} aria-hidden="true">
        {Array.from({ length: 6 }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: sabit sayıda, sırasız iskelet kartı.
          <ProductCardSkeleton key={i} />
        ))}
      </div>
    </div>
  );
}

/** Soru başlığı mesajda zaten geçmiyorsa (genel giriş + ayrı kart) geçmişte ayrıca gösterilir. */
export function answeredQuestionText(content: string, title: string | undefined): boolean {
  const fold = (text: string) => text.toLocaleLowerCase("tr-TR").replace(/\s+/g, " ").trim();
  const t = title ? fold(title) : "";
  return t !== "" && !fold(content).includes(t);
}

/** Asistan mesajını doğuran kullanıcı metni. */
function questionBefore(messages: readonly ChatMessageView[], seq: number): string | null {
  return messages.find((m) => m.role === "user" && m.seq === seq - 1)?.content ?? null;
}

/** O sorudan önceki kullanıcı mesajları, en yeni önce (takip karşılaştırması; karar 0272). */
function questionsEarlier(messages: readonly ChatMessageView[], seq: number): string[] {
  return messages
    .flatMap((m) => (m.role === "user" && m.seq < seq - 1 ? [m.content] : []))
    .reverse()
    .slice(0, COMPARISON_HISTORY);
}

/**
 * Sunucuda çizilen konuşma geçmişi: kullanıcı sağda, asistan solda, arama
 * mesajlarının altında anlaşılan niyet ve gerçek ürün sonuçları. Etkileşimli
 * parçalar (soru kartı, giriş kutusu) `ChatInteractive`tedir.
 */
export function ChatThread({
  messages,
  conversationId,
  sortParam,
  uxV2 = false,
  answerEnabled = false,
  actionTarget = null,
  answerCards = null,
  timelineEnabled = false,
  research = [],
}: {
  messages: readonly ChatMessageView[];
  conversationId: string;
  /** `?sirala=` ham değeri; geçersizse niyetin tercihi/varsayılan. */
  sortParam?: string;
  /** Karar 0200 (`CHAT_UX_V2`): eski bloklar açılıp kapanabilir, yeni blok özet + kademeli gösterim. */
  uxV2?: boolean;
  /** Karar 0203: kullanıcı sonuç cevabı pilotunda ("Farkları açıkla" çipi). */
  answerEnabled?: boolean;
  /** Karar 0233 (`CHAT_TURN_V3`): güncel arama turu; çipler yapılandırılmış aksiyon gönderir. */
  actionTarget?: ChatActionTarget | null;
  /** Karar 0270 (`CHAT_ANSWER_PRODUCT_REFS`): cevap `seq` -> dayandığı ürünler; kapalıyken `null`. */
  answerCards?: Promise<ReadonlyMap<number, readonly SearchResultItem[]>> | null;
  /** `CHAT_RESEARCH_TIMELINE`: güncel blokta tamamlanmış araştırma çizelgesi (kalıcı tur olaylarından). */
  timelineEnabled?: boolean;
  /** Karar 0273 (`CHAT_RESEARCH`): mesaj altı araştırma koşuları; kapalıyken boş. */
  research?: readonly ResearchRunView[];
}) {
  // Bütün arama ve link blokları ürünleriyle açık kalır (karar 0252). Sekme, internet araması
  // ve takip hedefleri yalnız en son blokta.
  const lastSeq = messages.at(-1)?.seq ?? 0;
  // Karar 0291: kendisinden sonra yeni kullanıcı mesajı gelen ürün ızgaraları kompakt başlar.
  const lastUserSeq = messages.filter((m) => m.role === "user").at(-1)?.seq ?? 0;
  const latestSearch = messages.filter((m) => m.role === "assistant" && m.kind === "search").at(-1);
  const latestLinkSeq = messages
    .filter((m) => m.role === "assistant" && m.kind === "notice" && m.link)
    .at(-1)?.seq;

  return (
    // role="log": yeni mesajlar kibarca duyurulur, geçmiş yeniden okunmaz.
    <ol
      className={styles.thread}
      role="log"
      aria-live="polite"
      aria-relevant="additions"
      aria-label={CHAT_COPY.threadLabel}
    >
      {messages.map((message) => {
        if (message.role === "user") {
          const skipped = message.kind === "skip";
          return (
            <ChatUserRow
              key={message.id}
              text={skipped ? CHAT_COPY.skippedAnswer : message.content}
              imageSrc={message.attachmentId ? `/sohbet/gorsel/${message.attachmentId}` : null}
            />
          );
        }

        const resultsId = `sohbet-sonuc-${message.seq}`;
        const intent = message.kind === "search" ? message.intent : null;
        const latest = message.seq === latestSearch?.seq;
        const sort = intent && latest ? parseSortKey(sortParam, intent, uxV2) : "secilen";
        const run = research.find((r) => r.assistantSeq === message.seq);
        // Karar 0273/0275: araştırma mesajında eski arama/karşılaştırma bloğu çizilmez; sürerken
        // geçici ürün, başarısızlıkta alakasız genel sonuç gösterilmez.
        const answering = run !== undefined && run.status !== "skipped";
        // Karar 0300: bekleyen netleştirme sorusu mobilde panelde gösterilir (kopyası gizlenebilir).
        const pendingQuestion = message.kind === "clarify" && message.seq === lastSeq && !run;
        // Kopyalama: tamamlanmış metinler. Güncel arama bloğunda düğme değerlendirme satırındadır.
        const completed = run === undefined || run.status === "done" || run.status === "skipped";
        // Arama bloğu giriş metnini, değerlendirmeyi ve kopyalamayı kendi sırasıyla çizer (karar 0306).
        const searchBlock = intent !== null && !answering;
        const content = (
          <div data-copy-source="">
            <ChatMarkdown text={message.content} />
          </div>
        );
        return (
          <li
            key={message.id}
            className={`${styles.row} ${styles.rowAssistant}`}
            data-message=""
            {...(pendingQuestion ? { "data-pending-question": "" } : {})}
          >
            <VisuallyHidden as="span">{CHAT_COPY.assistantLabel}: </VisuallyHidden>
            <div className={styles.assistantBody}>
              {/* Karar 0308: kaydedilmiş, sunucuda doğrulanmış genel bilgi; yoksa hiçbir şey çizilmez. */}
              {message.role === "assistant" && message.guidance && message.guidance.length > 0 ? (
                <section className={styles.guidance} aria-label={CHAT_COPY.guidanceLabel}>
                  <p className={styles.guidanceLabel}>{CHAT_COPY.guidanceLabel}</p>
                  {message.guidance.map((text) => (
                    <ChatMarkdown key={text} text={text} />
                  ))}
                </section>
              ) : null}
              {/* Eski koşularda mesaj metni yorumlayıcınındı; yenilerde araştırmanın cevabı. */}
              {(answering && !run.reply) || searchBlock ? null : content}
              {/* Karar 0283: cevaplanmış sorunun gerçek metni geçmişte kalır (güncel soruyu kart gösterir). */}
              {message.kind === "clarify" &&
              message.seq < lastSeq &&
              answeredQuestionText(message.content, message.question?.title) ? (
                <ChatMarkdown text={message.question?.title ?? ""} />
              ) : null}
              {answerCards && message.kind === "notice" && message.answerRefs ? (
                <Suspense fallback={null}>
                  <ChatAnswerCards
                    cards={answerCards}
                    seq={message.seq}
                    question={questionBefore(messages, message.seq)}
                  />
                </Suspense>
              ) : null}
              {run ? <ChatResearch run={run} conversationId={conversationId} /> : null}
              {completed && !pendingQuestion && !searchBlock ? <ChatCopyButton /> : null}
              {searchBlock && intent ? (
                // `key` yok: sekme değişirken eski blok ekranda kalır, değerlendirme kaybolmaz.
                <Suspense
                  fallback={
                    <ResultsFallback
                      conversationId={conversationId}
                      sort={sort}
                      uxV2={uxV2}
                      intro={content}
                    />
                  }
                >
                  <ChatResults
                    intent={intent}
                    headingId={resultsId}
                    retryHref={`/sohbet/${conversationId}`}
                    conversationId={conversationId}
                    messageSeq={message.seq}
                    sort={sort}
                    archived={!latest}
                    compact={lastUserSeq > message.seq}
                    helpful={message.kind === "search" ? message.helpful : null}
                    explanationHelpful={
                      message.kind === "search" ? (message.explanationHelpful ?? null) : null
                    }
                    uxV2={uxV2}
                    answerEnabled={answerEnabled && latest}
                    followUpTarget={
                      actionTarget && actionTarget.stateVersion === message.seq - 1
                        ? actionTarget
                        : null
                    }
                    timelineEnabled={timelineEnabled && latest}
                    userQuery={questionBefore(messages, message.seq)}
                    earlierQueries={questionsEarlier(messages, message.seq)}
                    intro={content}
                  />
                </Suspense>
              ) : null}
              {message.kind === "notice" && message.link ? (
                <ChatLinkResults
                  link={message.link}
                  conversationId={conversationId}
                  messageSeq={message.seq}
                  headingId={resultsId}
                  archived={message.seq !== latestLinkSeq}
                />
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
