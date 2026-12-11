"use client";

import { useEffect, useState } from "react";
import { loadChatAnalysisAction } from "./actions.ts";
import { CHAT_COPY } from "./chat-copy.ts";
import { ChatMarkdown } from "./chat-markdown.tsx";
import styles from "./sohbet.module.css";

const POLL_MS = 1_500;
const GIVE_UP_MS = 25_000;

/**
 * Plan F4 (karar 0234): sonuçlar gösterildikten sonra arka planda üretilen, doğrulanmış
 * değerlendirme. Ürünler bunu beklemez; hazır olana kadar kısa bir durum satırı, olmazsa hiçbir şey.
 */
export function ChatAnalysisBlock({
  conversationId,
  turnId,
}: {
  conversationId: string;
  turnId: string;
}) {
  const [state, setState] = useState<"waiting" | "ready" | "gone">("waiting");
  const [paragraphs, setParagraphs] = useState<string[]>([]);

  useEffect(() => {
    let stopped = false;
    const started = Date.now();
    async function poll() {
      while (!stopped) {
        const view = await loadChatAnalysisAction(conversationId, turnId).catch(() => null);
        if (stopped) return;
        if (view?.state === "ready") {
          setParagraphs(view.paragraphs);
          setState("ready");
          return;
        }
        if (view?.state === "failed" || Date.now() - started > GIVE_UP_MS) {
          setState("gone");
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, POLL_MS));
      }
    }
    void poll();
    return () => {
      stopped = true;
    };
  }, [conversationId, turnId]);

  if (state === "gone") return null;
  if (state === "waiting") {
    return (
      <p className={styles.resultsNote} role="status">
        {CHAT_COPY.analysisPending}
      </p>
    );
  }
  return (
    <section className={styles.commentary} aria-label={CHAT_COPY.analysisLabel}>
      {paragraphs.map((text) => (
        <ChatMarkdown key={text} text={text} />
      ))}
      <p className={styles.resultsNote}>{CHAT_COPY.analysisBasis}</p>
    </section>
  );
}
