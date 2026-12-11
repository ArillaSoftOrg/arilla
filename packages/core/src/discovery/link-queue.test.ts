/**
 * Link çözümleme kuyruğu taşıma katmanı (karar 0107, 0279): mesaj içeriği ve
 * hata sınıflandırması. Ağ ve Redis yok.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { isRedisUnavailableError } from "../redis/client.ts";
import {
  LINK_RESOLUTION_QUEUE_KEY,
  LinkQueueUnavailableError,
  publishLinkResolution,
} from "./link-queue.ts";

const ID = "0b6d5e3e-7a5b-4c58-9d5e-3f2a1c9e8d11";

describe("publishLinkResolution", () => {
  it("listeye yalnızca request_id bırakır", async () => {
    const redisPush = vi.fn().mockResolvedValue(1);
    await publishLinkResolution(ID, { redisPush });
    expect(redisPush).toHaveBeenCalledWith(LINK_RESOLUTION_QUEUE_KEY, `{"request_id":"${ID}"}`);
  });

  it("varsayılan itici LINK_REDIS_URL istemcisine yazar, genel istemciye değil", async () => {
    vi.resetModules();
    const lpush = vi.fn().mockResolvedValue(1);
    const generalLpush = vi.fn().mockResolvedValue(1);
    vi.doMock("../redis/client.ts", async (importOriginal) => ({
      ...(await importOriginal<typeof import("../redis/client.ts")>()),
      getLinkRedis: () => ({ lpush }),
      getRedis: () => ({ lpush: generalLpush }),
    }));
    try {
      const { publishLinkResolution: publish } = await import("./link-queue.ts");
      await publish(ID);
      expect(lpush).toHaveBeenCalledWith(LINK_RESOLUTION_QUEUE_KEY, `{"request_id":"${ID}"}`);
      expect(generalLpush).not.toHaveBeenCalled();
    } finally {
      vi.doUnmock("../redis/client.ts");
      vi.resetModules();
    }
  });

  it("Python worker ile kuyruk sözleşmesi: aynı anahtar, yük yalnızca request_id", () => {
    const worker = readFileSync(
      new URL("../../../../services/ingest/collect/link/worker.py", import.meta.url),
      "utf8",
    );
    expect(worker).toContain(`QUEUE_KEY = "${LINK_RESOLUTION_QUEUE_KEY}"`);
    expect(worker).toContain('payload["request_id"]');
  });

  it("gönderim hatası mevcut çağıranların tanıdığı geçici kuyruk hatasına çevrilir", async () => {
    const cause = new Error("ağ");
    const error = await publishLinkResolution(ID, {
      redisPush: vi.fn().mockRejectedValue(cause),
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(LinkQueueUnavailableError);
    // charged-search, link-turn ve chat/service `isRedisUnavailableError` ile ayırır.
    expect(isRedisUnavailableError(error)).toBe(true);
    expect((error as LinkQueueUnavailableError).cause).toBe(cause);
  });

  it("hata mesajı kimlik/URL sızdırmaz", async () => {
    const error = await publishLinkResolution(ID, {
      redisPush: vi.fn().mockRejectedValue(new Error("token=gizli")),
    }).catch((e: unknown) => e);
    expect((error as Error).message).not.toContain("gizli");
    expect((error as Error).message).not.toContain(ID);
  });
});
