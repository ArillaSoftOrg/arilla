/**
 * Merkezi dış keşif kararı (karar 0357). Saf: DB, ağ, model, ortam, saat yok.
 *
 * Katalog, Google Shopping (SerpApi) ve Gemini grounding'in rolleri:
 * - Ürün BULMA ihtiyacında Google Shopping önceliklidir (yapılandırılmış fiyat/mağaza, deterministik uygunluk).
 * - Gemini grounding yorum, inceleme ve bilgi araştırması içindir; ürün bulmada yalnız Shopping kullanılamıyorsa
 *   (kapalı, kota, hata) ve politika izin veriyorsa YEDEKtir.
 * - Bir turda tek sağlayıcı seçilir: aynı tur için iki ücretli arama yapılmaz.
 * - Katalogda BENZER ürünlerin bulunması, istenen kimliğin bulunduğu anlamına gelmez (`identity.ts`).
 *
 * Bu karar GÖLGE modda hesaplanır ve loglanır (`shadow.ts`); sohbet akışını yönlendirmez. Açık "internette ara"
 * talebi her zaman önceliklidir ve mevcut koruma sırası aynen korunur (`decideLiveSearch` ile aynı:
 * erişilemez > aynı istek yapıldı > sohbet tavanı > kullanıcı isteği).
 */
import type { Need } from "../chat/need/need.ts";
import type { CatalogAdequacy } from "../web-search/live-adequacy.ts";
import type { IdentityAssessment } from "./identity.ts";

export type DiscoverySource = "text" | "photo" | "link";
export type DiscoveryPurpose = "product" | "research";
export type DiscoveryProvider = "none" | "shopping" | "grounding";

/** Bir dış aramanın neden gerektiği (aday). Sağlayıcı ve engeller ayrıca belirlenir. */
export type DiscoveryTrigger =
  | "user_request"
  | "identity_miss"
  | "budget_impossible"
  | "catalog_inadequate"
  | "research"
  | "none";

export type DiscoveryBlock =
  | "auto_disabled"
  | "shopping_unavailable"
  | "grounding_unavailable"
  | "already_decided"
  | "already_requested"
  | "conversation_cap"
  | "auto_quota_exhausted"
  | "catalog_unknown";

export type DiscoveryReason =
  | "research_need"
  | "explicit_request"
  | "identity_missing_in_catalog"
  | "similar_is_not_exact"
  | "budget_impossible"
  | "catalog_inadequate"
  | "identity_found_in_catalog"
  | "no_identity_wanted"
  | "catalog_adequate"
  | "catalog_thin"
  | "catalog_unknown"
  | "grounding_fallback"
  | "low_confidence_identity"
  | "multiple_targets"
  | "no_trigger";

/** Politika: ürün sahibi kararlarıyla değişir, kod kararı değil. */
export interface DiscoveryPolicy {
  /** Otomatik (kullanıcı istemeden) dış arama. Gölge modda `false`: aday hesaplanır, uygulanmaz. */
  autoEnabled: boolean;
  /** Shopping kullanılamıyorsa ürün bulmada grounding yedeği. */
  groundingFallback: boolean;
  /**
   * Katalog "yetersiz" (C-1) olduğunda genel otomatik tetik. C-1 ölçümünde güvenilir bulunmadı (normal sorgularda
   * duyarlılık 0/4, kesinlik 0/2); bu yüzden varsayılan kapalı ve yalnız "olsaydı" olarak raporlanır.
   */
  broadAuto: boolean;
}

export const DEFAULT_DISCOVERY_POLICY: DiscoveryPolicy = {
  autoEnabled: false,
  groundingFallback: true,
  broadAuto: false,
};

