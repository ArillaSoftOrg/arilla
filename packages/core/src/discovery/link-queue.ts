/**
 * Link çözümleme işinin kuyruğa bırakılması (docs/decisions/0107, 0281).
 *
 * Durumun tek doğrusu PostgreSQL'deki `link_resolution_request` satırıdır, kuyruk
 * yalnızca "çalış" sinyalidir: `queue:link_resolution` listesine LPUSH; Python
 * worker'ı BRPOP ile alır (0014, 0035). Liste `LINK_REDIS_URL`'deki Redis'e
 * yazılır (yoksa `REDIS_URL`); worker'ın dinlediği sunucu ile aynı olmalı (0123).
 *
 * Mesaj yalnızca `{ "request_id": "<uuid>" }`: URL, oturum ve kullanıcı bilgisi
 * kuyruğa girmez. Alan adı Python tarafıyla (`collect/link/worker.py`) elle
 * senkronize edilir.
 */
import { getLinkRedis, RedisUnavailableError } from "../redis/client.ts";

export const LINK_RESOLUTION_QUEUE_KEY = "queue:link_resolution";

/**
 * Kuyruğa bırakılamadı. `RedisUnavailableError`'ın alt sınıfıdır: mevcut çağıranlar
 * (arama hakkı iadesi, sohbet `queue_unavailable` planı) bu tür hatayı zaten geçici
 * altyapı sorunu olarak ele alır.
 */
export class LinkQueueUnavailableError extends RedisUnavailableError {
  constructor(options?: { cause?: unknown }) {
    super("link cozumleme kuyrugu (redis)", options);
    this.name = "LinkQueueUnavailableError";
  }
}

export interface LinkQueueDeps {
  /** Test için: Redis LPUSH yerine. */
  redisPush?: (key: string, value: string) => Promise<unknown>;
}

/**
 * Çözümleme işini kuyruğa bırakır. Başarısızlıkta `LinkQueueUnavailableError`
 * (çağıran satırı `failed`/`queue_unavailable` yapar ve hakkı iade eder).
 */
export async function publishLinkResolution(
  requestId: string,
  deps: LinkQueueDeps = {},
): Promise<void> {
  const payload = { request_id: requestId };
  try {
    const push = deps.redisPush ?? ((key, value) => getLinkRedis().lpush(key, value));
    await push(LINK_RESOLUTION_QUEUE_KEY, JSON.stringify(payload));
  } catch (error) {
    throw new LinkQueueUnavailableError({ cause: error });
  }
}
