/**
 * Canlı (SerpApi) alışveriş araması orkestrasyonu (docs/decisions/0322, Faz B).
 *
 *   bayrak -> sorgu süzgeci (yalnız arama) -> plan kapısı -> [ortak koruma akışı: tek-uçuş kilidi ->
 *   çok pencereli kredi ayırma -> sağlayıcı -> kesinleştirme -> api_usage] -> sonuç
 *
 * Koruma akışı `guard.ts` içinde Gemini grounding ile PAYLAŞILIR (ikinci bir orkestrasyon yok).
 * Arama (`search`) ve ürün detayı (`resolve`) ayrı kredi olarak ölçülür ve ayrı `api_usage` işlemleri
 * yazar. Kota doluysa, Redis erişilemezse, plan ücretsiz değilse ya da doğrulanamıyorsa SerpApi ÇAĞRILMAZ.
 *
 * HENÜZ HİÇBİR YERDEN ÇAĞRILMAZ (sohbet/arama sayfasına bağlı değil; Faz C) ve `index.ts`e eklenmedi.
 * Hukuki onay olmadan üretimde açılmaz (`isLiveShoppingEnabled`). Sonuçlar KATALOG VERİSİ DEĞİLDİR:
 * saklanmaz, önbelleğe alınmaz; kalıcı tek iz `api_usage` (içeriksiz: sorgu/ürün/kullanıcı metni yok).
 *
 * ASLA fırlatmaz: her başarısızlık bir `status` olur. Günlük yalnız sabit kod taşır.
 */

import { apiUsage, type Database } from "@arilla/db";
import { withStage } from "../chat/progress.ts";
import { isRedisUnavailableError } from "../redis/client.ts";
import { isRestrictedText } from "../safety/adult-content.ts";
import {
  type GuardDenial,
  guardFlightKey,
  redisFlight,
  runGuarded,
  type WebSearchActor,
  type WebSearchFlight,
  webSearchActorSubject,
} from "./guard.ts";
import {
  type LiveBudgetHooks,
  type LiveDenial,
  reserveLiveCredits,
  settleLiveCredits,
} from "./live-budget.ts";
import {
  isLiveShoppingEnabled,
  LIVE_COST_MICROS,
  LIVE_FLIGHT_TTL_MS,
  LIVE_USAGE_MODEL_VERSION,
  LIVE_USAGE_OPERATION,
  type LiveLimits,
  type LiveOperation,
  liveLimits,
} from "./live-config.ts";
import { createPlanGate, type PlanBlockReason, type PlanGate } from "./live-plan.ts";
import {
  type ExternalProductProvider,
  LIVE_PROVIDER_SERPAPI,
  type LiveOfferSet,
  type LiveResolveRequest,
  type LiveSearchPage,
} from "./live-types.ts";
import { buildWebSearchQuery, type WebQuerySource } from "./query.ts";
import { createSerpApiProvider, type SerpApiProvider } from "./serpapi/provider.ts";

type Env = Readonly<Record<string, string | undefined>>;

export type LiveStatus =
  | "ok"
  | "disabled"
  | "ineligible"
  | "busy"
  | "limited"
  | "unavailable"
  | "plan_blocked"
  | "error";

interface LiveOutcomeBase {
  status: LiveStatus;
  /** Kredi ayrılamadıysa hangi pencere doldu. */
  denial: LiveDenial | null;
  /** `plan_blocked` ise neden. */
  planReason: PlanBlockReason | null;
}
export interface LiveSearchOutcome extends LiveOutcomeBase {
  page: LiveSearchPage | null;
}
export interface LiveResolveOutcome extends LiveOutcomeBase {
  offers: LiveOfferSet | null;
}

