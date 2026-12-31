/**
 * Otomatik Google Shopping (karar 0357): kullanıcı "internette ara" demeden, YALNIZ güvenilir biçimde tanımlanmış
 * belirli bir ürün katalogda bulunamadığında (ya da bütçeye uyan ürün hiç yokken) Shopping aranır.
 *
 * Karar `external-discovery/` içindeki ortak değerlendirmedir (gölge modla aynı fonksiyon). Bu dosya yalnız
 * UYGULAMAYI yönetir:
 * - bayrak: `CHAT_EXTERNAL_AUTO=on` + hesap listesi `CHAT_EXTERNAL_AUTO_USERS` (varsayılan kapalı) ve mevcut canlı
 *   alışveriş kapıları (`CHAT_LIVE_SEARCH`, `CHAT_LIVE_USERS`, `LIVE_SHOPPING_*`);
 * - ÇİFT ÇAĞRI YOK: sonuç sayfasının yenilenmesi, yeniden denemesi ve aynı isteğin tekrarı yeni çağrı üretmez
 *   (mesaj başına kilit + sohbet içi istek anahtarı); sonuç ≤ 30 dk oturum kaydıdır (karar 0323);
 * - AÇIK TALEBİN KREDİSİ KORUNUR: otomatik çağrılar kendi alt kotalarına (sistem ay/gün, kişi gün, sohbet) tabidir;
 *   env yalnız DÜŞÜRÜR. Asıl kota ve koruma zinciri (`searchLive` -> `runGuarded`: tek-uçuş kilidi, bütçe, kişi limiti,
 *   plan kapısı, `api_usage`) aynen çalışır; bu dosya onu atlamaz;
 * - fail-closed: Redis/kota okunamazsa Shopping ÇAĞRILMAZ; katalog sonucu her durumda gösterilir.
 *
 * Genel "katalog yetersiz" tetiği KAPALIDIR (C-1 ölçümü: güvenilir değil); yalnız kimlik kaçırma ve bütçe imkânsız.
 */
import type { Database } from "@arilla/db";
import { isFeatureUser } from "../access/feature-users.ts";
import { DEFAULT_DISCOVERY_POLICY } from "../external-discovery/decide.ts";
import {
  type EvaluationInput,
  evaluateExternalDiscovery,
  type TargetEvaluation,
} from "../external-discovery/evaluate.ts";
import { judgeItemIdentity, type WantedIdentity } from "../external-discovery/identity.ts";
import { readTurnSignals } from "../external-discovery/shadow.ts";
import { getRedis } from "../redis/client.ts";
import type { SearchIntent } from "./contract.ts";
import { MAX_IDENTITY_TARGETS } from "./image-identity.ts";
import {
  type ChatLivePayload,
  defaultLiveSessionStore,
  type LiveChatStatus,
  type LiveSessionStore,
  liveChatTtlSeconds,
  liveSearchRequestKey,
  loadLiveChatCards,
  planLiveTurn,
} from "./live-chat.ts";

type Env = Readonly<Record<string, string | undefined>>;

export const EXTERNAL_AUTO_LOG_TAG = "[sohbet] external-auto";

/** Otomatik arama politikası: yalnız kimlik kaçırma ve bütçe imkânsız; genel yetersizlik KAPALI. */
export const AUTO_POLICY = {
  ...DEFAULT_DISCOVERY_POLICY,
  autoEnabled: true,
  groundingFallback: false,
  broadAuto: false,
} as const;

export function isExternalAutoEnabled(
  userId: number | null | undefined,
  env: Env = process.env,
): boolean {
  return (
    env.CHAT_EXTERNAL_AUTO?.trim().toLowerCase() === "on" &&
    isFeatureUser("CHAT_EXTERNAL_AUTO_USERS", userId, env)
  );
}

// ---------------------------------------------------------------------------
// Alt kotalar (otomatik çağrılar açık talebin kredisini tüketemez)
// ---------------------------------------------------------------------------

