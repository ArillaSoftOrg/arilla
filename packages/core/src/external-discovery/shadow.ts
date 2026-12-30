/**
 * Merkezi dış keşif kararının GÖLGE modu (karar 0356). Sohbet akışını YÖNLENDİRMEZ: kararı hesaplar ve yalnız
 * sayı/sabit kod içeren tek bir yapısal log satırı yazar. Ağ, model ve ücretli sağlayıcı çağrısı yoktur; DB'ye
 * yazılmaz; hata hiçbir zaman çağıranı etkilemez.
 *
 * Gizlilik (karar 0323, CLAUDE.md kural 3): kayıtta sorgu metni, ürün başlığı, marka, model, link ya da
 * kullanıcı kimliği YOKTUR (`shadow.test.ts` sentinel ile doğrular). Yalnız türler, sayılar ve sabit kodlar.
 *
 * Bayrak: `CHAT_EXTERNAL_SHADOW=on` + hesap listesi `CHAT_EXTERNAL_SHADOW_USERS` (`*` = herkes). Varsayılan kapalı.
 * Aynı sohbet mesajı için tek kayıt: Redis `SET NX` (24 sa); Redis yoksa kayıt YAZILMAZ (sessiz atlanır).
 */
import type { Database } from "@arilla/db";
import { sql } from "drizzle-orm";
import { isFeatureUser } from "../access/feature-users.ts";
import type { SearchIntent } from "../chat/contract.ts";
import { asksLiveProductSearch, canSearchLiveProducts } from "../chat/live-chat.ts";
import { type Need, parseNeed } from "../chat/need/need.ts";
import { type IntentSearchResult, intentSearchText } from "../chat/search-adapter.ts";
import { getRedis } from "../redis/client.ts";
import { isWebSearchEnabled } from "../web-search/config.ts";
import { assessCatalogAdequacy, type CatalogAdequacy } from "../web-search/live-adequacy.ts";
import {
  DEFAULT_DISCOVERY_POLICY,
  type DiscoveryDecision,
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
} from "./identity.ts";

type Env = Readonly<Record<string, string | undefined>>;

export const EXTERNAL_SHADOW_LOG_TAG = "[sohbet] external-shadow";
const ONCE_TTL_SECONDS = 24 * 3_600;
/** Gölge modda "otomatik açık olsaydı" kararı hesaplanır (uygulanmaz). */
export const SHADOW_POLICY: DiscoveryPolicy = { ...DEFAULT_DISCOVERY_POLICY, autoEnabled: true };

export function isExternalShadowEnabled(
  userId: number | null | undefined,
  env: Env = process.env,
): boolean {
  return (
    env.CHAT_EXTERNAL_SHADOW?.trim().toLowerCase() === "on" &&
    isFeatureUser("CHAT_EXTERNAL_SHADOW_USERS", userId, env)
  );
}

/** Link sonuç listelerinin boyutları (kimlik kanıtı çözümleme katmanından gelir, karar 0035). */
export interface ShadowLinkLists {
  same: number;
  variants: number;
  similar: number;
}

export interface ExternalShadowInput {
  userId: number | null;
  conversationId: string;
  messageSeq: number;
  source: DiscoverySource;
  intent: SearchIntent | null;
  /** Ham kullanıcı mesajı (yalnız açık talep tespiti ve model işareti için okunur, KAYDA GİRMEZ). */
  userText?: string | null;
  /** Katalog sonucu (metin ve fotoğraf turları). */
  result?: IntentSearchResult | null;
  /** Link turu: çözümlenmiş kaynağın başlığı/markası ve sonuç listeleri. */
  link?: ShadowLinkLists | null;
  need?: Need | null;
  /** Bugünkü sistemin bu tur için ZATEN yaptığı dış çağrılar. */
  legacy: { grounding: boolean; shopping: boolean };
}

export interface ExternalShadowDeps {
  env?: Env;
  log?: (tag: string, line: string) => void;
  /** `true` dönerse bu mesaj için ilk kayıt; `false`/hata: yazma. */
  once?: (key: string) => Promise<boolean>;
  /** Turun kaydedilmiş `need` değeri (yalnız `input.need` yoksa). */
  readNeed?: () => Promise<Need | null>;
}

export interface ExternalShadowRecord {
  v: 1;
  source: DiscoverySource;
  need: Need | null;
  explicit: boolean;
  identity: {
    wanted: boolean;
    origin: IdentityOrigin | "link_lists" | null;
    kind: IdentityAssessment["kind"] | null;
    found: boolean | null;
    counts: IdentityAssessment["counts"] | null;
  };
  catalog: {
    verdict: CatalogAdequacy["verdict"] | null;
    reasons: string[];
    total: number;
    qualifying: number;
    strong: number;
    mode: string | null;
  };
  decision: Omit<DiscoveryDecision, "reasons"> & { reasons: string[] };
  legacy: { grounding: boolean; shopping: boolean };
  delta: {
    /** Bugün koşan grounding, karara göre Shopping ile değişirdi (tek sağlayıcı). */
    groundingReplacedByShopping: boolean;
    /** Bugün koşan grounding, karara göre hiç gerekmezdi (ürün bulma ihtiyacı yok). */
    groundingNotNeeded: boolean;
    /** Karar otomatik Shopping eklerdi (kullanıcı istemedi). */
    shoppingAdded: boolean;
    /** Bugün iki sağlayıcı birden çalışırdı. */
    doubleCallToday: boolean;
  };
  availability: { shopping: boolean; grounding: boolean };
  /** Kredi/kota/sohbet tavanı gölge modda DEĞERLENDİRİLMEZ (gerçek bağlamada değerlendirilecek). */
  guardsEvaluated: false;
}

