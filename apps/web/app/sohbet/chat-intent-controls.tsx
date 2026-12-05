"use client";

import type { IntentChip, SearchIntent } from "@arilla/core";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { type ChatActionStatus, sendChatActionAction } from "./actions.ts";
import { CHAT_COPY } from "./chat-copy.ts";
import { useChatProductTools } from "./chat-product-context.tsx";
import { chatFilterDraft, chatFilterMessage } from "./chat-product-model.ts";
import styles from "./chat-product-tools.module.css";
import chatStyles from "./sohbet.module.css";

/** Karar 0233 (`CHAT_TURN_V3`): çipin bağlı olduğu güncel tur. Yoksa eski davranış (mesaj hazırla). */
export interface ChatActionTarget {
  conversationId: string;
  turnId: string;
  stateVersion: number;
}

const REMOVABLE = ["brand", "colors", "size", "price"] as const;
type RemovableKey = (typeof REMOVABLE)[number];

export function newRequestKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `k${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

export function noteFor(status: ChatActionStatus): string | null {
  switch (status) {
    case "applied":
      return null;
    case "busy":
      return CHAT_COPY.actionBusy;
    case "rate_limited":
      return CHAT_COPY.restoreRateLimited;
    case "conversation_full":
      return CHAT_COPY.restoreFull;
    case "stale":
      return CHAT_COPY.actionStale;
    default:
      return CHAT_COPY.actionFailed;
  }
}

/**
 * Yapılandırılmış aksiyon gönderen çipler (karar 0233). Ayrı bileşen: yalnızca aksiyon hedefi
 * varken çizilir, böylece router'sız çizimler (tanıtım sayfası) eski yolu kullanmaya devam eder.
 */
function ActionChips({
  chips,
  target,
  disabled,
}: {
  chips: readonly IntentChip[];
  target: ChatActionTarget;
  disabled: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [note, setNote] = useState<string | null>(null);
  // Anahtar çip başına sabit: çift tıklama aynı isteği tekrarlar, sunucu ikinci turu açmaz.
  const keys = useRef(new Map<string, string>());

  function send(chip: IntentChip, key: RemovableKey) {
    const requestKey = keys.current.get(chip.key) ?? newRequestKey();
    keys.current.set(chip.key, requestKey);
    const envelope = {
      action: { kind: "remove_filter", field: key },
      label: CHAT_COPY.removeFilterLabel(chip.label),
      source: "deterministic",
      sourceTurnId: target.turnId,
      stateVersion: target.stateVersion,
    };
    setNote(null);
    startTransition(async () => {
      const { status } = await sendChatActionAction(target.conversationId, envelope, requestKey);
      const message = noteFor(status);
      if (message) setNote(message);
      else router.refresh();
    });
  }

  return (
    <>
      <ul className={chatStyles.chips} aria-label={CHAT_COPY.usedInSearch}>
        {chips.map((chip) => {
          const key = (REMOVABLE as readonly string[]).includes(chip.key)
            ? (chip.key as RemovableKey)
            : null;
          return (
            <li key={chip.key} className={chatStyles.chip}>
              {chip.label}
              {key ? (
                <button
                  type="button"
                  className={styles.removeChip}
                  aria-label={CHAT_COPY.removeFilterLabel(chip.label)}
                  disabled={disabled || pending}
                  onClick={() => send(chip, key)}
                >
                  ×
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>
      {note ? (
        <p className={chatStyles.resultsNote} role="status">
          {note}
        </p>
      ) : null}
    </>
  );
}

export function ChatIntentControls({
  intent,
  chips,
  actionTarget,
}: {
  intent: SearchIntent;
  chips: readonly IntentChip[];
  actionTarget?: ChatActionTarget | null;
}) {
  const tools = useChatProductTools();
  function remove(key: string) {
    const draft = chatFilterDraft(intent);
    if (key === "price") {
      draft.priceMin = "";
      draft.priceMax = "";
    } else if (key === "brand" || key === "colors" || key === "size") draft[key] = "";
    const message = chatFilterMessage(intent, draft);
    if (message) tools?.prepareMessage(message);
  }
  return (
    <div>
      {actionTarget ? (
        <ActionChips chips={chips} target={actionTarget} disabled={tools?.busy ?? false} />
      ) : (
        <ul className={chatStyles.chips} aria-label="Aramada kullanılanlar">
          {chips.map((chip) => (
            <li key={chip.key} className={chatStyles.chip}>
              {chip.label}
              {tools && ["brand", "colors", "size", "price"].includes(chip.key) ? (
                <button
                  type="button"
                  className={styles.removeChip}
                  aria-label={`${chip.label} tercihini kaldırmak için mesaj hazırla`}
                  disabled={tools.busy}
                  onClick={() => remove(chip.key)}
                >
                  ×
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {tools ? (
        <button
          type="button"
          className={styles.editFilters}
          disabled={tools.busy}
          onClick={() => tools.openPanel({ kind: "filters", intent })}
        >
          Filtreleri düzenle
        </button>
      ) : null}
    </div>
  );
}
