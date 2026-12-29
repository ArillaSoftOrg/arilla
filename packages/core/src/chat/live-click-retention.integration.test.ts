/**
 * `external_click` 90 gün saklama (karar 0325) — gerçek YEREL Postgres. Silme yalnız dar DEFINER işleviyle olur;
 * uygulama rolü tabloya doğrudan DELETE yapamaz ve 90 günden taze satır hiçbir yolla silinemez.
 */
import { randomUUID } from "node:crypto";
import type { Database } from "@arilla/db";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import {
  EXTERNAL_CLICK_RETENTION_DAYS,
  purgeExpiredExternalClicks,
  purgeExpiredExternalClicksSafely,
} from "./live-click-retention.ts";

const tag = `lr_${randomUUID().replace(/-/g, "").slice(0, 20)}`;
const session = `ret-${Date.now().toString(36)}-aaaa`;
let db: Database;

async function owner<T = Record<string, unknown>>(text: string, params: unknown[] = []) {
  return withOwnerClient(async (client) => (await client.query(text, params)).rows as T[]);
}
async function seed(daysOld: number, n = 1): Promise<void> {
  for (let i = 0; i < n; i++) {
    await owner(
      `INSERT INTO external_click (session_id, provider, live_ref, link_kind, seller_host, created_at)
       VALUES ($1, 'serpapi_google_shopping', $2, 'listed_store', 'magaza.example.com', now() - ($3 || ' days')::interval)`,
      [session, tag, String(daysOld)],
    );
  }
}
const mine = async () =>
  Number(
    (
      await owner<{ n: number }>(
        "SELECT count(*)::int AS n FROM external_click WHERE session_id = $1",
        [session],
      )
    )[0]?.n,
  );

beforeAll(() => {
  db = getTestDb();
});
afterAll(async () => {
  await owner("DELETE FROM external_click WHERE session_id = $1", [session]);
});

describe("external_click 90 gün saklama", () => {
  it("süre sabiti 90 gündür", () => {
    expect(EXTERNAL_CLICK_RETENTION_DAYS).toBe(90);
  });

  it("yalnız 90 günden eski satırlar silinir; taze satırlara dokunulmaz (89 gün korunur, 91 gün silinir)", async () => {
    await seed(0);
    await seed(30);
    await seed(89);
    await seed(91, 2);
    await seed(400);
    expect(await mine()).toBe(6);
    const first = await purgeExpiredExternalClicks(db);
    expect(first.truncated).toBe(false);
    expect(await mine()).toBe(3);
    // Idempotent: ikinci koşu hiçbir şey silmez.
    const second = await purgeExpiredExternalClicks(db);
    expect(second.deleted).toBe(0);
    expect(await mine()).toBe(3);
  });

  it("parti tavanı: küçük partiyle çok satır ertesi koşuya kalır (truncated)", async () => {
    await seed(120, 5);
    const r = await purgeExpiredExternalClicks(db, { batchSize: 2, maxBatches: 2 });
    expect(r).toEqual({ deleted: 4, truncated: true });
    const rest = await purgeExpiredExternalClicks(db);
    expect(rest.deleted).toBeGreaterThanOrEqual(1);
    expect(await mine()).toBe(3);
  });

  it("uygulama rolü tabloya doğrudan DELETE/TRUNCATE yapamaz (yalnız ekleme korunur)", async () => {
    await seed(120);
    await expect(
      db.execute(sql`DELETE FROM external_click WHERE session_id = ${session}`),
    ).rejects.toThrow();
    await expect(db.execute(sql`TRUNCATE external_click`)).rejects.toThrow();
    expect(await mine()).toBe(4);
    await purgeExpiredExternalClicks(db);
  });

  it("işlev geçersiz parti büyüklüğünü reddeder; EXECUTE PUBLIC'te değil", async () => {
    await expect(db.execute(sql`SELECT purge_external_click(0)`)).rejects.toThrow();
    await expect(db.execute(sql`SELECT purge_external_click(10001)`)).rejects.toThrow();
    const acl = await owner<{ pub: boolean; app: boolean; definer: boolean }>(
      `SELECT has_function_privilege('public', 'purge_external_click(integer)', 'EXECUTE') AS pub,
              has_function_privilege('arilla_app', 'purge_external_click(integer)', 'EXECUTE') AS app,
              (SELECT prosecdef FROM pg_proc WHERE proname = 'purge_external_click') AS definer`,
    );
    expect(acl[0]).toEqual({ pub: false, app: true, definer: true });
  });

  it("güvenli sarmalayıcı hata yutmaz: işlev yoksa failed kodu döner, fırlatmaz", async () => {
    const broken = {
      execute: async () => {
        throw Object.assign(new Error("x"), { code: "42883" });
      },
    };
    const r = await purgeExpiredExternalClicksSafely(broken as never);
    expect(r).toEqual({ deleted: 0, truncated: false, failed: "42883" });
  });
});