export interface AutoLimits {
  systemMonth: number;
  systemDay: number;
  userDay: number;
  conversation: number;
}

/**
 * Kod tavanları ve varsayılanlar AYNI: ortam değişkeni yalnız DÜŞÜRÜR, yükseltmek kod değişikliği ve karar ister.
 * Sistem aylık toplam 200 kredidir (karar 0322); otomatik pay en çok 60'tır, kalan 140 kredi açık talebe aittir.
 * Günlük sistem tavanı 20'dir; otomatik pay 6, kalan 14 açık talebe aittir.
 */
export const AUTO_LIMIT_CEILING: Readonly<AutoLimits> = {
  systemMonth: 60,
  systemDay: 6,
  userDay: 2,
  conversation: 2,
};

export function autoLimits(env: Env = process.env): AutoLimits {
  const pick = (raw: string | undefined, ceiling: number): number => {
    const value = Number(raw?.trim());
    return Number.isInteger(value) && value >= 0 ? Math.min(value, ceiling) : ceiling;
  };
  return {
    systemMonth: pick(env.CHAT_EXTERNAL_AUTO_SYSTEM_MONTH, AUTO_LIMIT_CEILING.systemMonth),
    systemDay: pick(env.CHAT_EXTERNAL_AUTO_SYSTEM_DAY, AUTO_LIMIT_CEILING.systemDay),
    userDay: pick(env.CHAT_EXTERNAL_AUTO_USER_DAY, AUTO_LIMIT_CEILING.userDay),
    conversation: pick(env.CHAT_EXTERNAL_AUTO_CONVERSATION, AUTO_LIMIT_CEILING.conversation),
  };
}

export interface AutoCounters {
  /** Sayacı bir artırır ve yeni değeri döner; ilk artışta ömür atanır. */
  incr(key: string, ttlSeconds: number): Promise<number>;
  decr(key: string): Promise<void>;
}

export interface AutoStore {
  get(key: string): Promise<string | null>;
  /** `true`: anahtar bu çağrıyla oluştu (NX). */
  setNx(key: string, value: string, ttlSeconds: number): Promise<boolean>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
}

export const redisAutoCounters = (): AutoCounters => ({
  async incr(key, ttlSeconds) {
    const results = await getRedis().multi().incr(key).expire(key, ttlSeconds).exec();
    const value = Number(results?.[0]?.[1]);
    if (!Number.isFinite(value)) throw new Error("auto counter: bad reply");
    return value;
  },
  async decr(key) {
    await getRedis().decr(key);
  },
});

export const redisAutoStore = (): AutoStore => ({
  get: (key) => getRedis().get(key),
  async setNx(key, value, ttlSeconds) {
    return (await getRedis().set(key, value, "EX", ttlSeconds, "NX")) === "OK";
  },
  async set(key, value, ttlSeconds) {
    await getRedis().set(key, value, "EX", ttlSeconds);
  },
});

/** Europe/Istanbul takvim parçaları (karar 0322 pencereleriyle aynı saat dilimi). */
function istanbulDate(now: Date): { day: string; month: string } {
  const text = now.toLocaleString("sv-SE", { timeZone: "Europe/Istanbul" });
  return { day: text.slice(0, 10), month: text.slice(0, 7) };
}

export type AutoQuotaDenied = "system_month" | "system_day" | "user_day" | "conversation";

interface Reserved {
  keys: string[];
}

