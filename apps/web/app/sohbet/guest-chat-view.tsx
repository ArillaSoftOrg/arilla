import type { ClarificationInput, ClarificationQuestion, QueryObject } from "@arilla/core";
import {
  compileQuery,
  createPostgresSearchProvider,
  createSeedAliasSource,
  DEFAULT_CLARIFICATION_REGISTRY,
  decodeInputs,
  encodeInput,
  findDomain,
  loadLexicon,
  replayConversation,
  resolveQuery,
  searchWithFallback,
  stripConversationalSearchFillers,
} from "@arilla/core";
import { getDatabase } from "@arilla/db";
import { Suspense } from "react";
import { homeGuestHref } from "../home-chat-mode.ts";
import { SearchWallGateClient } from "../lib/search/search-wall-gate-client.tsx";
import { startConversationAction } from "./actions.ts";
import { CHAT_COPY } from "./chat-copy.ts";
import { ChatResultGrid } from "./chat-results.tsx";
import { ChatPendingRow, ChatUserRow } from "./chat-shell-parts.tsx";
import { GuestComposer } from "./misafir/guest-composer-client.tsx";
import styles from "./sohbet.module.css";

const GUEST_RESULT_LIMIT = 6;

function guestHref(query: string, steps: readonly ClarificationInput[]): string {
  return homeGuestHref(query, steps.map(encodeInput));
}

function answerLabel(questionId: string, optionId: string): string | null {
  for (const domain of DEFAULT_CLARIFICATION_REGISTRY.domains) {
    const option = domain.facets
      .find((facet) => facet.id === questionId)
      ?.options.find((candidate) => candidate.id === optionId);
    if (option) return option.label;
  }
  return null;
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
  const db = getDatabase();
  const result = await searchWithFallback(
    createPostgresSearchProvider(db),
    { parsed: { ...parsed, sort: "balanced" }, sort: "balanced", page: 1, pageSize: 6 },
    { aliases: createSeedAliasSource() },
  );
  const items = result.items.slice(0, GUEST_RESULT_LIMIT);
  const headingId = "misafir-sonuclari";

  return (
    <>
      <div className={`${styles.row} ${styles.rowAssistant}`}>
        <div className={styles.assistantBody}>
          <p className={`${styles.bubble} ${styles.bubbleAssistant}`}>
            {items.length > 0
              ? "İsteğine uygun seçenekleri buldum."
              : "Bu tarifle birebir eşleşme bulamadım; birlikte biraz daha netleştirebiliriz."}
          </p>
          {items.length > 0 ? (
            <section className={styles.results} aria-labelledby={headingId}>
              <h2 id={headingId} className={styles.resultsHeading}>
                Sana uygun seçenekler
              </h2>
              <ChatResultGrid items={items} labelledBy={headingId} />
            </section>
          ) : null}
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
  const lexicon = await loadLexicon(db);
  const { decision } = replayConversation([{ type: "text", text: query }, ...steps], {
    registry: DEFAULT_CLARIFICATION_REGISTRY,
    lexicon,
  });

  if (signedIn) {
    const data = new FormData();
    const compiled = compileQuery(decision.state, DEFAULT_CLARIFICATION_REGISTRY);
    data.set("q", compiled.unparsed || query);
    await startConversationAction(data);
  }

  const answerRows = steps.flatMap((step) => {
    if (step.type === "answer") {
      const label = answerLabel(step.questionId, step.optionId);
      return label ? [{ key: encodeInput(step), text: label }] : [];
    }
    if (step.type === "skip") return [{ key: encodeInput(step), text: "Fark etmez" }];
    if (step.type === "text") return [{ key: encodeInput(step), text: step.text }];
    return [];
  });

  let parsed: QueryObject | null = null;
  if (decision.action === "search") {
    const domain = findDomain(DEFAULT_CLARIFICATION_REGISTRY, decision.state.domainId);
    if (domain) {
      parsed = compileQuery(decision.state, DEFAULT_CLARIFICATION_REGISTRY);
    } else {
      const catalogQuery = stripConversationalSearchFillers(query) || query;
      ({ parsed } = await resolveQuery(db, catalogQuery));
    }
  }

  return (
    <div className={styles.chat}>
      <ol className={styles.thread} aria-label={CHAT_COPY.threadLabel}>
        <ChatUserRow text={query} />
        {answerRows.map((answer) => (
          <ChatUserRow key={answer.key} text={answer.text} />
        ))}
      </ol>
      {decision.action === "clarify" ? (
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
        locked={decision.action !== "clarify"}
      />
    </div>
  );
}
