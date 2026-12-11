"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ChatPendingRow } from "./chat-shell-parts.tsx";
import { addressed, RESEARCH_COPY } from "./research-copy.ts";
import { ResearchSteps } from "./research-steps.tsx";
import styles from "./sohbet.module.css";

interface ResearchEventView {
  seq: number;
  kind: string;
  payload: Record<string, unknown>;
}

const POLL_MS = 1200;
const RETRY_MS = 4000;
/** Bu kadar ardışık hata: kullanıcıya bağlantı sorunu söylenir, yoklama sürer. */
const OFFLINE_AFTER = 3;
/** Motorun kesin sınırı 45 sn; kuyruk ömrü 10 dakikadır. */
const GIVE_UP_MS = 10 * 60_000;

/** Süren araştırmanın canlı adımları; bitince sayfa tazelenir ve rapor sunucuda çizilir. */
export function ResearchLive({
  conversationId,
  seq,
  name,
}: {
  conversationId: string;
  seq: number;
  name: string | null;
}) {
  const router = useRouter();
  const [events, setEvents] = useState<ResearchEventView[]>([]);
  const [failures, setFailures] = useState(0);
  const [gaveUp, setGaveUp] = useState(false);
  const url = `/api/sohbet/${conversationId}/arastirma?seq=${seq}`;

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const started = Date.now();
    const poll = async () => {
      let ok = false;
      try {
        const response = await fetch(url, { cache: "no-store" });
        // Oturum bitti ya da sohbet silindi: sayfa kendi durumunu göstersin.
        if (response.status === 401 || response.status === 404) {
          router.refresh();
          return;
        }
        if (response.ok) {
          const body = (await response.json()) as { status: string; events: ResearchEventView[] };
          if (stopped) return;
          ok = true;
          setEvents(body.events);
          if (body.status !== "queued" && body.status !== "running") {
            router.refresh();
            return;
          }
        }
      } catch {
        // Ağ hatası: aşağıda daha seyrek yeniden denenir.
      }
      if (stopped) return;
      setFailures((count) => (ok ? 0 : count + 1));
      if (Date.now() - started < GIVE_UP_MS) timer = setTimeout(poll, ok ? POLL_MS : RETRY_MS);
      else setGaveUp(true);
    };
    void poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [url, router]);

  if (gaveUp) return <p className={styles.resultsNote}>{RESEARCH_COPY.failed}</p>;

  const stop = async () => {
    await fetch(url, { method: "DELETE" }).catch(() => null);
    router.refresh();
  };
  const plan = events.find((event) => event.kind === "plan");
  const intro = typeof plan?.payload.intro === "string" ? plan.payload.intro : "";
  const criteria = Array.isArray(plan?.payload.criteria) ? plan.payload.criteria.join(", ") : "";
  const value = (v: unknown) => (typeof v === "string" ? v : "");
  const queries = events.flatMap((e) => (e.kind === "query" ? [value(e.payload.query)] : []));
  const sources = events.flatMap((e) =>
    e.kind === "source_read"
      ? [
          {
            domain: value(e.payload.domain),
            title: value(e.payload.title),
            tier: value(e.payload.tier),
          },
        ]
      : [],
  );
  const stage = events.some((e) => e.kind === "verify")
    ? RESEARCH_COPY.checking
    : events.some((e) => e.kind === "compare")
      ? RESEARCH_COPY.comparing
      : RESEARCH_COPY.working;
  return (
    <div className={styles.research}>
      {intro ? (
        <p className={styles.researchLead}>{addressed(name, RESEARCH_COPY.researching(intro))}</p>
      ) : (
        <ChatPendingRow label={RESEARCH_COPY.starting} />
      )}
      {criteria ? <p className={styles.resultsNote}>{RESEARCH_COPY.criteria(criteria)}</p> : null}
      <ResearchSteps queries={queries} sources={sources} />
      {intro ? <ChatPendingRow label={stage} /> : null}
      {failures >= OFFLINE_AFTER ? (
        <p className={styles.resultsNote} role="status">
          {RESEARCH_COPY.offline}
        </p>
      ) : null}
      <button type="button" className={styles.researchStop} onClick={() => void stop()}>
        {RESEARCH_COPY.stop}
      </button>
    </div>
  );
}
