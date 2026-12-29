"use client";

import type { AdvisorView } from "@arilla/core";
import { ArrowRightIcon } from "@arilla/ui";
import { CHAT_COPY } from "./chat-copy.ts";
import { GuidanceText, withoutShown } from "./chat-guidance.tsx";
import { ChatMarkdown } from "./chat-markdown.tsx";
import styles from "./sohbet.module.css";

/**
 * Danışman değerlendirmesi (karar 0302, 0348): cevabın parçasıdır, sunucuda hazır olarak gelir ve
 * ürün kartlarından önce çizilir. Sonradan eklenmez, istemciden yoklanmaz.
 */

/** Önerilen devam mesajını sohbet kutusunun gönderme akışına iletir (model çağrısı mesajla başlar). */
function suggest(text: string) {
  window.dispatchEvent(new CustomEvent("sohbet:suggest", { detail: { text } }));
}

/** Özet, farklar ve genel tavsiye. */
export function AdvisorEvaluation({
  advisor,
  shownGuidance = [],
}: {
  advisor: AdvisorView | null;
  shownGuidance?: readonly string[];
}) {
  const guidance = withoutShown(advisor?.guidance ?? [], shownGuidance);
  if (
    !advisor ||
    (!advisor.summary && advisor.notes.length === 0 && !advisor.advice && guidance.length === 0)
  ) {
    return null;
  }
  return (
    <section className={styles.advisor} aria-label={CHAT_COPY.analysisLabel} data-copy-source="">
      <GuidanceText texts={guidance} />
      {advisor.summary ? <ChatMarkdown text={advisor.summary} /> : null}
      {advisor.notes.map((note) => (
        <ChatMarkdown key={note} text={note} />
      ))}
      {advisor.advice ? <ChatMarkdown text={advisor.advice} /> : null}
    </section>
  );
}

const fold = (text: string) => text.toLocaleLowerCase("tr-TR").replace(/[^\p{L}\p{N}]+/gu, "");

/** Danışmanın devam önerileri (sonuçların altında); katalog önerileriyle aynı metin tekrarlanmaz. */
export function AdvisorFollowUps({
  advisor,
  exclude,
}: {
  advisor: AdvisorView | null;
  exclude: readonly string[];
}) {
  const taken = new Set(exclude.map(fold));
  const texts = (advisor?.followUps ?? []).filter((text) => !taken.has(fold(text)));
  return <SuggestionChips texts={texts} label={CHAT_COPY.advisorFollowUpsLabel} />;
}

/** Metin önerisi çipleri: tıklama metni mesaj kutusuna koyar, göndermez (model çağrısı yok). */
export function SuggestionChips({
  texts,
  label = CHAT_COPY.followUpsLabel,
}: {
  texts: readonly string[];
  label?: string;
}) {
  if (texts.length === 0) return null;
  return (
    <ul className={styles.followUpList} aria-label={label}>
      {texts.map((text) => (
        <li key={text}>
          <button type="button" className={styles.followUpChip} onClick={() => suggest(text)}>
            <span>{text}</span>
            <ArrowRightIcon size={16} />
          </button>
        </li>
      ))}
    </ul>
  );
}