export interface DiscoveryInput {
  source: DiscoverySource;
  /** Modelin niyeti (`need`); yoksa `null` (niyet yönlendirmesi kapalı ya da kayıtta yok). */
  need: Need | null;
  /** Kullanıcı açıkça internette aramayı istedi (`asksLiveProductSearch` ya da `need=web_product_search`). */
  explicitWebRequest: boolean;
  /** İstenen kimlik yoksa `null` (genel ürün isteği). */
  identity: IdentityAssessment | null;
  /** Fotoğraf turu: modelin kimlik güveni (`ImageIdentityMeta`); bilinmiyorsa `null`/`undefined`. */
  imageConfidence?: "high" | "medium" | "low" | null;
  /** Metin/link isteği birden çok ürün içeriyor: kimlik belirsiz, otomatik arama yok (karar 0357). */
  multipleTargets?: boolean;
  /** Katalog yeterliliği (`assessCatalogAdequacy`); hesaplanamadıysa `null`. */
  adequacy: CatalogAdequacy | null;
  availability: {
    /** Bayrak + hesap izni + sağlayıcı kapısı (`canSearchLiveProducts`). Kredi/plan kapısı ayrıca değerlendirilir. */
    shopping: boolean;
    grounding: boolean;
    /** Otomatik çağrılar için ayrı alt kota; değerlendirilmediyse `null`. */
    autoQuota: boolean | null;
  };
  guards: {
    /** Bu tur için sağlayıcı kararı daha önce verildi/çağrıldı. */
    turnAlreadyDecided: boolean;
    requestKeySeen: boolean;
    conversationCalls: number;
    conversationCap: number;
  };
}

export interface DiscoveryDecision {
  purpose: DiscoveryPurpose;
  /** Engeller yoksa kullanılacak sağlayıcı; engel varsa `none`. */
  provider: DiscoveryProvider;
  /** Engellerden bağımsız seçilecek sağlayıcı (gölge modda "olsaydı"). */
  candidateProvider: DiscoveryProvider;
  /** Engelden bağımsız, katalog durumunun gerektirdiği tetikleyici. */
  trigger: DiscoveryTrigger;
  blockedBy: DiscoveryBlock[];
  reasons: DiscoveryReason[];
  /** Katalogda yalnız benzer/aksesuar/varyant çelişkili ürün var: başarı sayılmaz. */
  similarOnly: boolean;
  /** Genel (C-1) "yetersiz katalog" tetiği olsaydı ateşlenirdi; politika kapalıyken yalnız raporlanır. */
  broadWouldTrigger: boolean;
}

const RESEARCH_NEEDS: readonly Need[] = ["web_research", "information"];

function guardBlocks(input: DiscoveryInput): DiscoveryBlock[] {
  const blocks: DiscoveryBlock[] = [];
  if (input.guards.turnAlreadyDecided) blocks.push("already_decided");
  if (input.guards.requestKeySeen) blocks.push("already_requested");
  if (input.guards.conversationCalls >= input.guards.conversationCap)
    blocks.push("conversation_cap");
  return blocks;
}

