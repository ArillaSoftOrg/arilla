import type { Timeline } from "@arilla/core/research-timeline";
import { VisuallyHidden } from "@arilla/ui";
import type { ReactNode } from "react";
import { stateWord, stepLabel, TIMELINE_COPY, timelineSummary } from "./research-timeline-copy.ts";
import styles from "./sohbet.module.css";

/**
 * Dikey, kompakt araştırma çizelgesi (`CHAT_RESEARCH_TIMELINE`). Sunucu ve istemci bileşenlerinde aynı çıktı;
 * kancı/durumu yoktur (toplanan olaylardan hesaplanmış `Timeline` alır). Çalışırken açık; bittiğinde yerel
 * `<details>` ile daraltılır (JS'siz, klavye/ekran okuyucu uyumlu). Hata/kesinti açık kalır.
 * Hareket yalnız aktif işaretteki yumuşak nabızdır ve `prefers-reduced-motion`da kapalıdır; yapay bekleme yok.
 */
export function ResearchTimeline({
  timeline,
  summary,
}: {
  timeline: Timeline;
  /** Tamamlanmış turda özet satırının yerine geçer (mobil "N ürün", karar 0300). */
  summary?: ReactNode;
}) {
  if (timeline.steps.length === 0) return null;
  const running = timeline.status === "running" || timeline.status === "waiting";
  const active = timeline.steps.find((s) => s.state === "active");
  const list = (
    <ol className={styles.timelineList}>
      {timeline.steps.map((step) => (
        <li
          key={step.key}
          className={styles.timelineItem}
          data-state={step.state}
          aria-current={step.state === "active" ? "step" : undefined}
        >
          <span className={styles.timelineMark} aria-hidden="true" />
          <span className={styles.timelineText}>{stepLabel(step)}</span>
          <VisuallyHidden>{`, ${stateWord(step.state)}`}</VisuallyHidden>
        </li>
      ))}
    </ol>
  );
  if (running) {
    return (
      <section className={styles.timeline} aria-label={TIMELINE_COPY.region} aria-busy="true">
        {/* Yalnız aktif adım duyurulur (sakin, tek canlı bölge). */}
        <VisuallyHidden as="p" role="status">
          {active ? stepLabel(active) : ""}
        </VisuallyHidden>
        {list}
      </section>
    );
  }
  const open = timeline.status === "failed" || timeline.status === "interrupted";
  return (
    <section className={styles.timeline} aria-label={TIMELINE_COPY.region}>
      <details className={styles.timelineDetails} open={open}>
        <summary className={styles.timelineSummary}>
          {summary && !open ? (
            <>
              <span className={styles.wideText}>{timelineSummary(timeline)}</span>
              <span className={styles.mobileText}>{summary}</span>
            </>
          ) : (
            timelineSummary(timeline)
          )}
        </summary>
        {list}
      </details>
    </section>
  );
}
