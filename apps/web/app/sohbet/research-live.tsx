"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ChatPendingRow } from "./chat-shell-parts.tsx";
import {
  addressed,
  RESEARCH_COPY,
  type ResearchEventView,
  researchTimeline,
} from "./research-copy.ts";
import { ResearchTimeline } from "./research-timeline.tsx";
import styles from "./sohbet.module.css";

const POLL_MS = 1200;
/** Motorun kesin sınırı 45 sn; iki katından sonra yoklama bırakılır. */
const GIVE_UP_MS = 120_000;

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
  const [gaveUp, setGaveUp] = useState(false);

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const started = Date.now();
    const poll = async () => {
      try {
        const response = await fetch(`/api/sohbet/${conversationId}/arastirma?seq=${seq}`, {
          cache: "no-store",
        });
        if (response.ok) {
          const body = (await response.json()) as { status: string; events: ResearchEventView[] };
          if (stopped) return;
          setEvents(body.events);
          if (body.status !== "queued" && body.status !== "running") {
            router.refresh();
            return;
          }
        }
      } catch {
        // Geçici ağ hatası: sonraki yoklama sürer.
      }
      if (stopped) return;
      if (Date.now() - started < GIVE_UP_MS) timer = setTimeout(poll, POLL_MS);
      else setGaveUp(true);
    };
    void poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [conversationId, seq, router]);

  if (gaveUp) return <p className={styles.resultsNote}>{RESEARCH_COPY.failed}</p>;

  const plan = events.find((event) => event.kind === "plan");
  const intro = typeof plan?.payload.intro === "string" ? plan.payload.intro : "";
  return (
    <div className={styles.research}>
      {intro ? (
        <p className={styles.researchLead}>{addressed(name, RESEARCH_COPY.researching(intro))}</p>
      ) : (
        <ChatPendingRow label={RESEARCH_COPY.starting} />
      )}
      <ResearchTimeline timeline={researchTimeline(events)} />
    </div>
  );
}
