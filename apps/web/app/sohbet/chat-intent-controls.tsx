"use client";

import type { SearchIntent } from "@arilla/core";
import type { ChatActionStatus } from "./actions.ts";
import { CHAT_COPY } from "./chat-copy.ts";
import { useChatProductTools } from "./chat-product-context.tsx";
import styles from "./chat-product-tools.module.css";

/** Karar 0233 (`CHAT_TURN_V3`): takip aksiyonlarının bağlı olduğu güncel tur. */
export interface ChatActionTarget {
  conversationId: string;
  turnId: string;
  stateVersion: number;
}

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
 * Karar 0274: aramada kullanılan parametreler kullanıcıya çip olarak gösterilmez (niyet arka planda
 * aynen çalışır); filtreleri değiştirmek isteyen paneli açar.
 */
export function ChatIntentControls({ intent }: { intent: SearchIntent }) {
  const tools = useChatProductTools();
  if (!tools) return null;
  return (
    <div>
      <button
        type="button"
        className={styles.editFilters}
        disabled={tools.busy}
        onClick={() => tools.openPanel({ kind: "filters", intent })}
      >
        Filtreleri düzenle
      </button>
    </div>
  );
}