/** Tüm sayaçları artırır; biri aşılırsa HEPSİNİ geri alır. Hata fail-closed: fırlatır, çağrı yapılmaz. */
async function reserveAutoQuota(
  counters: AutoCounters,
  limits: AutoLimits,
  scope: { userId: number; conversationId: string; now: Date },
): Promise<{ ok: true; reserved: Reserved } | { ok: false; denied: AutoQuotaDenied }> {
  const { day, month } = istanbulDate(scope.now);
  const plan: { key: string; ttl: number; limit: number; denied: AutoQuotaDenied }[] = [
    {
      key: `extauto:cnt:sys:m:${month}`,
      ttl: 40 * 86_400,
      limit: limits.systemMonth,
      denied: "system_month",
    },
    {
      key: `extauto:cnt:sys:d:${day}`,
      ttl: 2 * 86_400,
      limit: limits.systemDay,
      denied: "system_day",
    },
    {
      key: `extauto:cnt:u:${scope.userId}:d:${day}`,
      ttl: 2 * 86_400,
      limit: limits.userDay,
      denied: "user_day",
    },
    {
      key: `extauto:cnt:c:${scope.conversationId}`,
      ttl: 7 * 86_400,
      limit: limits.conversation,
      denied: "conversation",
    },
  ];
  const taken: string[] = [];
  let denied: AutoQuotaDenied | null = null;
  try {
    for (const entry of plan) {
      const value = await counters.incr(entry.key, entry.ttl);
      taken.push(entry.key);
      if (value > entry.limit) {
        denied = entry.denied;
        break;
      }
    }
  } catch (error) {
    await Promise.all(taken.map((key) => counters.decr(key).catch(() => undefined)));
    throw error;
  }
  if (denied !== null) {
    await Promise.all(taken.map((key) => counters.decr(key).catch(() => undefined)));
    return { ok: false, denied };
  }
  return { ok: true, reserved: { keys: taken } };
}

async function refund(counters: AutoCounters, reserved: Reserved): Promise<void> {
  await Promise.all(reserved.keys.map((key) => counters.decr(key).catch(() => undefined)));
}

// ---------------------------------------------------------------------------
// Uygulama
// ---------------------------------------------------------------------------

/** Sağlayıcıya gidilmiş olabilen durumlar (kredi harcanmış sayılır); diğerlerinde otomatik sayaç iade edilir. */
const ATTEMPTED: readonly LiveChatStatus[] = ["ok", "empty", "error"];

/** Bir aranan ürün için internet sonucu (fotoğrafta birden çok ürün varsa her biri ayrı grup). */
export interface AutoLiveGroup {
  /** Aranan ürün adı (yalnız birden çok grup varsa başlıkta gösterilir); ≤ 30 dk oturum kaydıdır. */
  target: string | null;
  /** `planLiveTurn` yükü; kartlar ≤ 30 dk oturum deposundan okunur (karar 0323). */
  live: ChatLivePayload;
  /** Aranan kimliğin internetteki karşılıkları (başlık kimlikle eşleşti) ve benzerleri. */
  exactRefs: string[];
  similarRefs: string[];
}

export interface AutoLivePayload {
  v: 2;
  groups: AutoLiveGroup[];
}

export type AutoShoppingOutcome =
  | { state: "off" }
  /** Karar dış arama gerektirmedi ya da engellendi; `reasons` sabit kodlardır. */
  | { state: "none"; reasons: string[]; blockedBy: string[] }
  | { state: "shown"; payload: AutoLivePayload; fresh: boolean }
  | { state: "failed"; status: LiveChatStatus };

export interface AutoShoppingInput {
  userId: number;
  conversationId: string;
  messageSeq: number;
  source: EvaluationInput["source"];
  intent: SearchIntent | null;
  userText?: string | null;
  result?: EvaluationInput["result"];
  link?: EvaluationInput["link"];
  /** Link turu: çözümlenmiş kaynak ürün (Shopping sorgusu bundan kurulur). */
  linkSource?: { title: string; brand: string | null } | null;
  need: EvaluationInput["need"];
  imageConfidence?: EvaluationInput["imageConfidence"];
  /** Fotoğrafta birden çok ürün okunduysa ürün adları (karar 0357). */
  imageTargets?: EvaluationInput["imageTargets"];
  /** Bugünkü sistemin bu tur için ZATEN başlattığı grounding (çift çağrı denetimi için). */
  legacyGrounding?: boolean;
}

