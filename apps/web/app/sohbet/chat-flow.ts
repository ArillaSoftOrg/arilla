/**
 * Sohbet akışı yardımcıları: saf fonksiyonlar, DOM yok (karar 0308 yumuşak soru sunumu).
 *
 * Yumuşak soru: arama sonuçla birlikte koşar ve soru aynı asistan mesajında kalıcı olarak durur
 * (`payload.question`). Sunum kuralı: soru bekliyorsa mesajda yalnız giriş metni ve soru paneli görünür;
 * sonuçlar çizilmez (veritabanından silinmez). Cevap/atlama yeni bir tur üretir.
 */

/** Akış için gereken en küçük mesaj biçimi. */
export interface FlowMessage {
  role: string;
  kind?: string;
  seq: number;
  question?: unknown;
}

/** Soru taşıyan arama mesajı mı (yumuşak soru)? */
export function carriesSoftQuestion(message: FlowMessage): boolean {
  return (
    message.role === "assistant" &&
    message.kind === "search" &&
    message.question !== undefined &&
    message.question !== null
  );
}

/**
 * - `pending`: soru hâlâ bu mesajda bekliyor (mesaj konuşmanın sonu); sonuçlar gizlenir.
 * - `superseded`: soru bu mesajdan sonra cevaplandı ya da yeni mesaj geldi.
 * - `null`: yumuşak soru yok.
 */
export function softQuestionState(
  message: FlowMessage,
  lastSeq: number,
): "pending" | "superseded" | null {
  if (!carriesSoftQuestion(message)) return null;
  return message.seq === lastSeq ? "pending" : "superseded";
}

/** Bekleyen herhangi bir soru (engelleyici ya da yumuşak) bu mesajda mı? */
export function hasPendingQuestion(message: FlowMessage, lastSeq: number): boolean {
  if (message.role !== "assistant" || message.seq !== lastSeq) return false;
  return message.kind === "clarify" || carriesSoftQuestion(message);
}

// ---------------------------------------------------------------------------
// Gizlenen yumuşak soru sonuçları (oturum içi, ilerletici iyileştirme)
// ---------------------------------------------------------------------------

/**
 * Mesaj kaydında "sonuçlar kullanıcıya gösterildi mi" bilgisi YOKTUR (zaman damgası görünüme
 * taşınmaz). Bu yüzden eski kayıtlar körlemesine gizlenmez: yalnız bu tarayıcı oturumunda soru
 * bekleyirken sonuçları gizlenen mesajlar işaretlenir; cevaptan sonra da gizli kalır. Akış buna
 * bağlı değildir: işaret yoksa mevcut davranış (küçültülmüş sonuçlar) korunur.
 */
export const HIDDEN_SOFT_KEY_PREFIX = "arilla:soft-hidden:";
/** Bir konuşmada tutulan en fazla işaret. */
export const HIDDEN_SOFT_MAX = 50;

export function hiddenSoftKey(conversationId: string): string {
  return `${HIDDEN_SOFT_KEY_PREFIX}${conversationId}`;
}

/** Saklanan metinden geçerli `seq` listesi; bozuk veri boş sayılır. */
export function parseHiddenSoft(raw: string | null): number[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value.filter((n): n is number => Number.isInteger(n) && n >= 0).slice(-HIDDEN_SOFT_MAX);
  } catch {
    return [];
  }
}

/** `seq` listeye eklenmiş yeni liste (tekrarsız, sınırlı). */
export function addHiddenSoft(current: readonly number[], seq: number): number[] {
  if (current.includes(seq)) return [...current];
  return [...current, seq].slice(-HIDDEN_SOFT_MAX);
}
