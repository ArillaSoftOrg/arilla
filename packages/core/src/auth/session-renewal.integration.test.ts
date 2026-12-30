/**
 * Karar 0361: kayan 90 gün, 180 gün mutlak sınır, iptal/süre dolumu. Saat `now` ile verilir;
 * gerçek süre beklenmez. Yalnız yerel Postgres.
 */
import type { Database } from "@arilla/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import { deleteSession, renewSessionExpiry, verifySessionToken } from "./session.ts";
import { hashToken } from "./token.ts";

const DAY = 24 * 60 * 60 * 1000;

describe("oturum süresi yenileme - entegrasyon", () => {
  let db: Database;
  const suffix = Date.now();
  let userId = 0;
  let counter = 0;

  beforeAll(async () => {
    db = getTestDb();
    await withOwnerClient(async (client) => {
      const result = await client.query("INSERT INTO app_user (email) VALUES ($1) RETURNING id", [
        `renew-${suffix}@example.test`,
      ]);
      userId = Number(result.rows[0].id);
    });
  });

  afterAll(async () => {
    await withOwnerClient((client) => client.query("DELETE FROM app_user WHERE id = $1", [userId]));
  });

  /** `created`/`expires`: şimdiye göre gün. */
  async function insert(createdDays: number, expiresDays: number) {
    const raw = `renew-${suffix}-${counter++}`;
    const createdAt = new Date(Date.now() + createdDays * DAY);
    const expiresAt = new Date(Date.now() + expiresDays * DAY);
    await withOwnerClient((client) =>
      client.query(
        "INSERT INTO session (user_id, token_hash, created_at, expires_at) VALUES ($1, $2, $3, $4)",
        [userId, hashToken(raw), createdAt, expiresAt],
      ),
    );
    return { raw, createdAt, expiresAt };
  }

  const storedExpiry = (raw: string) =>
    withOwnerClient(async (client) => {
      const res = await client.query("SELECT expires_at FROM session WHERE token_hash = $1", [
        hashToken(raw),
      ]);
      return res.rows[0]?.expires_at as Date | undefined;
    });

  it("kullanılan oturum şimdiden 90 güne uzar; aynı gün ikinci kez yazılmaz", async () => {
    const { raw } = await insert(-10, 80);
    const now = new Date();
    const renewed = await renewSessionExpiry(db, raw, now);
    expect(renewed?.getTime()).toBe(now.getTime() + 90 * DAY);
    expect((await storedExpiry(raw))?.getTime()).toBe(now.getTime() + 90 * DAY);
    expect(await renewSessionExpiry(db, raw, new Date(now.getTime() + 60_000))).toBeNull();
    const nextDay = new Date(now.getTime() + DAY + 1000);
    expect((await renewSessionExpiry(db, raw, nextDay))?.getTime()).toBe(
      nextDay.getTime() + 90 * DAY,
    );
  });

  it("girişten itibaren 180 günü aşmaz", async () => {
    const { raw, createdAt } = await insert(-150, 20);
    const renewed = await renewSessionExpiry(db, raw);
    expect(renewed?.getTime()).toBe(createdAt.getTime() + 180 * DAY);
    // Tavana ulaşınca sonraki günlerde uzamaz.
    expect(await renewSessionExpiry(db, raw, new Date(Date.now() + 5 * DAY))).toBeNull();
  });

  it("180 günden eski oturum, expires_at ileride olsa bile geçersizdir", async () => {
    const { raw } = await insert(-181, 30);
    expect(await verifySessionToken(db, raw)).toBeNull();
    expect(await renewSessionExpiry(db, raw)).toBeNull();
  });

  it("süresi dolmuş oturum canlanmaz", async () => {
    const { raw, expiresAt } = await insert(-91, -1);
    expect(await renewSessionExpiry(db, raw)).toBeNull();
    expect((await storedExpiry(raw))?.getTime()).toBe(expiresAt.getTime());
    expect(await verifySessionToken(db, raw)).toBeNull();
  });

  it("çıkış yapılmış (silinmiş) oturum yeniden kullanılamaz", async () => {
    const { raw } = await insert(-5, 85);
    await deleteSession(db, raw);
    expect(await renewSessionExpiry(db, raw)).toBeNull();
    expect(await verifySessionToken(db, raw)).toBeNull();
  });
});