export interface LiveDeps {
  env?: Env;
  /** Testler için. Bayrak kontrolünü ATLATMAZ (`env` her zaman değerlendirilir). */
  provider?: ExternalProductProvider;
  /** Verilmezse sağlayıcının `account` ucundan kurulur; hiçbiri yoksa çağrı engellenir (fail-closed). */
  planGate?: PlanGate;
  flight?: WebSearchFlight;
  budget?: LiveBudgetHooks;
  limits?: LiveLimits;
  fetch?: typeof fetch;
  now?: () => Date;
}

/**
 * Sağlayıcı hatasının sabit kodu. Sağlayıcıya özgü hata sınıfına bağlı DEĞİLDİR: her adaptör `code` alanında
 * `invalid_request` (ağa hiç çıkılmadı) ya da `rate_limited` verirse orkestrasyon aynı davranır.
 */
function providerErrorCode(error: unknown): unknown {
  return (error as { code?: unknown } | null)?.code;
}

function logFailure(stage: string, error: unknown): void {
  const code = providerErrorCode(error);
  console.warn(
    `[live-shopping] ${stage} failed`,
    error instanceof Error ? error.name : "unknown",
    typeof code === "string" && /^[A-Za-z0-9_]{1,32}$/.test(code) ? code : "",
  );
}

const blank = (status: LiveStatus): LiveOutcomeBase => ({ status, denial: null, planReason: null });

interface Runtime {
  provider: ExternalProductProvider;
  planGate: PlanGate | null;
}

// Üretimde plan kapısı (önbellek) süreç boyunca paylaşılır; yalnız ortamdan kurulan sağlayıcı için.
const sharedGates = new Map<string, { provider: SerpApiProvider; gate: PlanGate }>();

function runtimeFor(env: Env, limits: LiveLimits, deps: LiveDeps): Runtime {
  if (deps.provider) {
    return { provider: deps.provider, planGate: deps.planGate ?? null };
  }
  const apiKey = (env.SERPAPI_API_KEY ?? "").trim();
  if (deps.fetch === undefined) {
    const known = sharedGates.get(apiKey);
    if (known) return { provider: known.provider, planGate: deps.planGate ?? known.gate };
  }
  const provider = createSerpApiProvider({ apiKey, ...(deps.fetch ? { fetch: deps.fetch } : {}) });
  const gate = createPlanGate({
    account: () => provider.account(),
    caps: { monthly: limits.monthly, hourly: limits.hourly },
  });
  if (deps.fetch === undefined) sharedGates.set(apiKey, { provider, gate });
  return { provider, planGate: deps.planGate ?? gate };
}

interface LiveRun<R> {
  status: LiveStatus;
  value: R | null;
}

