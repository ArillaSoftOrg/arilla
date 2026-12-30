import {
  type ChatMessageView,
  COMPARISON_HISTORY,
  isImageTurn,
  type ResearchRunView,
  type SearchResultItem,
} from "@arilla/core";
import { VisuallyHidden } from "@arilla/ui";
import { type ReactNode, Suspense } from "react";
import { ChatAnswerCards } from "./chat-answer-cards.tsx";
import { CHAT_COPY } from "./chat-copy.ts";
import { ChatCopyButton } from "./chat-copy-button.tsx";
import { hasPendingQuestion, softQuestionState } from "./chat-flow.ts";
import { GuidanceText } from "./chat-guidance.tsx";
import type { ChatActionTarget } from "./chat-intent-controls.tsx";
import { ChatLinkResults } from "./chat-link-results.tsx";
import { ChatAssistantBody } from "./chat-live.tsx";
import { ChatLiveFollow } from "./chat-live-follow.tsx";
import { ChatLiveResults } from "./chat-live-results.tsx";
import { ChatMarkdown } from "./chat-markdown.tsx";
import { ChatInlineQuestion } from "./chat-question-slot.tsx";
import { ChatResearch } from "./chat-research.tsx";
import { ChatResults } from "./chat-results.tsx";
import { ChatPendingRow, ChatUserRow } from "./chat-shell-parts.tsx";
import { SoftHiddenMark, SoftSupersededGate } from "./chat-soft-gate.tsx";
import { parseSortKey } from "./chat-sort.ts";
import { GuestReplayResults } from "./guest-results.tsx";
import { RESEARCH_COPY, researchNoteKind } from "./research-copy.ts";
import styles from "./sohbet.module.css";
import { HideWhileLive, TurnReady } from "./turn-progress.tsx";

/** Cevaplanmış yumuşak soru mesajının sonuçları: bu oturumda hiç gösterilmediyse çizilmez. */
function SoftGate({
  state,
  conversationId,
  seq,
  children,
}: {
  state: "pending" | "superseded" | null;
  conversationId: string;
  seq: number;
  children: ReactNode;
}) {
  if (state !== "superseded") return <>{children}</>;
  return (
    <SoftSupersededGate conversationId={conversationId} seq={seq}>
      {children}
    </SoftSupersededGate>
  );
}

