/**
 * Merkezi dış keşif değerlendirmesi (karar 0357): katalog sonucu + istenen kimlik + erişilebilirlik -> karar.
 * Gölge kayıt (`shadow.ts`) ve otomatik Shopping (`chat/live-auto.ts`) AYNI fonksiyonu kullanır: iki yolun kararı
 * ayrışamaz. Saf: DB, Redis, ağ, model yok.
 */
import { isFeatureUser } from "../access/feature-users.ts";
import type { SearchIntent } from "../chat/contract.ts";
import type { ImageIdentityConfidence } from "../chat/image-identity.ts";
import { MAX_IDENTITY_TARGETS, splitProductNames } from "../chat/image-identity.ts";
import { asksLiveProductSearch, canSearchLiveProducts } from "../chat/live-chat.ts";
import type { Need } from "../chat/need/need.ts";
import { type IntentSearchResult, intentSearchText } from "../chat/search-adapter.ts";
import { isWebSearchEnabled } from "../web-search/config.ts";
import { assessCatalogAdequacy, type CatalogAdequacy } from "../web-search/live-adequacy.ts";
import {
  type DiscoveryDecision,
  type DiscoveryInput,
  type DiscoveryPolicy,
  type DiscoverySource,
  decideExternalDiscovery,
} from "./decide.ts";
import {
  assessIdentity,
  assessLinkIdentity,
  deriveWantedIdentity,
  type IdentityAssessment,
  type IdentityOrigin,
  type WantedIdentity,
} from "./identity.ts";

type Env = Readonly<Record<string, string | undefined>>;

/** Link turu: çözümleme katmanının liste boyutları (kimlik kanıtı orada, karar 0035). */
export interface EvaluationLinkLists {
  same: number;
  variants: number;
  similar: number;
}

export interface EvaluationInput {
  userId: number | null;
  source: DiscoverySource;
  intent: SearchIntent | null;
  /** Ham kullanıcı mesajı: yalnız açık talep tespiti ve model işareti için okunur. */
  userText?: string | null;
  result?: IntentSearchResult | null;
  link?: EvaluationLinkLists | null;
  need: Need | null;
  /** Fotoğraf turu: modelin kimlik güveni; bilinmiyorsa `null`. */
  imageConfidence?: ImageIdentityConfidence | null;
  /** Fotoğrafta birden çok ürün okunduysa her ürünün adı (karar 0357); yoksa tek `intent.exactQuery`. */
  imageTargets?: readonly string[] | null;
  /** Kimlik/kota korumaları (gölge modda değerlendirilmez: varsayılanlar). */
  guards?: DiscoveryInput["guards"];
  autoQuota?: boolean | null;
}

/** Aranan tek bir ürünün kimlik değerlendirmesi (fotoğrafta birden çok ürün olabilir). */
export interface TargetEvaluation {
  /** Aranacak ürün adı (Shopping sorgusu). */
  text: string;
  wanted: WantedIdentity;
  identity: IdentityAssessment;
}

export interface DiscoveryEvaluation {
  decision: DiscoveryDecision;
  /** Her aranan ürün için ayrı kimlik sonucu; katalogda bulunamayanlar `missingTargets`. */
  targets: TargetEvaluation[];
  missingTargets: TargetEvaluation[];
  /** Metin/link isteği birden çok ürün içeriyor: birleşik arama YAPILMAZ (belirsiz). */
  multipleTargets: boolean;
  explicit: boolean;
  adequacy: CatalogAdequacy | null;
  identity: IdentityAssessment | null;
  wanted: WantedIdentity | null;
  identityOrigin: IdentityOrigin | "link_lists" | null;
  availability: { shopping: boolean; grounding: boolean };
}

const NO_GUARDS: DiscoveryInput["guards"] = {
  turnAlreadyDecided: false,
  requestKeySeen: false,
  conversationCalls: 0,
  conversationCap: Number.MAX_SAFE_INTEGER,
};

export function evaluateExternalDiscovery(
  input: EvaluationInput,
  env: Env,
  policy: DiscoveryPolicy,
): DiscoveryEvaluation {
  const { intent, result = null } = input;
  const explicit =
    input.need === "web_product_search" ||
    (typeof input.userText === "string" && asksLiveProductSearch(input.userText));

  let adequacy: CatalogAdequacy | null = null;
  if (intent !== null && result !== null) {
    adequacy = assessCatalogAdequacy({
      queryText: intentSearchText(intent),
      priceMinTl: intent.priceMin,
      priceMaxTl: intent.priceMax,
      outcome: result.outcome,
      droppedForPrice: result.droppedForPrice,
    });
  }

  let identity: IdentityAssessment | null = null;
  let identityOrigin: DiscoveryEvaluation["identityOrigin"] = null;
  const targets: TargetEvaluation[] = [];
  let multipleTargets = false;
  if (input.source === "link" && input.link) {
    identity = assessLinkIdentity(input.link);
    identityOrigin = "link_lists";
  } else if (intent !== null && result !== null) {
    const items = result.outcome.items.map((item) => ({
      title: item.title,
      brandName: item.brandName,
    }));
    if (input.source === "photo") {
      const texts =
        input.imageTargets && input.imageTargets.length > 1
          ? [...input.imageTargets]
          : intent.exactQuery
            ? [intent.exactQuery]
            : [];
      for (const text of texts.slice(0, MAX_IDENTITY_TARGETS)) {
        const wanted = deriveWantedIdentity({
          origin: "photo",
          exactQuery: text,
          brand: intent.brand,
        });
        if (wanted !== null)
          targets.push({ text, wanted, identity: assessIdentity(wanted, items) });
      }
    } else {
      const query = input.userText?.trim() || intent.query;
      // Birden çok ürün ("A ve B") birleşik kimlik olarak aranmaz: belirsiz sayılır, otomatik arama yapılmaz.
      multipleTargets = splitProductNames(query, { strict: true }).length > 1;
      if (!multipleTargets) {
        const wanted = deriveWantedIdentity({ origin: "text", query, brand: intent.brand });
        if (wanted !== null) {
          targets.push({ text: intent.query, wanted, identity: assessIdentity(wanted, items) });
        }
      }
    }
    const first = targets.find((t) => !t.identity.found) ?? targets[0];
    if (first) {
      identity = first.identity;
      identityOrigin = first.wanted.origin;
    }
  }
  const missingTargets = targets.filter((t) => !t.identity.found);
  const wanted = (missingTargets[0] ?? targets[0])?.wanted ?? null;

  const availability = {
    shopping: input.userId !== null && canSearchLiveProducts(input.userId, env),
    grounding: isWebSearchEnabled(env) && isFeatureUser("WEB_SEARCH_USERS", input.userId, env),
  };
  const decision = decideExternalDiscovery(
    {
      source: input.source,
      need: input.need,
      explicitWebRequest: explicit,
      identity,
      imageConfidence: input.imageConfidence ?? null,
      multipleTargets,
      adequacy,
      availability: { ...availability, autoQuota: input.autoQuota ?? null },
      guards: input.guards ?? NO_GUARDS,
    },
    policy,
  );
  return {
    decision,
    targets,
    missingTargets,
    multipleTargets,
    explicit,
    adequacy,
    identity,
    wanted,
    identityOrigin,
    availability,
  };
}
