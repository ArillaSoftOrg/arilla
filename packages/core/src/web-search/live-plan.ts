/**
 * SerpApi plan kapısı (docs/decisions/0322, Faz B): yalnız ÜCRETSİZ plan ve kalan kota varken çağrı.
 *
 * Ücretli plana otomatik geçiş yoktur ve bu kod plan değiştirmez/yükseltmez. SerpApi hesabı "Free Plan" dışında
 * bir şeye döndüyse (ya da plan doğrulanamıyorsa) yeni çağrı YAPILMAZ (fail-closed). Hesap ucu ücretsizdir ve
 * arama sayılmaz (belge/ölçüm: sayaç tutarlıydı; canlı doğrulama Faz E'de).
 *
 * Saf karar (`assessSerpApiPlan`) + önbellekli, tek-uçuşlu kapı (`createPlanGate`). Ağ çağrısı enjekte edilir.
 */
import { LIVE_PLAN_CHECK_TTL_MS, LIVE_PLAN_ERROR_TTL_MS } from "./live-config.ts";
import type { SerpApiAccount } from "./serpapi/client.ts";

export const SERPAPI_FREE_PLAN_NAME = "free plan";
/** Ücretsiz planın aylık arama hakkı; bunun üstünü bildiren hesap ücretsiz plan değildir. */
export const SERPAPI_FREE_PLAN_MONTHLY = 250;

export type PlanBlockReason =
  | "not_free_plan"
  | "unverifiable"
  | "monthly_exhausted"
  | "hourly_exhausted"
  | "account_error";

export type PlanDecision = { ok: true } | { ok: false; reason: PlanBlockReason };

export interface PlanCaps {
  /** Bizim aylık kredi tavanımız (sağlayıcı sayacı bunu aşmışsa durur). */
  monthly: number;
  hourly: number;
}

/**
 * Hesap görünümünden karar. Eksik/belirsiz her alan `unverifiable` (engelle). Sağlayıcı sayacı bizim
 * tavanımızı aştıysa (başka kullanımlar dahil) yeni çağrı yapılmaz.
 */
export function assessSerpApiPlan(account: SerpApiAccount, caps: PlanCaps): PlanDecision {
  if (account.planName === null) return { ok: false, reason: "unverifiable" };
  if (account.planName.trim().toLowerCase() !== SERPAPI_FREE_PLAN_NAME) {
    return { ok: false, reason: "not_free_plan" };
  }
  if (account.perMonth === null || account.left === null || account.usedThisMonth === null) {
    return { ok: false, reason: "unverifiable" };
  }
  if (account.perMonth > SERPAPI_FREE_PLAN_MONTHLY) return { ok: false, reason: "not_free_plan" };
  if (account.left <= 0 || account.usedThisMonth >= caps.monthly) {
    return { ok: false, reason: "monthly_exhausted" };
  }
  if (account.usedThisHour !== null) {
    if (account.usedThisHour >= caps.hourly) return { ok: false, reason: "hourly_exhausted" };
    if (account.hourlyLimit !== null && account.usedThisHour >= account.hourlyLimit) {
      return { ok: false, reason: "hourly_exhausted" };
    }
  }
  return { ok: true };
}

export interface PlanGate {
  check(): Promise<PlanDecision>;
}

export interface PlanGateOptions {
  account: () => Promise<SerpApiAccount>;
  caps: PlanCaps;
  ttlMs?: number;
  errorTtlMs?: number;
  now?: () => number;
}

/**
 * Kısa süreli önbellekli kapı. Aynı anda gelen kontroller tek hesap çağrısına birleşir; hesap ucu hata verirse
 * `account_error` (engelle) ve kısa süre tekrar denenmez.
 */
export function createPlanGate(options: PlanGateOptions): PlanGate {
  const now = options.now ?? (() => Date.now());
  const ttl = options.ttlMs ?? LIVE_PLAN_CHECK_TTL_MS;
  const errorTtl = options.errorTtlMs ?? LIVE_PLAN_ERROR_TTL_MS;
  let cached: { decision: PlanDecision; expires: number } | null = null;
  let inflight: Promise<PlanDecision> | null = null;

  return {
    async check() {
      if (cached && cached.expires > now()) return cached.decision;
      if (inflight) return inflight;
      inflight = (async (): Promise<PlanDecision> => {
        try {
          const decision = assessSerpApiPlan(await options.account(), options.caps);
          cached = { decision, expires: now() + ttl };
          return decision;
        } catch {
          const decision: PlanDecision = { ok: false, reason: "account_error" };
          cached = { decision, expires: now() + errorTtl };
          return decision;
        } finally {
          inflight = null;
        }
      })();
      return inflight;
    },
  };
}
