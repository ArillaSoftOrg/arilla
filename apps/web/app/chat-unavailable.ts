/**
 * Karar 0299: ana sayfada sohbet açılamayınca kullanıcı sessizce aramaya gönderilmez.
 * Durum adreste taşınır (`/?draft=<mesaj>&sohbet=<neden>`): JS'siz de çalışır, mesaj kutuda
 * kalır, hiçbir arama çalışmaz. Metinler docs/copy.md ile aynıdır.
 */

export const CHAT_UNAVAILABLE_MESSAGES = {
  quota_hour: "Saatlik sohbet mesajı sınırına ulaştın. Mesajın duruyor, biraz sonra tekrar dene.",
  quota_day: "Bugünkü sohbet mesajı sınırına ulaştın. Mesajın duruyor, sınır yarın yenilenir.",
  quota_week: "Bu haftaki sohbet mesajı sınırına ulaştın. Sınır gelecek hafta yenilenir.",
  quota_month: "Bu ayki sohbet mesajı sınırına ulaştın. Sınır gelecek ay yenilenir.",
  unavailable: "Yapay zekâ sohbeti şu anda kullanılamıyor. Mesajın duruyor.",
  session: "Oturumun sona ermiş görünüyor. Giriş yapıp tekrar dener misin? Mesajın duruyor.",
  error: "Sohbet açılamadı. Mesajın duruyor, tekrar dener misin?",
} as const;

export type ChatUnavailableReason = keyof typeof CHAT_UNAVAILABLE_MESSAGES;

export const CHAT_UNAVAILABLE_COPY = {
  retry: "Tekrar dene",
  classicSearch: "Klasik aramayla ara",
} as const;

export interface ChatUnavailableNotice {
  reason: ChatUnavailableReason;
  draft: string;
}

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

export function chatUnavailableHref(message: string, reason: ChatUnavailableReason): string {
  return `/?${new URLSearchParams({ draft: message, sohbet: reason }).toString()}`;
}

export function parseChatUnavailable(
  params: Record<string, string | string[] | undefined>,
): ChatUnavailableNotice | null {
  const reason = first(params.sohbet);
  const draft = (first(params.draft) ?? "").trim().slice(0, 500);
  if (!reason || !draft || !Object.hasOwn(CHAT_UNAVAILABLE_MESSAGES, reason)) return null;
  return { reason: reason as ChatUnavailableReason, draft };
}