export interface AutoShoppingDeps {
  env?: Env;
  now?: () => Date;
  store?: LiveSessionStore;
  counters?: AutoCounters;
  state?: AutoStore;
  /** Test: sağlayıcı yerine geçen planlayıcı (varsayılan `planLiveTurn`). */
  plan?: typeof planLiveTurn;
  log?: (tag: string, line: string) => void;
  /** `planLiveTurn` sağlayıcı bağımlılıkları (test). */
  live?: Parameters<typeof planLiveTurn>[2];
}

/**
 * Shopping sorgusu için niyet: aranan ürünün adı (fotoğrafta her ürün ayrı), linkte kaynak başlığı; bütçe korunur.
 * Fotoğrafta tahmin edilen renk/marka sorguya girmez.
 */
export function autoSearchIntent(
  input: AutoShoppingInput,
  target: TargetEvaluation | null,
): SearchIntent | null {
  const base = input.intent;
  if (input.source === "link") {
    const title = input.linkSource?.title.trim() ?? "";
    if (title === "") return null;
    return {
      query: title,
      category: null,
      brand: input.linkSource?.brand ?? null,
      excludeBrands: [],
      colors: [],
      size: null,
      priceMin: null,
      priceMax: null,
      attributes: {},
      sort: null,
    };
  }
  if (base === null) return null;
  const { exactQuery: _drop, secondaryTerms: _terms, ...rest } = base;
  if (input.source === "photo" && target !== null) {
    return {
      ...rest,
      query: target.text,
      brand: null,
      colors: [],
      size: null,
      attributes: {},
    };
  }
  return { ...rest, colors: [], size: null, attributes: {} };
}

const payloadKey = (conversationId: string, seq: number) => `extauto:p:${conversationId}:${seq}`;
const lockKey = (conversationId: string, seq: number) => `extauto:l:${conversationId}:${seq}`;
const requestLockKey = (conversationId: string, requestKey: string) =>
  `extauto:k:${conversationId}:${requestKey}`;

function parsePayload(raw: string | null): AutoLivePayload | null {
  if (raw === null) return null;
  try {
    const value = JSON.parse(raw) as AutoLivePayload;
    if (value?.v !== 2 || !Array.isArray(value.groups)) return null;
    return value;
  } catch {
    return null;
  }
}

async function splitByIdentity(
  store: LiveSessionStore,
  conversationId: string,
  wanted: WantedIdentity | null,
  refs: readonly string[],
): Promise<{ exactRefs: string[]; similarRefs: string[] }> {
  if (wanted === null) return { exactRefs: [], similarRefs: [...refs] };
  const exactRefs: string[] = [];
  const similarRefs: string[] = [];
  for (const ref of refs) {
    const loaded = await loadLiveChatCards(store, conversationId, [ref]);
    const card = loaded.state === "ok" ? loaded.cards[0] : undefined;
    const verdict = card ? judgeItemIdentity(wanted, { title: card.title }) : "unrelated";
    // Renk farkı aynı modeldir ama istenen ürün değildir: "benzer"e girer (başlıkta rengin kanıtı yok).
    (verdict === "exact" ? exactRefs : similarRefs).push(ref);
  }
  return { exactRefs, similarRefs };
}

const defaultLog = (tag: string, line: string): void => console.info(tag, line);

/**
 * Katalog sonucu bilindikten sonra çağrılır. Aynı mesaj için tekrar çağrılması yeni çağrı üretmez: ilk çağrının
 * sonucu (≤ 30 dk) okunur. ASLA fırlatmaz; her hatada `none`/`failed` döner ve katalog sonucu etkilenmez.
 *
 * Fotoğrafta birden çok ürün okunduysa (en çok `MAX_IDENTITY_TARGETS`) katalogda bulunamayan HER ürün ayrı aranır
 * (ayrı istek anahtarı, ayrı kota); birleşik bir sorgu kurulmaz. Kota bir ürüne yetmezse kalanlar aranmaz.
 */
