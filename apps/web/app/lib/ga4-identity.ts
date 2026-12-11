import type { Ga4Transport } from "@arilla/core";

/**
 * Karar 0088, 0279: GA4 Data API için sunucu taşıyıcısı. YALNIZCA sunucu
 * (yalnızca yönetim server component'leri içe aktarır).
 *
 * Çalışma ortamı kimliği (OIDC) sağlayıcısı yoktur: kendi sunucumuzda GA4
 * servis hesabı anahtarıyla (`GA4_PRIVATE_KEY`) bağlanılır. `GA4_WIF_AUDIENCE`
 * ile federe kip seçilirse `subjectToken` olmadığı için istek
 * `identity_unavailable` ile kapanır.
 */
/** `/yonetim/trafik` ve genel bakış için GA4 taşıyıcısı. */
export function ga4ServerTransport(): Ga4Transport {
  return {
    fetch: globalThis.fetch.bind(globalThis),
    now: () => Date.now(),
  };
}
