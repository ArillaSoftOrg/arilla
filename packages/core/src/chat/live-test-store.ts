/**
 * SADECE TEST: bellek içi `LiveSessionStore`. Redis gibi TTL'i uygular (saat dışarıdan verilir), `take` okur ve siler,
 * `purge` sohbet anahtarlarını siler. Üretim kodu bunu içe aktarmaz.
 */
import type { LiveSessionStore } from "./live-chat.ts";

export interface MemoryLiveStore extends LiveSessionStore {
  keys(): string[];
  /** Kalan ömür (sn); yoksa/süresi dolduysa `null`. */
  ttlOf(key: string): number | null;
  /** Tüm kayıtların mutlak en uzun kalan ömrü (sn). */
  maxTtl(): number;
  clear(): void;
}

export function memoryLiveStore(now: () => number = Date.now): MemoryLiveStore {
  const data = new Map<string, { value: string; expiresAt: number }>();
  const live = (key: string) => {
    const entry = data.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= now()) {
      data.delete(key);
      return null;
    }
    return entry;
  };
  return {
    async put(key, value, ttlSeconds) {
      data.set(key, { value, expiresAt: now() + ttlSeconds * 1000 });
    },
    async get(key) {
      return live(key)?.value ?? null;
    },
    async take(key) {
      const entry = live(key);
      data.delete(key);
      return entry?.value ?? null;
    },
    async purge(conversationId) {
      let removed = 0;
      for (const key of [...data.keys()]) {
        if (key.startsWith(`chatlive:${conversationId}:`) && data.delete(key)) removed++;
      }
      return removed;
    },
    keys: () => [...data.keys()].filter((key) => live(key) !== null),
    ttlOf(key) {
      const entry = live(key);
      return entry ? Math.ceil((entry.expiresAt - now()) / 1000) : null;
    },
    maxTtl() {
      let max = 0;
      for (const key of data.keys()) {
        const ttl = this.ttlOf(key);
        if (ttl !== null && ttl > max) max = ttl;
      }
      return max;
    },
    clear: () => data.clear(),
  };
}
