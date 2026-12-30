/**
 * Merkezi dış keşif kararının GÖLGE modu (karar 0357). Sohbet akışını YÖNLENDİRMEZ: kararı hesaplar ve yalnız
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
import type { ImageIdentityConfidence } from "../chat/image-identity.ts";
import { type Need, parseNeed } from "../chat/need/need.ts";
import { getRedis } from "../redis/client.ts";
import type { CatalogAdequacy } from "../web-search/live-adequacy.ts";
import {
  DEFAULT_DISCOVERY_POLICY,
  type DiscoveryDecision,
  type DiscoveryPolicy,
  type DiscoverySource,
} from "./decide.ts";
import {
  type DiscoveryEvaluation,
  type EvaluationInput,
  type EvaluationLinkLists,
  evaluateExternalDiscovery,
} from "./evaluate.ts";
import type { IdentityAssessment, IdentityOrigin } from "./identity.ts";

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
export type ShadowLinkLists = EvaluationLinkLists;

export interface ExternalShadowInput {
  userId: number | null;
  conversationId: string;
  messageSeq: number;
  source: DiscoverySource;
  intent: EvaluationInput["intent"];
  /** Ham kullanıcı mesajı (yalnız açık talep tespiti ve model işareti için okunur, KAYDA GİRMEZ). */
  userText?: string | null;
  /** Katalog sonucu (metin ve fotoğraf turları). */
  result?: EvaluationInput["result"];
  /** Link turu: sonuç listelerinin boyutları. */
  link?: ShadowLinkLists | null;
  need?: Need | null;
  imageConfidence?: ImageIdentityConfidence | null;
  imageTargets?: readonly string[] | null;
  /** Bugünkü sistemin bu tur için ZATEN yaptığı dış çağrılar. */
  legacy: { grounding: boolean; shopping: boolean };
}

/** Turun kaydedilmiş sinyalleri (`chat_turn.intent`): niyet ve fotoğraf kimliği güveni. */
export interface TurnSignals {
  need: Need | null;
  imageConfidence: ImageIdentityConfidence | null;
  /** Fotoğrafta birden çok ürün okunduysa ürün adları (karar 0357); yoksa boş. */
  imageTargets: string[];
}

export interface ExternalShadowDeps {
  env?: Env;
  log?: (tag: string, line: string) => void;
  /** `true` dönerse bu mesaj için ilk kayıt; `false`/hata: yazma. */
  once?: (key: string) => Promise<boolean>;
  /** Turun kaydedilmiş sinyalleri (yalnız `input` bunları taşımıyorsa istenir). */
  readSignals?: () => Promise<TurnSignals>;
}

export interface ExternalShadowRecord {
  v: 1;
  source: DiscoverySource;
  need: Need | null;
  imageConfidence: ImageIdentityConfidence | null;
  explicit: boolean;
  identity: {
    wanted: boolean;
    origin: IdentityOrigin | "link_lists" | null;
    kind: IdentityAssessment["kind"] | null;
    found: boolean | null;
    counts: IdentityAssessment["counts"] | null;
    /** Aranan ürün sayısı ve katalogda bulunamayanlar (fotoğrafta birden çok ürün olabilir). */
    targets: { total: number; missing: number };
    multipleTargets: boolean;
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
  /** Kredi/kota/sohbet tavanı gölge modda DEĞERLENDİRİLMEZ (gerçek bağlamda değerlendirilir). */
  guardsEvaluated: false;
}

function catalogSummary(
  evaluation: DiscoveryEvaluation,
  resultTotal: number,
  mode: string | null,
): ExternalShadowRecord["catalog"] {
  const adequacy = evaluation.adequacy;
  return {
    verdict: adequacy?.verdict ?? null,
    reasons: adequacy?.reasons ?? [],
    total: adequacy?.metrics.total ?? resultTotal,
    qualifying: adequacy?.metrics.qualifying ?? 0,
    strong: adequacy?.metrics.strongQualifying ?? 0,
    mode,
  };
}

/** Saf: girdilerden gölge kaydını kurar (log ve depolama yok). */
export function buildExternalShadowRecord(
  input: ExternalShadowInput,
  signals: TurnSignals,
  env: Env,
  policy: DiscoveryPolicy = SHADOW_POLICY,
): ExternalShadowRecord {
  const evaluation = evaluateExternalDiscovery(
    {
      userId: input.userId,
      source: input.source,
      intent: input.intent,
      userText: input.userText ?? null,
      result: input.result ?? null,
      link: input.link ?? null,
      need: signals.need,
      imageConfidence: signals.imageConfidence,
      imageTargets: signals.imageTargets,
    },
    env,
    policy,
  );
  const { decision, identity } = evaluation;
  const productPurpose = decision.purpose === "product";
  return {
    v: 1,
    source: input.source,
    need: signals.need,
    imageConfidence: signals.imageConfidence,
    explicit: evaluation.explicit,
    identity: {
      wanted: identity !== null,
      origin: evaluation.identityOrigin,
      kind: identity?.kind ?? null,
      found: identity?.found ?? null,
      counts: identity?.counts ?? null,
      targets: { total: evaluation.targets.length, missing: evaluation.missingTargets.length },
      multipleTargets: evaluation.multipleTargets,
    },
    catalog: catalogSummary(
      evaluation,
      input.result?.outcome.items.length ?? 0,
      input.result?.outcome.mode ?? null,
    ),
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
    availability: evaluation.availability,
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
    const known = input.need !== undefined && input.imageConfidence !== undefined;
    const read = known || !deps.readSignals ? null : await deps.readSignals();
    const signals: TurnSignals = {
      need: input.need ?? read?.need ?? null,
      imageConfidence: input.imageConfidence ?? read?.imageConfidence ?? null,
      imageTargets: [...(input.imageTargets ?? read?.imageTargets ?? [])],
    };
    const record = buildExternalShadowRecord(input, signals, env);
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

const CONFIDENCES = ["high", "medium", "low"] as const;

/** Turun kaydedilmiş sinyalleri (niyet ve fotoğraf kimliği güveni). Yalnız okur; yoksa `null` alanlar. */
export async function readTurnSignals(db: Database, turnId: string): Promise<TurnSignals> {
  const res = await db.execute<{
    need: string | null;
    confidence: string | null;
    targets: unknown;
  }>(
    sql`SELECT intent->>'need' AS need, intent#>>'{turn,imageIdentity,confidence}' AS confidence,
               intent#>'{turn,imageIdentity,targets}' AS targets
          FROM chat_turn WHERE id = ${turnId}::uuid`,
  );
  const row = res.rows[0];
  const confidence = CONFIDENCES.find((c) => c === row?.confidence) ?? null;
  const targets = Array.isArray(row?.targets)
    ? row.targets.filter((t): t is string => typeof t === "string").slice(0, 3)
    : [];
  return {
    need: parseNeed({ need: row?.need ?? null }),
    imageConfidence: confidence,
    imageTargets: targets,
  };
}