async function runLive<R>(args: {
  kind: LiveOperation;
  db: Database;
  actor: WebSearchActor;
  deps: LiveDeps;
  env: Env;
  limits: LiveLimits;
  runtime: Runtime;
  flightParts: readonly string[];
  call: (provider: ExternalProductProvider) => Promise<R>;
  /** `api_usage.model_version` (varsayılan: alışveriş araması). */
  modelVersion?: string;
}): Promise<LiveOutcomeBase & { value: R | null }> {
  const { kind, db, actor, deps, limits, runtime } = args;
  const now = deps.now ?? (() => new Date());
  const subject = webSearchActorSubject(actor);

  // Plan kapısı krediyi ayırmadan ÖNCE: ücretli/doğrulanamayan/tükenmiş planda hiçbir şey ayrılmaz.
  if (runtime.planGate === null) {
    return { ...blank("plan_blocked"), planReason: "unverifiable", value: null };
  }
  let decision: Awaited<ReturnType<PlanGate["check"]>>;
  try {
    decision = await runtime.planGate.check();
  } catch (error) {
    logFailure("plan gate", error);
    return { ...blank("plan_blocked"), planReason: "account_error", value: null };
  }
  if (!decision.ok) return { ...blank("plan_blocked"), planReason: decision.reason, value: null };

  let denial: LiveDenial | null = null;
  let attempted = false;
  let latencyMs: number | null = null;

  const result = await runGuarded<LiveRun<R>>({
    flight: deps.flight ?? redisFlight,
    flightKey: guardFlightKey(subject, `live:${kind}`, ...args.flightParts),
    flightTtlMs: LIVE_FLIGHT_TTL_MS,

    async reserve() {
      try {
        const reserved = await (deps.budget?.reserve ?? reserveLiveCredits)({
          operation: kind,
          subject,
          limits,
          now: now(),
        });
        if (!reserved.allowed) {
          denial = reserved.denial;
          return "limited";
        }
        const reservation = reserved.reservation;
        return {
          settle: (attempts: number) =>
            (deps.budget?.settle ?? settleLiveCredits)(reservation, attempts),
        };
      } catch (error) {
        if (!isRedisUnavailableError(error)) throw error;
        logFailure("budget", error);
        return "unavailable";
      }
    },

    // Kişi başı pencereler `reserve` betiğinde atomik; ayrı bir kişi limiti adımı yoktur.
    deny: (reason: GuardDenial): LiveRun<R> => ({ status: reason, value: null }),
    onSettleError: (error) => logFailure("budget settle", error),

    async execute(ctx) {
      const startedAt = performance.now();
      try {
        const value = await args.call(runtime.provider);
        attempted = true;
        ctx.attempts = 1;
        latencyMs = Math.round(performance.now() - startedAt);
        return { status: "ok", value };
      } catch (error) {
        // Ağa hiç çıkılmadıysa (geçersiz istek) kredi iade edilir; aksi hâlde hata olsa da sayılır.
        const neverSent = providerErrorCode(error) === "invalid_request";
        attempted = !neverSent;
        ctx.attempts = neverSent ? 0 : 1;
        latencyMs = attempted ? Math.round(performance.now() - startedAt) : null;
        logFailure("provider", error);
        return {
          status: providerErrorCode(error) === "rate_limited" ? "limited" : "error",
          value: null,
        };
      }
    },

    async afterSettle() {
      if (!attempted) return;
      // Kural 9: kredi harcandı; geçici DB hatası izi kaybettirmesin, bir kez daha dener.
      const row = {
        sessionId: null,
        userId: actor.userId,
        operation: LIVE_USAGE_OPERATION[kind],
        modelVersion: args.modelVersion
          ? args.modelVersion
          : runtime.provider.id === LIVE_PROVIDER_SERPAPI
            ? LIVE_USAGE_MODEL_VERSION
            : runtime.provider.id,
        units: 1,
        costMicros: LIVE_COST_MICROS,
        cacheHit: false,
        latencyMs,
      };
      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          await db.insert(apiUsage).values([row]);
          break;
        } catch (error) {
          if (attempt === 2) logFailure("persist usage", error);
        }
      }
    },
  });

  return { status: result.status, denial, planReason: null, value: result.value };
}

/** Yapılandırma + bayrak. `null` = devam; aksi hâlde hazır sonuç. */
function prepare(deps: LiveDeps): { env: Env; limits: LiveLimits } | LiveOutcomeBase {
  const env = deps.env ?? process.env;
  if (!isLiveShoppingEnabled(env)) return blank("disabled");
  return { env, limits: deps.limits ?? liveLimits(env) };
}

const isReady = (
  value: { env: Env; limits: LiveLimits } | LiveOutcomeBase,
): value is {
  env: Env;
  limits: LiveLimits;
} => "env" in value;

/**
 * İkinci el ilan araması (karar 0342): tek site için organik sonuç, 1 kredi. Sistem tavanları aynıdır; kişi penceresi
 * site sayısı kadar (3) katlanır, böylece kişi başı arama sayısı alışveriş aramasıyla aynı kalır.
 */
export async function searchListingRows(
  db: Database,
  input: { site: string; product: string },
  actor: WebSearchActor,
  deps: LiveDeps = {},
): Promise<
  LiveOutcomeBase & { rows: { title: string; link: string; thumbnail?: string }[] | null }