export function decideExternalDiscovery(
  input: DiscoveryInput,
  policy: DiscoveryPolicy = DEFAULT_DISCOVERY_POLICY,
): DiscoveryDecision {
  // 1) Bilgi/inceleme araştırması: grounding'in görevi. Ürün bulma değildir.
  if (input.need !== null && RESEARCH_NEEDS.includes(input.need) && !input.explicitWebRequest) {
    const blockedBy: DiscoveryBlock[] = [];
    if (input.guards.turnAlreadyDecided) blockedBy.push("already_decided");
    if (!input.availability.grounding) blockedBy.push("grounding_unavailable");
    return {
      purpose: "research",
      provider: blockedBy.length === 0 ? "grounding" : "none",
      candidateProvider: input.availability.grounding ? "grounding" : "none",
      trigger: "research",
      blockedBy,
      reasons: ["research_need"],
      similarOnly: false,
      broadWouldTrigger: false,
    };
  }

  // Düşük/orta güvenli fotoğraf kimliği KESİN ürün kimliği olarak kullanılmaz (karar 0357).
  const lowConfidencePhoto =
    input.source === "photo" &&
    input.imageConfidence !== undefined &&
    input.imageConfidence !== null &&
    input.imageConfidence !== "high";
  const multiple = input.multipleTargets === true;
  const identity = lowConfidencePhoto || multiple ? null : input.identity;

  const identityMissing = identity !== null && !identity.found;
  const similarOnly =
    identityMissing &&
    identity !== null &&
    (identity.kind === "similar_only" ||
      identity.kind === "variant_conflict_only" ||
      identity.kind === "accessory_only") &&
    identity.counts.total > 0;
  const adequacy = input.adequacy;
  const broadWouldTrigger = adequacy?.verdict === "inadequate";
  const budgetImpossible =
    adequacy?.verdict === "inadequate" && adequacy.reasons.includes("budget_excludes");

  // 2) Açık talep: mevcut koruma sırası (decideLiveSearch) aynen; otomatik kota ve politika ilgisiz.
  if (input.explicitWebRequest) {
    const guards = guardBlocks(input);
    // Öncelik sırası decideLiveSearch ile aynı: erişilemez > aynı istek > sohbet tavanı.
    const blockedBy: DiscoveryBlock[] = [
      ...(input.availability.shopping ? [] : (["shopping_unavailable"] as const)),
      ...guards,
    ];
    return {
      purpose: "product",
      provider: blockedBy.length === 0 ? "shopping" : "none",
      candidateProvider: input.availability.shopping ? "shopping" : "none",
      trigger: "user_request",
      blockedBy,
      reasons: ["explicit_request"],
      similarOnly,
      broadWouldTrigger,
    };
  }

  // 3) Otomatik aday: kimlik kaçırma > bütçe imkânsız > (politika izin verirse) genel yetersizlik.
  const reasons: DiscoveryReason[] = [];
  let trigger: DiscoveryTrigger = "none";
  if (identityMissing) {
    trigger = "identity_miss";
    reasons.push("identity_missing_in_catalog");
    if (similarOnly) reasons.push("similar_is_not_exact");
  } else if (budgetImpossible) {
    trigger = "budget_impossible";
    reasons.push("budget_impossible");
  } else if (policy.broadAuto && broadWouldTrigger) {
    trigger = "catalog_inadequate";
    reasons.push("catalog_inadequate");
  } else {
    if (multiple) reasons.push("multiple_targets");
    else if (lowConfidencePhoto) reasons.push("low_confidence_identity");
    else if (identity?.found) reasons.push("identity_found_in_catalog");
    else if (identity === null) reasons.push("no_identity_wanted");
    if (adequacy?.verdict === "adequate") reasons.push("catalog_adequate");
    else if (adequacy?.verdict === "thin") reasons.push("catalog_thin");
    else if (adequacy?.verdict === "unknown") reasons.push("catalog_unknown");
    if (reasons.length === 0) reasons.push("no_trigger");
  }

  const blockedBy: DiscoveryBlock[] = [];
  if (trigger !== "none") {
    // Kesilmiş katalog araması "yok" demek değildir (karar 0206/0226): kimlik kaçırma da iddia edilemez.
    if (adequacy?.verdict === "unknown") blockedBy.push("catalog_unknown");
    if (!policy.autoEnabled) blockedBy.push("auto_disabled");
    blockedBy.push(...guardBlocks(input));
    if (input.availability.autoQuota === false) blockedBy.push("auto_quota_exhausted");
  }

  let candidate: DiscoveryProvider = "none";
  if (trigger !== "none") {
    if (input.availability.shopping) candidate = "shopping";
    else if (policy.groundingFallback && input.availability.grounding) {
      candidate = "grounding";
      reasons.push("grounding_fallback");
    } else {
      blockedBy.push("shopping_unavailable");
    }
  }
  return {
    purpose: "product",
    provider: blockedBy.length === 0 ? candidate : "none",
    candidateProvider: candidate,
    trigger,
    blockedBy,
    reasons,
    similarOnly,
    broadWouldTrigger,
  };
}
