/**
 * Bosta bekleyen havuz baglantisi sunucu tarafinda sonlandirilinca (57P01) surec dusmemeli ve hata
 * kodla kaydedilmeli — gercek YEREL Postgres. Dinleyici olmasaydi Vitest bunu "Unhandled Error"
 * olarak bildirir ve dosya basarisiz olurdu (CI'da 29 Aralik 2026'da gorulen hata).
 */
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getTestDb, withOwnerClient } from "../test-db.ts";

const APP_NAME = `pool-idle-${randomUUID().slice(0, 8)}`;

afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.DATABASE_APPLICATION_NAME;
});

describe("bosta baglanti kopmasi", () => {
  it("surec ayakta kalir, hata kodu kaydedilir, havuz sonraki sorguda yeni baglanti acar", async () => {
    process.env.DATABASE_APPLICATION_NAME = APP_NAME;
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const db = getTestDb();
    try {
      await db.execute(sql`select 1`);
      // Yalniz bu testin kendi baglantisi (benzersiz application_name) sonlandirilir.
      await withOwnerClient((client) =>
        client.query(
          "select pg_terminate_backend(pid) from pg_stat_activity where application_name = $1",
          [APP_NAME],
        ),
      );
      await vi.waitFor(() => expect(logged).toHaveBeenCalled(), { timeout: 5_000 });
      expect(logged).toHaveBeenCalledWith("[veritabani] bosta baglanti hatasi", "57P01");
      // Havuz kopan baglantiyi atti; yeni sorgu calisir.
      const rows = await db.execute(sql`select 1 as ok`);
      expect(rows.rows[0]).toEqual({ ok: 1 });
    } finally {
      await (db as unknown as { $client: { end(): Promise<void> } }).$client.end();
    }
  });
});
