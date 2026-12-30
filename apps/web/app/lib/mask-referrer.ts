import { sanitizeReferrer } from "@arilla/core/ga4-measurement";

/**
 * Üçüncü taraf betikler yönlendireni `document.referrer`'dan kendisi okur. Site içi yönlendiren
 * arama metni ya da sohbet kimliği taşıyorsa betik görmeden ÖNCE arındırılmış hâliyle değiştirilir.
 */
export function maskReferrer(origin: string, isSafe: (referrer: string) => boolean) {
  const referrer = document.referrer;
  if (!referrer || new URL(referrer).origin !== origin || isSafe(referrer)) return;
  const clean = sanitizeReferrer(referrer, origin);
  Object.defineProperty(document, "referrer", { configurable: true, get: () => clean });
}
