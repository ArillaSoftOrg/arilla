/**
 * Yonetim oturumu politikasi (karar 0044; sureler ve ayrim karar 0361). Yonetim yetkisi normal
 * oturumun ustunde ayri bir penceredir; sona ermesi site oturumunu SILMEZ:
 *
 * - En uzun omur: son kimlik dogrulamasindan itibaren 7 gun.
 * - Hareketsizlik: konsoldaki son gercek etkilesimden itibaren 24 saat
 *   (`session.admin_last_active_at`, yoksa giris ani). Normal site istekleri ve arka plan
 *   istekleri bu saati ILERLETMEZ.
 * - Taze giris: kritik mutasyonlar giristen itibaren 1 saat icinde.
 *
 * Rol her istekte veritabanindan okunur. Bu dosya saf fonksiyonlardan ibarettir.
 */
import { safeRedirectPath } from "../auth/safe-redirect.ts";

export const ADMIN_SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
export const ADMIN_IDLE_TIMEOUT_MS = 24 * 60 * 60 * 1000;
export const FRESH_AUTH_MAX_AGE_MS = 60 * 60 * 1000;

export const ADMIN_HOME_PATH = "/yonetim";
/**
 * Ayri yonetim giris ekrani. (`access/product-access.ts` `ADMIN_LOGIN_PATH`
 * ise karar 0043 geregi "Admin Girisi" baglantisidir: `/giris?next=/yonetim`.)
 */
export const ADMIN_LOGIN_PAGE_PATH = "/yonetim/giris";

export type AdminSessionState = "ok" | "expired" | "idle";

export function evaluateAdminSession(
  session: { createdAt?: Date; adminActiveAt?: Date | null },
  now: Date = new Date(),
): AdminSessionState {
  // Zaman bilgisi olmayan oturum guvenli tarafta kalir: yeniden giris.
  if (!session.createdAt) return "expired";
  if (now.getTime() - session.createdAt.getTime() > ADMIN_SESSION_MAX_AGE_MS) return "expired";
  const activeAt = session.adminActiveAt ?? session.createdAt;
  if (now.getTime() - activeAt.getTime() > ADMIN_IDLE_TIMEOUT_MS) return "idle";
  return "ok";
}

export function isFreshAuth(createdAt: Date | undefined, now: Date = new Date()): boolean {
  return createdAt !== undefined && now.getTime() - createdAt.getTime() <= FRESH_AUTH_MAX_AGE_MS;
}

export function isAdminPath(path: string): boolean {
  return path === ADMIN_HOME_PATH || path.startsWith(`${ADMIN_HOME_PATH}/`);
}

/** Yonetim girisi sonrasi hedef: yalnizca guvenli bir `/yonetim` yolu, degilse `/yonetim`. */
export function safeAdminNext(raw: unknown): string {
  const path = safeRedirectPath(raw);
  return isAdminPath(path) ? path : ADMIN_HOME_PATH;
}

/** Yeniden giris nedeni (`/yonetim/giris?neden=`): kullaniciya aciklama icin. */
export type AdminLoginReason = "sure" | "bosta" | "yeniden";

export function adminLoginPath(next: unknown, reason?: AdminLoginReason): string {
  const params = new URLSearchParams();
  const target = safeAdminNext(next);
  if (target !== ADMIN_HOME_PATH) params.set("next", target);
  if (reason) params.set("neden", reason);
  const query = params.toString();
  return query ? `${ADMIN_LOGIN_PAGE_PATH}?${query}` : ADMIN_LOGIN_PAGE_PATH;
}
