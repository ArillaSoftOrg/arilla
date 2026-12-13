"use client";

import type { FollowUp } from "@arilla/core";
import { ArrowRightIcon } from "@arilla/ui";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { trackEvent } from "../lib/track-event.ts";
import { sendChatActionAction } from "./actions.ts";
import { CHAT_COPY } from "./chat-copy.ts";
import { type ChatActionTarget, newRequestKey, noteFor } from "./chat-intent-controls.tsx";
import { dedupeFollowUps } from "./chat-mobile.ts";
import { useChatProductTools } from "./chat-product-context.tsx";
import type { ChatToolProduct } from "./chat-product-model.ts";
import styles from "./sohbet.module.css";

/**
 * Deterministik takip önerileri (plan F3, karar 0246). Tıklama modele GİTMEZ: niyeti değiştiren
 * öneri yapılandırılmış aksiyon olarak gönderilir (sunucu yeniden doğrular), karşılaştırma ise
 * mevcut paneli açar. Etiketler `docs/copy.md` `chat.followup_*`.
 */
export function ChatFollowUps({
  followUps,
  target,
  compareProducts,
}: {
  followUps: readonly FollowUp[];
  /** Güncel turun aksiyon hedefi; yoksa hiçbir şey çizilmez. */
  target: ChatActionTarget | null;
  /** Karşılaştırma önerisinin ürünleri (aynı snapshot'tan). */
  compareProducts: readonly ChatToolProduct[];
}) {
  const router = useRouter();
  const tools = useChatProductTools();
  const [pending, startTransition] = useTransition();
  const [note, setNote] = useState<string | null>(null);
  const keys = useRef(new Map<string, string>());

  function click(followUp: FollowUp) {
    trackEvent("chat_action_click", { interaction_type: followUp.action.kind });
    if (followUp.action.kind === "compare") {
      tools?.compare(compareProducts);
      return;
    }
    if (!target) return;
    const requestKey = keys.current.get(followUp.label) ?? newRequestKey();
    keys.current.set(followUp.label, requestKey);
    setNote(null);
    startTransition(async () => {
      const { status } = await sendChatActionAction(
        target.conversationId,
        {
          action: followUp.action,
          label: followUp.label,
          source: "deterministic",
          sourceTurnId: target.turnId,
          stateVersion: target.stateVersion,
        },
        requestKey,
      );
      const message = noteFor(status);
      if (message) setNote(message);
      else router.refresh();
    });
  }

  const visible = dedupeFollowUps(
    followUps.filter((f) => f.action.kind !== "compare" || tools !== null),
  );
  if (visible.length === 0) return null;
  return (
    <div className={styles.followUps}>
      {visible.length > 0 ? (
        <>
          <p className={styles.followUpsHeading}>{CHAT_COPY.followUpsHeading}</p>
          <ul className={styles.followUpList} aria-label={CHAT_COPY.followUpsLabel}>
            {visible.map((followUp) => (
              <li key={followUp.label}>
                <button
                  type="button"
                  className={styles.followUpChip}
                  disabled={pending || (tools?.busy ?? false)}
                  onClick={() => click(followUp)}
                >
                  <span>{followUp.label}</span>
                  <ArrowRightIcon size={16} />
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {note ? (
        <p className={styles.resultsNote} role="status">
          {note}
        </p>
      ) : null}
    </div>
  );
}
