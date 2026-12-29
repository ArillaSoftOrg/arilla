import { CHAT_ERROR_COPY, type ChatErrorKind } from "./chat-copy.ts";

/** `send`: mesaj kaydedilemedi. `reply`: mesaj kayıtlı, yanıt alınamadı. */
export type ChatErrorStage = "send" | "reply";
export type ChatRetryPlan = "resend" | "regenerate" | "check" | "refresh";

/** Hata kartındaki birincil düğmenin işi; `null` = düğme gösterilmez. */
export function chatRetryPlan(
  kind: ChatErrorKind,
  stage: ChatErrorStage,
  hasCause: boolean,
): ChatRetryPlan | null {
  // `unavailable` kalıcıdır; sunucu neden bildirdiyse (ör. veritabanı) geçici olabilir.
  if (!CHAT_ERROR_COPY[kind].retry && !(kind === "unavailable" && hasCause)) return null;
  if (kind === "invalid_option") return "refresh";
  if (kind === "busy") return "check";
  return stage === "send" ? "resend" : "regenerate";
}
