import { getHomeDiscoverFeed, type HomepageProduct, todaySlotDate } from "@arilla/core";
import { getDatabase } from "@arilla/db";

/** Havuz günlüktür; DB'yi her istekte yormamak için süreç içinde kısa süre tutulur. */
const TTL_MS = 10 * 60 * 1000;
let cache: { day: string; expires: number; items: HomepageProduct[] } | null = null;
let inflight: Promise<HomepageProduct[]> | null = null;

/**
 * Ana sayfa Keşfet havuzu (karar 0264): kategori ve 250 TL kuralları sorgu seviyesindedir
 * (`getHomeDiscoverFeed`). Hata/boş: boş liste (kurallar gevşetilmez, eski seçime düşülmez).
 * Başarılı sonuç 10 dk bellekte tutulur; eşzamanlı istekler tek sorguyu paylaşır.
 */
export async function loadHomeDiscoverFeed(): Promise<HomepageProduct[]> {
  const day = todaySlotDate();
  if (cache && cache.day === day && cache.expires > Date.now()) return cache.items;
  inflight ??= (async () => {
    try {
      const items = await getHomeDiscoverFeed(getDatabase(), day);
      cache = { day, expires: Date.now() + TTL_MS, items };
      return items;
    } catch (error) {
      const code =
        error instanceof Error
          ? `${error.name}${"code" in error ? `:${String(error.code)}` : ""}`
          : "unknown";
      console.warn(`[anasayfa] kesfet havuzu sorgusu basarisiz, bos liste ile devam (${code})`);
      return cache?.items ?? [];
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

/** Yalnız testler için: süreç içi önbelleği boşaltır. */
export function resetHomeDiscoverFeedCacheForTests(): void {
  cache = null;
  inflight = null;
}
