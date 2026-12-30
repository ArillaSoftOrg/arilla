/**
 * Normal oturum suresi (karar 0361): kullanim surdukce kayan pencere, giristen itibaren mutlak tavan.
 * Cerez `Max-Age` ve `session.expires_at` ayni hesaptan cikar. Saf fonksiyonlar.
 */
const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_WINDOW_DAYS = 90;

export const SESSION_ABSOLUTE_MAX_MS = 180 * DAY_MS;
/** Pencere en fazla gunde bir ileri alinir: sicak satir yazimi ve cerez yeniden yazimi sinirli kalir. */
export const SESSION_RENEW_INTERVAL_MS = DAY_MS;

/** `SESSION_TTL_DAYS` (varsayilan 90); gecersiz deger varsayilana, buyuk deger mutlak tavana iner. */
export function sessionWindowMs(env: Record<string, string | undefined> = process.env): number {
  const days = Number(env.SESSION_TTL_DAYS || DEFAULT_WINDOW_DAYS);
  const window = Number.isFinite(days) && days > 0 ? days * DAY_MS : DEFAULT_WINDOW_DAYS * DAY_MS;
  return Math.min(window, SESSION_ABSOLUTE_MAX_MS);
}