export async function runAutoShopping(
  db: Database,
  input: AutoShoppingInput,
  deps: AutoShoppingDeps = {},
): Promise<AutoShoppingOutcome> {
  const env = deps.env ?? process.env;
  if (!isExternalAutoEnabled(input.userId, env)) return { state: "off" };
  const log = deps.log ?? defaultLog;
  const state = deps.state ?? redisAutoStore();
  const counters = deps.counters ?? redisAutoCounters();
  const store = deps.store ?? defaultLiveSessionStore();
  const now = deps.now ?? (() => new Date());
  const ttl = liveChatTtlSeconds(env);
  let reserved: Reserved | null = null;
  try {
    // 1) Aynı mesaj için önceki sonuç (yenileme/yeniden deneme): yeni çağrı YOK.
    const cached = parsePayload(
      await state.get(payloadKey(input.conversationId, input.messageSeq)),
    );
    if (cached) return { state: "shown", payload: cached, fresh: false };

    // 2) Mesaj başına tek karar: kilit alınamazsa karar zaten verildi (ya da sürüyor).
    const locked = await state.setNx(lockKey(input.conversationId, input.messageSeq), "1", ttl);
    if (!locked)
      return { state: "none", reasons: ["already_decided"], blockedBy: ["already_decided"] };

    // 3) Ortak karar (gölge modla aynı fonksiyon).
    const evaluation = evaluateExternalDiscovery(
      {
        userId: input.userId,
        source: input.source,
        intent: input.intent,
        userText: input.userText ?? null,
        result: input.result ?? null,
        link: input.link ?? null,
        need: input.need,
        imageConfidence: input.imageConfidence ?? null,
        imageTargets: input.imageTargets ?? null,
      },
      env,
      AUTO_POLICY,
    );
    const { decision } = evaluation;
    if (
      decision.purpose !== "product" ||
      decision.trigger === "user_request" ||
      decision.provider !== "shopping"
    ) {
      return { state: "none", reasons: decision.reasons, blockedBy: decision.blockedBy };
    }

    // 4) Aranacak ürünler: katalogda bulunamayan her kimlik; kimlik tetikli değilse (bütçe imkânsız, link) tek arama.
    const wantedTargets: (TargetEvaluation | null)[] =
      decision.trigger === "identity_miss" && evaluation.missingTargets.length > 0
        ? evaluation.missingTargets.slice(0, MAX_IDENTITY_TARGETS)
        : [null];

    const limits = autoLimits(env);
    const groups: AutoLiveGroup[] = [];
    let lastStatus: LiveChatStatus | null = null;
    let blockedBy: string[] = [];
    for (const target of wantedTargets) {
      const searchIntent = autoSearchIntent(input, target);
      if (searchIntent === null || searchIntent.query.trim() === "") {
        blockedBy = ["no_query"];
        continue;
      }
      // Aynı sohbette aynı istek ikinci kez aranmaz.
      const requestKey = liveSearchRequestKey(searchIntent);
      const firstRequest = await state.setNx(
        requestLockKey(input.conversationId, requestKey),
        "1",
        ttl,
      );
      if (!firstRequest) {
        blockedBy = ["already_requested"];
        continue;
      }
      // Otomatik alt kota (açık talebin kredisini korur). Hata/aşım: Shopping ÇAĞRILMAZ.
      const quota = await reserveAutoQuota(counters, limits, {
        userId: input.userId,
        conversationId: input.conversationId,
        now: now(),
      });
      if (!quota.ok) {
        blockedBy = [`auto_quota_${quota.denied}`];
        log(EXTERNAL_AUTO_LOG_TAG, JSON.stringify({ v: 1, state: "blocked", blockedBy }));
        break;
      }
      reserved = quota.reserved;

      // Asıl çağrı: mevcut koruma zinciri (tek-uçuş, bütçe, kişi limiti, plan kapısı, api_usage) aynen çalışır.
      const plan = await (deps.plan ?? planLiveTurn)(
        db,
        {
          userId: input.userId,
          conversationId: input.conversationId,
          messages: [{ role: "user", content: "", live: null }],
          intent: searchIntent,
          requested: true,
        },
        { store, env, ...deps.live },
      );
      const status = plan?.live.status ?? "disabled";
      lastStatus = status;
      if (plan === null || !ATTEMPTED.includes(status)) {
        await refund(counters, reserved);
        reserved = null;
        log(
          EXTERNAL_AUTO_LOG_TAG,
          JSON.stringify({ v: 1, state: "not_attempted", status, trigger: decision.trigger }),
        );
        blockedBy = ["live_unavailable"];
        continue;
      }
      reserved = null;
      const split =
        status === "ok"
          ? await splitByIdentity(
              store,
              input.conversationId,
              target?.wanted ?? evaluation.wanted,
              plan.live.refs,
            )
          : { exactRefs: [], similarRefs: [] };
      groups.push({ target: target?.text ?? null, live: plan.live, ...split });
      log(
        EXTERNAL_AUTO_LOG_TAG,
        JSON.stringify({
          v: 1,
          state: "searched",
          source: input.source,
          trigger: decision.trigger,
          reasons: decision.reasons,
          similarOnly: decision.similarOnly,
          targets: wantedTargets.length,
          status,
          shown: plan.live.shown,
          found: plan.live.found,
          exact: split.exactRefs.length,
          similar: split.similarRefs.length,
          legacyGroundingSkipped: input.legacyGrounding === false,
        }),
      );
    }

    if (groups.length === 0) {
      return lastStatus !== null && blockedBy.includes("live_unavailable")
        ? { state: "failed", status: lastStatus }
        : { state: "none", reasons: decision.reasons, blockedBy };
    }
    const payload: AutoLivePayload = { v: 2, groups };
    await state.set(
      payloadKey(input.conversationId, input.messageSeq),
      JSON.stringify(payload),
      ttl,
    );
    return { state: "shown", payload, fresh: true };
  } catch (error) {
    if (reserved !== null) await refund(counters, reserved).catch(() => undefined);
    console.error("[sohbet] external-auto failed", error instanceof Error ? error.name : "unknown");
    return { state: "failed", status: "error" };
  }
}

