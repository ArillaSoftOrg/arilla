"use client";

import type { AdvisorView } from "@arilla/core";
import { ArrowRightIcon } from "@arilla/ui";
import Link from "next/link";
import { useEffect, useState } from "react";
import { loadChatAnalysisAction } from "./actions.ts";
import { CHAT_COPY } from "./chat-copy.ts";
import { ChatMarkdown } from "./chat-markdown.tsx";
import styles from "./sohbet.module.css";

const POLL_MS = 1_500;
/** Model çağrısı sınırı 20 sn; ardından yazma payı. Bu süreden sonra yer tutucu kaybolur. */
const GIVE_UP_MS = 38_000;

const priceText = (value: number, approx: boolean) =>
  `${approx ? "≈ " : ""}${value.toLocaleString("tr-TR")} TL`;

/** Önerilen devam mesajını sohbet kutusunun gönderme akışına iletir (model çağrısı mesajla başlar). */
function suggest(text: string) {
  window.dispatchEvent(new CustomEvent("sohbet:suggest", { detail: { text } }));
}

/**
 * Karar 0302: sonuçlar gösterildikten sonra arka planda üretilen, kanıtlı danışman değerlendirmesi.
 * Ürün ızgarası bunu BEKLEMEZ; yer tutucu sabit yükseklikte olduğundan ızgara kaymaz. Hazır olunca
 * değerlendirme metni, öne çıkan ürünler (sunucu doğrulamalı kimlik ve fiyat), farklar, genel tavsiye ve
 * bağlamsal devam önerileri görünür; başarısız/boş olursa hiçbir şey kalmaz.
 */
export function ChatAnalysisBlock({
  conversationId,
  turnId,
}: {
  conversationId: string;
  turnId: string;
}) {
  const [state, setState] = useState<"waiting" | "ready" | "gone">("waiting");
  const [advisor, setAdvisor] = useState<AdvisorView | null>(null);

  useEffect(() => {
    let stopped = false;
    const started = Date.now();
    async function poll() {
      while (!stopped) {
        const view = await loadChatAnalysisAction(conversationId, turnId).catch(() => null);
        if (stopped) return;
        if (view?.state === "ready") {
          setAdvisor(view.advisor);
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
  if (state === "waiting" || !advisor) {
    return (
      <p className={styles.advisorPending} role="status">
        {CHAT_COPY.analysisPending}
      </p>
    );
  }
  const basis =
    advisor.tier === "title_only" ? CHAT_COPY.advisorBasisTitleOnly : CHAT_COPY.advisorBasisRich;
  return (
    <section className={styles.advisor} aria-label={CHAT_COPY.analysisLabel}>
      {advisor.summary ? <ChatMarkdown text={advisor.summary} /> : null}
      {advisor.picks.length > 0 ? (
        <ul className={styles.advisorPicks} aria-label={CHAT_COPY.advisorPicksLabel}>
          {advisor.picks.map((pick) => (
            <li key={pick.item} className={styles.advisorPick}>
              <span className={styles.advisorLabel}>{pick.label}</span>
              <Link href={`/urun/${pick.slug}`} className={styles.advisorTitle}>
                {pick.title}
              </Link>
              <span className={styles.advisorMeta}>
                {[
                  pick.priceTry !== null ? priceText(pick.priceTry, pick.priceApprox) : null,
                  pick.store,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
              <p className={styles.advisorReason}>{pick.reason}</p>
              {pick.caveat ? <p className={styles.advisorCaveat}>{pick.caveat}</p> : null}
            </li>
          ))}
        </ul>
      ) : null}
      {advisor.notes.length > 0 ? (
        <div className={styles.advisorNotes}>
          {advisor.notes.map((note) => (
            <ChatMarkdown key={note} text={note} />
          ))}
        </div>
      ) : null}
      {advisor.advice ? <ChatMarkdown text={advisor.advice} /> : null}
      <p className={styles.resultsNote}>
        {basis} {CHAT_COPY.advisorScope(advisor.scope)}
      </p>
      {advisor.followUps.length > 0 ? (
        <ul className={styles.followUpList} aria-label={CHAT_COPY.advisorFollowUpsLabel}>
          {advisor.followUps.map((text) => (
            <li key={text}>
              <button type="button" className={styles.followUpChip} onClick={() => suggest(text)}>
                <span>{text}</span>
                <ArrowRightIcon size={16} />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
