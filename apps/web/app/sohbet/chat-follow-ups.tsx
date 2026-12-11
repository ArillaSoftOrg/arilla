"use client";

import type { FollowUp } from "@arilla/core";
import { ArrowRightIcon } from "@arilla/ui";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { trackEvent } from "../lib/track-event.ts";
import { sendChatActionAction } from "./actions.ts";
import { CHAT_COPY } from "./chat-copy.ts";
import { type ChatActionTarget, newRequestKey, noteFor } from "./chat-intent-controls.tsx";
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
  explain = false,
}: {
  followUps: readonly FollowUp[];
  /** Güncel turun aksiyon hedefi; yoksa yalnız (varsa) "Farkları açıkla" çipi çizilir. */
  target: ChatActionTarget | null;
  /** Karşılaştırma önerisinin ürünleri (aynı snapshot'tan). */
  compareProducts: readonly ChatToolProduct[];
  /** Karar 0203: "Farkları açıkla" çipi aynı bölümde, aynı çip tasarımında (karar 0282). */
  explain?: boolean;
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

  const visible = followUps.filter((f) => f.action.kind !== "compare" || tools !== null);
  const showExplain = explain && tools !== null;
  if (visible.length === 0 && !showExplain) return null;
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
      {showExplain ? (
        // Karar 0284: yanıtın en altında, takip önerilerinden SONRA; ortalanmış, sade metin düğmesi.
        // Otomatik gönderim YOK: mesaj kutusunu hazır soruyla doldurur (karar 0203). Sabit/floating değil.
        <div className={styles.explainRow}>
          <button
            type="button"
            className={styles.explainButton}
            disabled={pending || (tools?.busy ?? false)}
            onClick={() => tools?.prepareMessage(CHAT_COPY.explainChipMessage)}
          >
            {CHAT_COPY.explainChip}
          </button>
        </div>
      ) : null}
    </div>
  );
}
