import {
  type ClarificationInput,
  type ClarificationQuestion,
  decodeInputs,
  encodeInput,
  type QueryObject,
} from "@arilla/core";
import { getDatabase } from "@arilla/db";
import { Suspense } from "react";
import { homeGuestHref } from "../home-chat-mode.ts";
import { SearchWallGateClient } from "../lib/search/search-wall-gate-client.tsx";
import { SearchSignal } from "../search-signal.tsx";
import { CHAT_COPY } from "./chat-copy.ts";
import { ChatPendingRow, ChatUserRow } from "./chat-shell-parts.tsx";
import { continueGuestChat } from "./guest-handoff.ts";
import { GuestResultsSection } from "./guest-results.tsx";
import {
  GUEST_FOUND_TEXT,
  guestAnswerRows,
  guestEmptyText,
  resolveGuestSearch,
  searchGuestItems,
} from "./guest-search.ts";
import { GuestComposer } from "./misafir/guest-composer-client.tsx";
import styles from "./sohbet.module.css";

function guestHref(query: string, steps: readonly ClarificationInput[]): string {
  return homeGuestHref(query, steps.map(encodeInput));
}

function GuestQuestion({
  query,
  steps,
  question,
}: {
  query: string;
  steps: readonly ClarificationInput[];
  question: ClarificationQuestion;
}) {
  const answerHref = (optionId: string) =>
    guestHref(query, [...steps, { type: "answer", questionId: question.id, optionId }]);
  const skipHref = guestHref(query, [...steps, { type: "skip", questionId: question.id }]);
  const resultsHref = guestHref(query, [...steps, { type: "show_results" }]);
  return (
    <>
      {/* Telefon (karar 0300): composer'ın hemen üstünde tek kapsayıcı; küçültme JS'siz. */}
      <section className={styles.guestDock} aria-labelledby="misafir-soru-mobil">
        <details open>
          <summary className={styles.guestDockSummary}>
            <h2 id="misafir-soru-mobil">{question.text}</h2>
          </summary>
          <ol className={styles.guestDockOptions}>
            {question.options.map((option) => (
              <li key={option.id}>
                <a href={answerHref(option.id)}>{option.label}</a>
              </li>
            ))}
          </ol>
        </details>
        <div className={styles.guestDockFooter}>
          <a href={resultsHref}>Sonuçları göster</a>
          <a href={skipHref}>{question.skipOption.label}</a>
        </div>
      </section>
      <section
        className={`${styles.question} ${styles.wideOnlyBlock}`}
        aria-labelledby="misafir-soru"
      >
        <h2 id="misafir-soru" className={styles.questionTitle}>
          {question.text}
        </h2>
        <ul className={styles.options}>
          {question.options.map((option) => (
            <li key={option.id}>
              <a
                className={styles.option}
                href={guestHref(query, [
                  ...steps,
                  { type: "answer", questionId: question.id, optionId: option.id },
                ])}
              >
                <span className={styles.optionLabel}>{option.label}</span>
              </a>
            </li>
          ))}
        </ul>
        <div className={styles.questionActions}>
          <a
            className={`${styles.secondaryAction} ${styles.skip}`}
            href={guestHref(query, [...steps, { type: "skip", questionId: question.id }])}
          >
            {question.skipOption.label}
          </a>
          <a
            className={styles.secondaryAction}
            href={guestHref(query, [...steps, { type: "show_results" }])}
          >
            Sonuçları göster
          </a>
        </div>
      </section>
    </>
  );
}

async function GuestResults({ parsed, next }: { parsed: QueryObject; next: string }) {
  const items = await searchGuestItems(getDatabase(), parsed);
  return (
    <>
      <div className={`${styles.row} ${styles.rowAssistant}`}>
        <div className={styles.assistantBody}>
          <p className={`${styles.bubble} ${styles.bubbleAssistant}`}>
            {items.length > 0 ? GUEST_FOUND_TEXT : guestEmptyText()}
          </p>
          <GuestResultsSection items={items} headingId="misafir-sonuclari" />
        </div>
      </div>
      <SearchWallGateClient show resultGate next={next} />
    </>
  );
}

/**
 * Dupe-benzeri misafir girisi (karar 0204: ana sayfada, `/?q=&g=1`): kullanici once chat kabugunu ve
 * hazirlanan sonuclari gorur; hesap kapisi sonuc aninda ayni ekranin uzerine gelir.
 * Is mantigi eski `/sohbet/misafir` sayfasindan degismeden tasindi.
 */
export async function GuestChatView({
  query,
  encodedSteps,
  signedIn,
}: {
  query: string;
  encodedSteps: readonly string[];
  signedIn: boolean;
}) {
  const steps = decodeInputs(encodedSteps);
  const db = getDatabase();
  const { decision, parsed, refusal } = await resolveGuestSearch(db, query, steps);
  const answerRows = guestAnswerRows(steps);

  // Karar 0343: giriş yapan kullanıcı gördüğü aramayla sohbete devam eder (model çağrısı yok);
  // gösterilecek sonuç yoksa tam mesajı yapay zekâ sohbetine gider. İkisi de yönlendirir.
  if (signedIn) await continueGuestChat({ query, steps, parsed });

  return (
    <div className={styles.chat}>
      <SearchSignal query={query} />
      <ol className={styles.thread} aria-label={CHAT_COPY.threadLabel}>
        <ChatUserRow text={query} />
        {answerRows.map((answer) => (
          <ChatUserRow key={answer.key} text={answer.text} />
        ))}
      </ol>
      {refusal ? (
        <div className={`${styles.row} ${styles.rowAssistant}`}>
          <div className={styles.assistantBody}>
            <p className={`${styles.bubble} ${styles.bubbleAssistant}`}>{refusal}</p>
          </div>
        </div>
      ) : decision.action === "clarify" ? (
        <GuestQuestion query={query} steps={steps} question={decision.question} />
      ) : parsed ? (
        <Suspense fallback={<ChatPendingRow label={CHAT_COPY.resultsLoading} />}>
          <GuestResults parsed={parsed} next={guestHref(query, steps)} />
        </Suspense>
      ) : null}
      <div className={styles.bottom} aria-hidden="true" />
      <GuestComposer
        query={query}
        steps={steps.map(encodeInput)}
        locked={refusal !== null || decision.action !== "clarify"}
      />
    </div>
  );
}
