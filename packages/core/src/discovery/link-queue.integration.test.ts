/**
 * Karar 0107, 0281: `enqueueLinkResolution` kuyruk satır davranışı - gerçek
 * Postgres, sahte kuyruk. Redis gerekmez.
 */
import type { Database } from "@arilla/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { isRedisUnavailableError } from "../redis/client.ts";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import { LINK_RESOLUTION_QUEUE_KEY } from "./link-queue.ts";
import { enqueueLinkResolution } from "./link-resolution.ts";

const HOST = "https://link-kuyruk-entegrasyon.example";

async function cleanup(): Promise<void> {
  await withOwnerClient((client) =>
    client.query("DELETE FROM link_resolution_request WHERE normalized_url LIKE $1", [`${HOST}%`]),
  );
}

const input = (path: string) => ({
  urlRaw: `${HOST}${path}`,
  sessionId: "entegrasyon",
  userId: null,
});

describe("enqueueLinkResolution kuyruk davranışı", () => {
  let db: Database;

  beforeAll(async () => {
    db = getTestDb();
    await cleanup();
  });
  afterAll(cleanup);

  it("redis: eski davranış - listeye aynı biçimde bırakılır", async () => {
    const redisPush = vi.fn().mockResolvedValue(1);
    const { requestId } = await enqueueLinkResolution(db, input("/urun/b"), {
      queue: { redisPush },
    });
    expect(redisPush).toHaveBeenCalledWith(
      LINK_RESOLUTION_QUEUE_KEY,
      JSON.stringify({ request_id: requestId }),
    );
  });

  it("önbellek isabetinde kuyruğa ikinci kez yazılmaz", async () => {
    const redisPush = vi.fn().mockResolvedValue(1);
    await enqueueLinkResolution(db, input("/urun/c"), { queue: { redisPush } });
    redisPush.mockClear();
    const again = await enqueueLinkResolution(db, input("/urun/c"), { queue: { redisPush } });
    expect(again.reused).toBe(true);
    expect(redisPush).not.toHaveBeenCalled();
  });

  it("gönderim başarısızsa satır 'failed/queue_unavailable' olur ve hata geçici sayılır", async () => {
    const failing = vi.fn().mockRejectedValue(new Error("kuyruk yok"));
    const error = await enqueueLinkResolution(db, input("/urun/hata"), {
      queue: { redisPush: failing },
    }).catch((e: unknown) => e);
    expect(isRedisUnavailableError(error)).toBe(true);

    // Geçici kod: aynı adrese hemen yeniden denemek önbelleğe takılmaz.
    const retry = await enqueueLinkResolution(db, input("/urun/hata"), {
      queue: { redisPush: vi.fn().mockResolvedValue(1) },
    });
    expect(retry.reused).toBe(false);
  });
});