function catalogSummary(
  adequacy: CatalogAdequacy | null,
  result: IntentSearchResult | null | undefined,
): ExternalShadowRecord["catalog"] {
  return {
    verdict: adequacy?.verdict ?? null,
    reasons: adequacy?.reasons ?? [],
    total: adequacy?.metrics.total ?? result?.outcome.items.length ?? 0,
    qualifying: adequacy?.metrics.qualifying ?? 0,
    strong: adequacy?.metrics.strongQualifying ?? 0,
    mode: result?.outcome.mode ?? null,
  };
}

/** Saf: girdilerden gölge kaydını kurar (log ve depolama yok). */
export function buildExternalShadowRecord(
  input: ExternalShadowInput,
  need: Need | null,
  env: Env,
  policy: DiscoveryPolicy = SHADOW_POLICY,
): ExternalShadowRecord {
  const intent = input.intent;
  const result = input.result ?? null;
  const explicit =
    need === "web_product_search" ||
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
  let origin: ExternalShadowRecord["identity"]["origin"] = null;
  if (input.source === "link" && input.link) {
    identity = assessLinkIdentity(input.link);
    origin = "link_lists";
  } else if (intent !== null && result !== null) {
    const wanted =
      input.source === "photo"
        ? deriveWantedIdentity({
            origin: "photo",
            exactQuery: intent.exactQuery,
            brand: intent.brand,
          })
        : deriveWantedIdentity({
            origin: "text",
            query: input.userText?.trim() || intent.query,
            brand: intent.brand,
          });
    if (wanted !== null) {
      origin = wanted.origin;
      identity = assessIdentity(
        wanted,
        result.outcome.items.map((item) => ({ title: item.title, brandName: item.brandName })),
      );
    }
  }

  const availability = {
    shopping: input.userId !== null && canSearchLiveProducts(input.userId, env),
    grounding: isWebSearchEnabled(env) && isFeatureUser("WEB_SEARCH_USERS", input.userId, env),
  };
  const decision = decideExternalDiscovery(
    {
      source: input.source,
      need,
      explicitWebRequest: explicit,
      identity,
      adequacy,
      availability: { ...availability, autoQuota: null },
      guards: {
        turnAlreadyDecided: false,
        requestKeySeen: false,
        conversationCalls: 0,
        conversationCap: Number.MAX_SAFE_INTEGER,
      },
    },
    policy,
  );

  const productPurpose = decision.purpose === "product";
  return {
    v: 1,
    source: input.source,
    need,
    explicit,
    identity: {
      wanted: identity !== null,
      origin,
      kind: identity?.kind ?? null,
      found: identity?.found ?? null,
      counts: identity?.counts ?? null,
    },
    catalog: catalogSummary(adequacy, result),
    decision: { ...decision, reasons: [...decision.reasons] },
    legacy: input.legacy,
    delta: {
      groundingReplacedByShopping:
        input.legacy.grounding && productPurpose && decision.candidateProvider === "shopping",
      groundingNotNeeded: input.legacy.grounding && productPurpose && decision.trigger === "none",
      shoppingAdded:
        !input.legacy.shopping &&
        decision.candidateProvider === "shopping" &&
        decision.trigger !== "user_request",
      doubleCallToday: input.legacy.grounding && input.legacy.shopping,
    },
    availability,
    guardsEvaluated: false,
  };
}

async function redisOnce(key: string): Promise<boolean> {
  const reply = await getRedis().set(key, "1", "EX", ONCE_TTL_SECONDS, "NX");
  return reply === "OK";
}

/**
 * Gölge kararı hesaplar ve loglar. Kapalıysa hiçbir şey yapmaz. ASLA fırlatmaz.
 * Dönen kayıt testler içindir; çağıranlar yok sayar.
 */
export async function runExternalShadow(
  input: ExternalShadowInput,
  deps: ExternalShadowDeps = {},
): Promise<ExternalShadowRecord | null> {
  try {
    const env = deps.env ?? process.env;
    if (!isExternalShadowEnabled(input.userId, env)) return null;
    const first = await (deps.once ?? redisOnce)(
      `extshadow:v1:${input.conversationId}:${input.messageSeq}`,
    );
    if (!first) return null;
    const need = input.need ?? (deps.readNeed ? await deps.readNeed() : null);
    const record = buildExternalShadowRecord(input, need, env);
    (deps.log ?? ((tag, line) => console.info(tag, line)))(
      EXTERNAL_SHADOW_LOG_TAG,
      JSON.stringify(record),
    );
    return record;
  } catch (error) {
    console.error(
      "[sohbet] external-shadow failed",
      error instanceof Error ? error.name : "unknown",
    );
    return null;
  }
}

/** Turun kaydedilmiş `need` değeri (niyet yönlendirmesi kapalıyken kayıtta yoktur: `null`). Yalnız okur. */
export async function readTurnNeed(db: Database, turnId: string): Promise<Need | null> {
  const res = await db.execute<{ need: string | null }>(
    sql`SELECT intent->>'need' AS need FROM chat_turn WHERE id = ${turnId}::uuid`,
  );
  return parseNeed({ need: res.rows[0]?.need ?? null });
}
