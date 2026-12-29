/**
 * Canlı (SerpApi) kullanım kararı (docs/decisions/0322, Faz C-1). Saf ve deterministik: model, DB, ağ, ortam,
 * saat yok. Kararı Gemini VERMEZ (karar 0275/0310: yorumlayıcıya araç seçtirilmez); katalog yeterliliği ve
 * orkestratörün verdiği durum bilgisi okunur.
 *
 * Bu aşamada HİÇBİR yere bağlı değildir: sohbet akışı çağırmaz, SerpApi etkinleştirilmez. `liveAvailable` Faz B
 * orkestratöründen (bayrak + hukuki onay + plan kapısı + kredi) gelir; burada yeniden hesaplanmaz.
 */
import type { CatalogAdequacy } from "./live-adequacy.ts";

export type LiveTrigger =
  /** Sistem kararı (kullanıcı istemedi). */
  | "auto"
  /** Kullanıcı açıkça istedi ("internette de ara", "başka mağazalarda bak"). */
  | "user_request";

export type LiveDecisionReason =
  | "live_unavailable"
  | "already_requested"
  | "conversation_cap"
  | "catalog_adequate"
  | "catalog_thin"
  | "catalog_unknown"
  | "catalog_inadequate"
  | "user_request";

export interface LiveDecisionInput {
  /**
   * Katalog yeterliliği. Kullanıcı isteğinde (`user_request`) okunmaz, bu yüzden `null` olabilir (sohbet aşama 1:
   * otomatik canlı arama kapalı, yeterlilik hesaplanmaz). `null` iken otomatik kullanım ASLA yapılmaz.
   */
  adequacy: CatalogAdequacy | null;
  trigger: LiveTrigger;
  /** Bayrak, hukuki onay, plan kapısı ve kredi izin veriyor mu (orkestratörden). */
  liveAvailable: boolean;
  /** Aynı `LiveRequestKey` bu sohbette zaten istendi (gereksiz çağrı önleme). */
  requestKeySeen: boolean;
  /** Bu sohbette şimdiye dek yapılan canlı arama sayısı ve sohbet başına üst sınır. */
  conversationLiveCalls: number;
  conversationLiveCap: number;
}

export interface LiveDecision {
  use: boolean;
  reason: LiveDecisionReason;
}

/**
 * Öncelik: erişilemez > aynı istek zaten yapıldı > sohbet tavanı > kullanıcı isteği > otomatik.
 * Otomatik kullanım YALNIZ katalog `inadequate` iken: `thin` (az ama var) ve `adequate` için otomatik çağrı
 * yapılmaz (ücretsiz plan 200 kredi/ay; maliyet bilinci). `unknown` (kesilmiş) katalog yeniden denenir, canlı
 * arama kesintiyi örtmez.
 */
export function decideLiveSearch(input: LiveDecisionInput): LiveDecision {
  if (!input.liveAvailable) return { use: false, reason: "live_unavailable" };
  if (input.requestKeySeen) return { use: false, reason: "already_requested" };
  if (input.conversationLiveCalls >= input.conversationLiveCap) {
    return { use: false, reason: "conversation_cap" };
  }
  if (input.trigger === "user_request") return { use: true, reason: "user_request" };
  if (input.adequacy === null) return { use: false, reason: "catalog_unknown" };
  switch (input.adequacy.verdict) {
    case "inadequate":
      return { use: true, reason: "catalog_inadequate" };
    case "thin":
      return { use: false, reason: "catalog_thin" };
    case "unknown":
      return { use: false, reason: "catalog_unknown" };
    case "adequate":
      return { use: false, reason: "catalog_adequate" };
  }
}
