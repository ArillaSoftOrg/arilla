/**
 * Sohbet aramasinin basarisizlik nedeni ve tekrar stratejisi (karar 0346). Saf; DB, ag, model YOK.
 *
 * Nedenler ayri tutulur, cunku her biri farkli bir sonraki adim ister:
 * - `incomplete`: tam arama bitti ama istege bagli bir adim sure yuzunden kesildi. Kesin "yok" DEGILDIR.
 * - `search_timeout`: tam aramanin kendisi bitmedi.
 * - `service_error`: arama hata verdi.
 * Taramanin tamami bitip urun cikmamasi basarisizlik degildir (`no_results`, saklanir).
 */
export type SearchFailureReason = "incomplete" | "search_timeout" | "service_error";

/**
 * - `standard`: bugunku arama.
 * - `patient`: ayni sorgu, istege bagli adimlara cok daha uzun sure (kesilen tarama tamamlansin).
 * - `narrow`: es anlamlisiz, sinirli tarama; o da bitmezse yalniz fiyatli urunler.
 */
export type SearchStrategy = "standard" | "patient" | "narrow";

/** Gorunum basina toplam arama: ilk deneme + en fazla iki elle tekrar. */
export const MAX_SEARCH_ATTEMPTS = 3;

const REASONS: ReadonlySet<string> = new Set(["incomplete", "search_timeout", "service_error"]);

export interface SearchFailure {
  reason: SearchFailureReason;
  /** Bitmis deneme sayisi. */
  attempt: number;
  /** Simdiye kadar kosulan stratejiler; ayni strateji yalniz `service_error`da tekrarlanir. */
  tried: SearchStrategy[];
}

/** Sonraki denemenin stratejisi; anlamli bir deneme kalmadiysa `null` (dugme gosterilmez). */
export function nextStrategy(failure: SearchFailure): SearchStrategy | null {
  if (failure.attempt >= MAX_SEARCH_ATTEMPTS) return null;
  if (failure.reason === "service_error") return failure.tried.at(-1) ?? "standard";
  const order: SearchStrategy[] =
    failure.reason === "incomplete" ? ["patient", "narrow"] : ["narrow", "patient"];
  return order.find((strategy) => !failure.tried.includes(strategy)) ?? null;
}

/** Snapshot `versions` kaydindan basarisizlik; eski kayitlarda alan yoktur (ilk deneme sayilir). */
export function failureFromVersions(versions: unknown): SearchFailure {
  const raw = (versions ?? {}) as Record<string, unknown>;
  const reason = typeof raw.failure === "string" && REASONS.has(raw.failure) ? raw.failure : null;
  const tried = Array.isArray(raw.tried)
    ? raw.tried.filter(
        (s): s is SearchStrategy => s === "standard" || s === "patient" || s === "narrow",
      )
    : [];
  return {
    reason: (reason ?? "incomplete") as SearchFailureReason,
    attempt: typeof raw.attempt === "number" && raw.attempt >= 1 ? Math.floor(raw.attempt) : 1,
    tried: tried.length > 0 ? tried : ["standard"],
  };
}

/** Geri alma bayragi: `off` iken nitelik dogrulamali ek arama ve yakin-sonuc suzgeci kapanir. */
export function isSearchRecoveryEnabled(
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  return env.CHAT_SEARCH_RECOVERY?.trim().toLowerCase() !== "off";
}
