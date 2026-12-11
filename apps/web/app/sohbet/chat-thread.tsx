import {
  type ChatMessageView,
  COMPARISON_HISTORY,
  intentChips,
  type ResearchRunView,
  type SearchResultItem,
} from "@arilla/core";
import { ProductCardSkeleton, VisuallyHidden } from "@arilla/ui";
import { Suspense } from "react";
import { ChatAnswerCards } from "./chat-answer-cards.tsx";
import { CHAT_COPY } from "./chat-copy.ts";
import { type ChatActionTarget, ChatIntentControls } from "./chat-intent-controls.tsx";
import { ChatLinkResults } from "./chat-link-results.tsx";
import { ChatResearch } from "./chat-research.tsx";
import { ChatResults } from "./chat-results.tsx";
import { ChatPendingRow, ChatUserRow } from "./chat-shell-parts.tsx";
import { answerBasisLabel, type ChatSortKey, parseSortKey } from "./chat-sort.ts";
import { ResultTabs } from "./chat-tabs.tsx";
import styles from "./sohbet.module.css";

function ResultsFallback({
  conversationId,
  sort,
  uxV2 = false,
}: {
  conversationId: string;
  sort: ChatSortKey;
  uxV2?: boolean;
}) {
  return (
    <div className={styles.results} aria-busy="true">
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

const TAB_COPY = {
  selected: CHAT_COPY.tabSelected,
  deals: CHAT_COPY.tabDeals,
  matches: CHAT_COPY.tabMatches,
  v2: [CHAT_COPY.tabSelectedV2, CHAT_COPY.tabLowestPrice, CHAT_COPY.tabBestMatch],
} as const satisfies Parameters<typeof answerBasisLabel>[2];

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
  researchName = null,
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
  /** Hitap için ilk ad (yalnız sunucuda). */
  researchName?: string | null;
}) {
  const lastSeq = messages.at(-1)?.seq;
  // Bütün arama ve link blokları ürünleriyle açık kalır (karar 0252). Sekme, internet araması
  // ve takip hedefleri yalnız en son blokta.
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
        // Karar 0273: araştırma cevabı verirken yorumlayıcının kısa metni ikinci bir cevap gibi
        // durmaz; rapor ya da soru varken genel arama bloğu (çoğu kez boş) gösterilmez.
        const answering = run && ["queued", "running", "done", "clarify"].includes(run.status);
        const reported = run?.status === "done" || run?.status === "clarify";
        return (
          <li key={message.id} className={`${styles.row} ${styles.rowAssistant}`}>
            <VisuallyHidden as="span">{CHAT_COPY.assistantLabel}: </VisuallyHidden>
            <div className={styles.assistantBody}>
              {answering ? null : (
                <p className={`${styles.bubble} ${styles.bubbleAssistant}`}>{message.content}</p>
              )}
              {message.kind === "notice" && message.answerTab ? (
                <p className={styles.resultsNote}>
                  {answerBasisLabel(message.answerTab, uxV2, TAB_COPY)}{" "}
                  {CHAT_COPY.answerBasisSuffix}
                </p>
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
              {run ? (
                <ChatResearch
                  run={run}
                  name={researchName}
                  conversationId={conversationId}
                  latest={message.seq === lastSeq}
                />
              ) : null}
              {intent && !reported ? (
                <>
                  {answering ? null : latest ? (
                    <ChatIntentControls
                      intent={intent}
                      chips={intentChips(intent)}
                      actionTarget={
                        actionTarget && actionTarget.stateVersion === message.seq - 1
                          ? actionTarget
                          : null
                      }
                    />
                  ) : (
                    <ul className={styles.chips} aria-label={CHAT_COPY.usedInSearch}>
                      {intentChips(intent).map((chip) => (
                        <li key={chip.key} className={styles.chip}>
                          {chip.label}
                        </li>
                      ))}
                    </ul>
                  )}
                  <Suspense
                    key={sort}
                    fallback={
                      <ResultsFallback conversationId={conversationId} sort={sort} uxV2={uxV2} />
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
                      quietWhenEmpty={answering === true}
                      userQuery={questionBefore(messages, message.seq)}
                      earlierQueries={questionsEarlier(messages, message.seq)}
                    />
                  </Suspense>
                </>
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
