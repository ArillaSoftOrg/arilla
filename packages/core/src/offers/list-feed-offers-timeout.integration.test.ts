/**
 * Liste sorgusunun sure siniri - gercek Postgres. Yavas sorgu, `offer` tablosunu ayri bir
 * baglantiyla kisa sure kilitleyerek belirlenimci uretilir (kilit beklemesi de
 * `statement_timeout`'a sayilir). Havuz tek baglantiliktir: sizan ya da yarim islemde
 * kalan bir baglanti sonraki sorguyu dusurur.
 */
import type { Database } from "@arilla/db";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import { listFeedOffers } from "./list-feed-offers.ts";

const TIMEOUT_MS = 200;

describe("listFeedOffers - sure siniri", () => {
  let db: Database;
  const previousPoolMax = process.env.DATABASE_POOL_MAX;

  beforeAll(() => {
    process.env.DATABASE_POOL_MAX = "1";
    db = getTestDb();
  });

  afterAll(() => {
    if (previousPoolMax === undefined) delete process.env.DATABASE_POOL_MAX;
    else process.env.DATABASE_POOL_MAX = previousPoolMax;
  });

  async function whileOfferLocked<T>(fn: () => Promise<T>): Promise<T> {
    return withOwnerClient(async (client) => {
      await client.query("BEGIN");
      try {
        await client.query("LOCK TABLE offer IN ACCESS EXCLUSIVE MODE");
        return await fn();
      } finally {
        await client.query("ROLLBACK");
      }
    });
  }

  const connectionState = async () =>
    (
      await db.execute<{ pid: number; timeout: string; seqscan: string }>(sql`
        SELECT pg_backend_pid() AS pid,
               current_setting('statement_timeout') AS timeout,
               current_setting('enable_seqscan') AS seqscan
      `)
    ).rows[0];

  it.each([
    ["aramasiz, en yeni", { kind: "domestic" }],
    ["aramasiz, fiyat, 2. sayfa", { kind: "domestic", sort: "price", page: 2 }],
    ["yurt disi", { kind: "international" }],
    ["aramali", { kind: "domestic", q: "gizli kelime" }],
  ] as const)("%s: zaman asimi bildirilir, baglanti temiz doner", async (_name, input) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const before = await connectionState();

    const page = await whileOfferLocked(() =>
      listFeedOffers(db, input, new Date(), undefined, TIMEOUT_MS),
    );

    expect(page.timedOut).toBe(true);
    expect(page.items).toEqual([]);
    expect(page.hasMore).toBe(false);
    expect(JSON.stringify(log.mock.calls)).not.toContain('sure siniri"');
    log.mockRestore();
    // Ayni tek baglanti: oturum ayarlari sizmadi, islem acik kalmadi, yeni sorgu calisiyor.
    expect(await connectionState()).toEqual(before);
    await expect(listFeedOffers(db, input)).resolves.toMatchObject({ timedOut: false });
  });

  it("sure siniri disindaki hata yutulmaz", async () => {
    await expect(
      listFeedOffers(db, { kind: "domestic" }, new Date(), undefined, -1),
    ).rejects.toThrow();
    await expect(connectionState()).resolves.toBeDefined();
  });
});