/** Kaydedilmiş otomatik sonucu okur (yeni çağrı YOK); yoksa `null`. */
export async function readAutoShopping(
  conversationId: string,
  messageSeq: number,
  deps: Pick<AutoShoppingDeps, "state"> = {},
): Promise<AutoLivePayload | null> {
  try {
    return parsePayload(
      await (deps.state ?? redisAutoStore()).get(payloadKey(conversationId, messageSeq)),
    );
  } catch {
    return null;
  }
}

/**
 * Web ve mobilin ortak otomatik Shopping adımı (karar 0389): arama BU istekte hesaplandıysa karar
 * verilir, değilse kayıtlı sonuç okunur (yeni çağrı yok). Hata katalog sonucunu etkilemez.
 */
export async function ensureAutoShopping(
  db: Database,
  input: Omit<AutoShoppingInput, "need" | "imageConfidence" | "imageTargets"> & {
    turnId: string | null;
    computed: boolean;
  },
  deps: AutoShoppingDeps = {},
): Promise<AutoLivePayload | null> {
  if (!isExternalAutoEnabled(input.userId, deps.env ?? process.env)) return null;
  const { turnId, computed, ...rest } = input;
  try {
    if (!computed) return await readAutoShopping(input.conversationId, input.messageSeq, deps);
    const signals = turnId ? await readTurnSignals(db, turnId).catch(() => null) : null;
    const outcome = await runAutoShopping(
      db,
      {
        ...rest,
        need: signals?.need ?? null,
        imageConfidence: signals?.imageConfidence ?? null,
        imageTargets: signals?.imageTargets ?? null,
      },
      deps,
    );
    return outcome.state === "shown" ? outcome.payload : null;
  } catch {
    return null;
  }
}