/** Karar 0348: metin akar; ürün iskeleti ve sekme metinden önce gösterilmez. */
function ResultsFallback({
  uxV2 = false,
  intro,
  guidance = [],
}: {
  uxV2?: boolean;
  /** Giriş metni aramayı beklemez (karar 0306). */
  intro: ReactNode;
  guidance?: readonly string[];
}) {
  return (
    <div className={styles.results} aria-busy="true">
      {uxV2 ? (
        <p className={styles.summary} aria-hidden="true">
          &nbsp;
        </p>
      ) : null}
      {intro}
      <GuidanceText texts={guidance} />
      <ChatPendingRow label={CHAT_COPY.resultsLoading} />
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
        // Karar 0348: hiç metin yayımlanamadan başarısız olan koşuda katalog araması, araştırmanın
        // tamamlanamadığı söylenerek gösterilir.
        const noteKind = run ? researchNoteKind(run) : "none";
        const catalogInstead = run?.status === "failed" && run.texts.length === 0;
        const answering = run !== undefined && run.status !== "skipped" && !catalogInstead;
        // Karar 0300: bekleyen netleştirme sorusu mobilde panelde gösterilir (kopyası gizlenebilir).
        const pendingQuestion = message.kind === "clarify" && message.seq === lastSeq && !run;
        // Karar 0308 (yumuşak soru): soru bekliyorsa yalnız giriş metni + panel; sonuçlar çizilmez
        // (veritabanından silinmez). Cevaptan sonra bu oturumda hiç gösterilmemiş sonuçlar çıkmaz.
        const softState = softQuestionState(message, lastSeq);
        const softPending = softState === "pending" && !run;
        const questionHere = !run && hasPendingQuestion(message, lastSeq);
        // Kopyalama: tamamlanmış metinler. Güncel arama bloğunda düğme değerlendirme satırındadır.
        const completed = run === undefined || run.status === "done" || run.status === "skipped";
        // Arama bloğu giriş metnini, değerlendirmeyi ve kopyalamayı kendi sırasıyla çizer (karar 0306).
        const searchBlock = intent !== null && !answering && !softPending;
        const guidance = message.role === "assistant" ? (message.guidance ?? []) : [];
        const content = (
          <div data-copy-source="">
            <ChatMarkdown text={message.content} />
          </div>
        );
        /** Bu aramanın sonuç bloğu; `lead`: araştırmanın yerine ya da yanında çizilirken açıklaması. */
        const results = (intro: ReactNode, lead: boolean, introWhenWeb?: ReactNode) => {
          if (!intent) return null;
          const known = lead ? [] : guidance;
          return (
            <SoftGate state={softState} conversationId={conversationId} seq={message.seq}>
              {/* `key` yok: sekme değişirken eski blok ekranda kalır, değerlendirme kaybolmaz. */}
              <Suspense
                fallback={
                  <HideWhileLive seq={message.seq}>
                    <ResultsFallback uxV2={uxV2} intro={intro} guidance={known} />
                  </HideWhileLive>
                }
              >
                <ChatResults
                  intent={intent}
                  imageTurn={isImageTurn(messages.filter((m) => m.seq < message.seq))}
                  suggestions={message.kind === "search" ? message.suggestions : undefined}
                  headingId={resultsId}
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
                  timelineEnabled={timelineEnabled && latest && !lead}
                  userQuery={questionBefore(messages, message.seq)}
                  earlierQueries={questionsEarlier(messages, message.seq)}
                  intro={intro}
                  introWhenWeb={introWhenWeb}
                  guidance={known}
                />
                <TurnReady seq={message.seq} />
              </Suspense>
            </SoftGate>
          );
        };
        const note = (text: string) => <ChatMarkdown text={text} />;
        return (
          <li
            key={message.id}
            className={`${styles.row} ${styles.rowAssistant}`}
            data-message=""
            {...(pendingQuestion ? { "data-pending-question": "" } : {})}
          >
            <VisuallyHidden as="span">{CHAT_COPY.assistantLabel}: </VisuallyHidden>
            <ChatAssistantBody seq={message.seq}>
              {/* Eski koşularda mesaj metni yorumlayıcınındı; yenilerde araştırmanın cevabı. */}
              {(answering && !run.reply) || searchBlock ? null : content}
              {searchBlock ? null : <TurnReady seq={message.seq} />}
              {/* Karar 0308: kaydedilmiş genel bilgi giriş metninin devamıdır (sabit başlık yok). Arama
                  bloğunda sonuçlarla birlikte (giriş metninden hemen sonra) çizilir. */}
              {!searchBlock && !(answering && !run.reply) ? (
                <GuidanceText texts={guidance} />
              ) : null}
              {softPending ? (
                <SoftHiddenMark conversationId={conversationId} seq={message.seq} />
              ) : null}
              {/* Soru paneli bekleyen mesajın hemen altında (geniş ekran); mobilde dock. */}
              {questionHere ? <ChatInlineQuestion seq={message.seq} /> : null}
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
              {run ? (
                <ChatResearch
                  run={run}
                  conversationId={conversationId}
                  standalone={message.kind === "notice"}
                  instead={results(note(RESEARCH_COPY.unlisted), true)}
                />
              ) : null}
              {message.kind === "notice" && message.guestSearch ? (
                <Suspense fallback={null}>
                  <GuestReplayResults search={message.guestSearch} headingId={resultsId} />
                </Suspense>
              ) : null}
              {completed && !pendingQuestion && !softPending && !searchBlock ? (
                <ChatCopyButton />
              ) : null}
              {searchBlock
                ? catalogInstead && noteKind === "started"
                  ? results(
                      note(RESEARCH_COPY.catalogInstead),
                      true,
                      note(RESEARCH_COPY.catalogInsteadWithWeb),
                    )
                  : catalogInstead && noteKind === "budget"
                    ? results(note(RESEARCH_COPY.failures.budget ?? ""), true)
                    : results(content, false)
                : null}
              {message.kind === "notice" && message.live ? (
                <Suspense fallback={null}>
                  <ChatLiveFollow live={message.live} conversationId={conversationId} />
                  <ChatLiveResults
                    live={message.live}
                    conversationId={conversationId}
                    headingId={`${resultsId}-live`}
                  />
                </Suspense>
              ) : null}
              {/* Karar 0355: araştırma sürerken kartlar beklenir (önce metin, sonra ürünler). */}
              {message.kind === "notice" &&
              message.link &&
              run?.status !== "queued" &&
              run?.status !== "running" ? (
                <ChatLinkResults
                  researched={(run?.texts.length ?? 0) > 0}
                  link={message.link}
                  conversationId={conversationId}
                  messageSeq={message.seq}
                  headingId={resultsId}
                  archived={message.seq !== latestLinkSeq}
                />
              ) : null}
            </ChatAssistantBody>
          </li>
        );
      })}
    </ol>
  );
}