> {
  try {
    const ready = prepare(deps);
    if (!isReady(ready)) return { ...ready, rows: null };
    const built = buildWebSearchQuery({ kind: "text", text: input.product });
    if (!built.ok) return { ...blank("ineligible"), rows: null };
    const { limits } = ready;
    const query = `site:${input.site} ${built.query}`;
    const run = await runLive<{ title: string; link: string; thumbnail?: string }[]>({
      kind: "search",
      db,
      actor,
      deps,
      env: ready.env,
      limits: {
        ...limits,
        userHour: { ...limits.userHour, search: limits.userHour.search * 3 },
        userDay: { ...limits.userDay, search: limits.userDay.search * 3 },
      },
      runtime: runtimeFor(ready.env, limits, deps),
      flightParts: [query],
      modelVersion: "serpapi:google",
      call: (provider) => {
        if (!provider.organic) {
          throw Object.assign(new Error("organic"), { code: "invalid_request" });
        }
        const organic = provider.organic.bind(provider);
        return withStage("secondhand", () => organic(query));
      },
    });
    // Decision 0411: third party titles go through the same rules as the request.
    const rows = run.value && run.value.filter((row) => !isRestrictedText(row.title));
    return { status: run.status, denial: run.denial, planReason: run.planReason, rows };
  } catch (error) {
    logFailure("listing search", error);
    return { ...blank("error"), rows: null };
  }
}

/** Liste araması: ürün başına teklifler, mağaza bağlantısı OLMADAN (bağlantı `resolveLive` ile). 1 kredi. */
export async function searchLive(
  db: Database,
  source: WebQuerySource,
  actor: WebSearchActor,
  deps: LiveDeps = {},
): Promise<LiveSearchOutcome> {
  try {
    const ready = prepare(deps);
    if (!isReady(ready)) return { ...ready, page: null };
    // Sağlayıcıya yalnız süzgeçten geçmiş ürün terimleri gider (kişisel veri, sır, özel nitelikli veri yok).
    const built = buildWebSearchQuery(source);
    if (!built.ok) {
      console.warn("[live-shopping] ineligible query", built.reason);
      return { ...blank("ineligible"), page: null };
    }
    const run = await runLive<LiveSearchPage>({
      kind: "search",
      db,
      actor,
      deps,
      env: ready.env,
      limits: ready.limits,
      runtime: runtimeFor(ready.env, ready.limits, deps),
      flightParts: [built.query],
      // Karar 0374: aşama yalnız sağlayıcıya gerçekten gidilirken (kota/önbellek reddinde değil).
      call: (provider) => withStage("web", () => provider.search(built.query)),
    });
    const page = run.value && {
      ...run.value,
      products: run.value.products.filter((product) => !isRestrictedText(product.title)),
    };
    return { status: run.status, denial: run.denial, planReason: run.planReason, page };
  } catch (error) {
    logFailure("unexpected", error);
    return { ...blank("error"), page: null };
  }
}

/** Tıklama anında mağaza bağlantısı çözümleme: ürün detayı, ayrı 1 kredi. */
export async function resolveLive(
  db: Database,
  request: LiveResolveRequest,
  actor: WebSearchActor,
  deps: LiveDeps = {},
): Promise<LiveResolveOutcome> {
  try {
    const ready = prepare(deps);
    if (!isReady(ready)) return { ...ready, offers: null };
    const run = await runLive<LiveOfferSet>({
      kind: "resolve",
      db,
      actor,
      deps,
      env: ready.env,
      limits: ready.limits,
      runtime: runtimeFor(ready.env, ready.limits, deps),
      // Kilit anahtarı içeriksizdir: ürün kimliği zaten özet; belirteç anahtara girmez.
      flightParts: [request.productId],
      call: (provider) => provider.resolve(request),
    });
    return {
      status: run.status,
      denial: run.denial,
      planReason: run.planReason,
      offers: run.value,
    };
  } catch (error) {
    logFailure("unexpected", error);
    return { ...blank("error"), offers: null };
  }
}
