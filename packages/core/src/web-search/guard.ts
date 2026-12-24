/**
 * Harici ürün arama sağlayıcıları için ORTAK koruma akışı (docs/decisions/0102; 0322 Faz B).
 *
 *   tek-uçuş kilidi -> bütçe ayırma -> kişi limiti -> sağlayıcı çağrısı -> kesinleştirme
 *   -> (kullanım kaydı) -> kilidi bırak
 *
 * Bu dosya Gemini grounding akışından (`service.ts`) olduğu gibi çıkarıldı: sıra, fail-closed davranışı ve
 * iade/kesinleştirme kuralı değişmedi. Sağlayıcıya özgü her şey (bütçe anahtarları, limit biçimi, sonuç tipi,
 * kullanım satırı) çağıranın verdiği adımlardadır; burada sağlayıcı, DB ve model bilgisi YOKTUR.
 *
 * Değişmezler:
 * - Kilit alınamazsa (başkası tutuyor) ya da Redis okunamazsa sağlayıcı ÇAĞRILMAZ.
 * - Bütçe ayrılamazsa ya da ayırma hata verirse sağlayıcı ÇAĞRILMAZ.
 * - Kişi limiti dolarsa ayrılan bütçe iade edilir (`settle(0)`); limit doğrulanamazsa sağlayıcı ÇAĞRILMAZ.
 * - Sağlayıcı çağrıldıysa deneme sayısı kesinleştirilir (hata dönse bile maliyet oluşmuştur).
 * - Kilit her durumda en son bırakılır.
 */
import { createHash } from "node:crypto";
import { pseudonymize } from "../auth/token.ts";
import { getRedis, isRedisUnavailableError } from "../redis/client.ts";

export interface WebSearchActor {
  userId: number | null;
  ip: string | null;
}

export interface WebSearchFlight {
  acquire(key: string, ttlMs: number): Promise<boolean>;
  release(key: string): Promise<void>;
}

/** Varsayılan kilit: Redis `SET NX PX`. İçerik taşımaz. */
export const redisFlight: WebSearchFlight = {
  async acquire(key, ttlMs) {
    return (await getRedis().set(`wsf:${key}`, "1", "PX", ttlMs, "NX")) === "OK";
  },
  async release(key) {
    await getRedis().del(`wsf:${key}`);
  },
};

export function webSearchActorSubject(actor: WebSearchActor): string {
  if (actor.userId !== null) return `user:${actor.userId}`;
  return actor.ip ? `ip:${pseudonymize("websearch", actor.ip.trim())}` : "ip:unknown";
}

/** Aynı kişinin aynı isteği aynı anda ikinci kez ödemesini önleyen kilit anahtarı (içerik yok). */
export function guardFlightKey(...parts: readonly string[]): string {
  return createHash("sha256").update(parts.join("\n")).digest("hex").slice(0, 40);
}

export type GuardDenial = "busy" | "limited" | "unavailable";

/** Ayrılmış bütçe; çağrı sonrası gerçek deneme sayısına çekilir (0 = tamamı iade). */
export interface GuardReservation {
  settle(attempts: number): Promise<void>;
}

export interface GuardContext {
  /**
   * Sağlayıcıya yapılan gerçek deneme sayısı. `execute` çağrıdan SONRA yazar. `null` = bilinmiyor
   * (kesinleştirme yapılmaz; ayrılan bütçe düşmüş kalır, yani muhafazakâr).
   */
  attempts: number | null;
}

export interface GuardSteps<T> {
  flight: WebSearchFlight;
  flightKey: string;
  flightTtlMs: number;
  /**
   * Bütçeyi ayırır. Tavan doluysa `"limited"`, Redis/yapılandırma okunamıyorsa `"unavailable"` döner
   * (fail-closed). Beklenmeyen hata fırlatılabilir; çağıran en üstte yakalar.
   */
  reserve(): Promise<GuardReservation | Extract<GuardDenial, "limited" | "unavailable">>;
  /** Kişi limiti; `false` = dolu ya da doğrulanamadı. Atmamalıdır (fail-closed `false`). */
  allowActor?(): Promise<boolean>;
  deny(reason: GuardDenial): T;
  /** Sağlayıcıyı çağırır; `ctx.attempts`i çağrıdan sonra yazar. */
  execute(ctx: GuardContext): Promise<T>;
  /** Kesinleştirmeden sonra, kilit bırakılmadan önce (ör. `api_usage` yazımı). Yalnız `execute` tamamlanınca. */
  afterSettle?(result: T): Promise<void>;
  onSettleError?(error: unknown): void;
}

export async function runGuarded<T>(steps: GuardSteps<T>): Promise<T> {
  let flightHeld = false;
  try {
    try {
      flightHeld = await steps.flight.acquire(steps.flightKey, steps.flightTtlMs);
    } catch (error) {
      // Redis okunamazsa sağlayıcı çağrılmaz (maliyet kapalı).
      if (!isRedisUnavailableError(error)) throw error;
      return steps.deny("unavailable");
    }
    // Aynı kişi aynı isteği aynı anda ikinci kez başlattı (yenileme, çift sekme).
    if (!flightHeld) return steps.deny("busy");

    const reserved = await steps.reserve();
    if (typeof reserved === "string") return steps.deny(reserved);

    const ctx: GuardContext = { attempts: 0 };
    let result: T;
    try {
      if (steps.allowActor && !(await steps.allowActor())) return steps.deny("limited");
      ctx.attempts = null;
      result = await steps.execute(ctx);
    } finally {
      if (ctx.attempts !== null) {
        await reserved.settle(ctx.attempts).catch((error: unknown) => steps.onSettleError?.(error));
      }
    }
    await steps.afterSettle?.(result);
    return result;
  } finally {
    if (flightHeld) await steps.flight.release(steps.flightKey).catch(() => undefined);
  }
}
