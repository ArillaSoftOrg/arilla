/**
 * Karar 0370: kullanıcının kendi oturumlarını görmesi ve kapatması. Yetkilendirme sınırı (başka
 * hesaba dokunulamaz), mevcut oturumun korunması ve yeniden doğrulama. Yalnız yerel Postgres/Redis.
 */
import type { Database } from "@arilla/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import { InvalidCredentialsError } from "./password-errors.ts";
import { hashPassword } from "./password-hash.ts";
import { RateLimitExceededError } from "./rate-limit.ts";
import { verifySessionToken } from "./session.ts";
import {
  confirmSessionAction,
  listOwnSessions,
  revokeOtherSessions,
  revokeOwnSession,
  SessionReauthRequiredError,
  sessionConfirmationFor,
} from "./session-management.ts";
import { generateRawToken, hashToken } from "./token.ts";

const HOUR = 60 * 60 * 1000;
const PASSWORD = "Mavi-Kedi-Pazar-42";

describe("oturum yönetimi - entegrasyon", () => {
  let db: Database;
  const suffix = Date.now();
  const userIds: number[] = [];

  beforeAll(() => {
    db = getTestDb();
  });

  afterAll(async () => {
    await withOwnerClient(async (client) => {
      await client.query("DELETE FROM admin_audit_event WHERE actor_user_id = ANY($1)", [userIds]);
      await client.query("DELETE FROM app_user WHERE id = ANY($1)", [userIds]);
    });
  });

  async function createUser(role = "user", password?: string): Promise<number> {
    const hash = password ? await hashPassword(password) : null;
    return withOwnerClient(async (client) => {
      const res = await client.query(
        "INSERT INTO app_user (email, role) VALUES ($1, $2) RETURNING id",
        [`sessions-${suffix}-${userIds.length}@example.test`, role],
      );
      const id = Number(res.rows[0].id);
      userIds.push(id);
      if (hash) {
        await client.query(
          "INSERT INTO password_credential (user_id, password_hash) VALUES ($1, $2)",
          [id, hash],
        );
      }
      return id;
    });
  }

  async function addSession(userId: number, userAgent: string | null = null, expiresIn = HOUR) {
    const raw = generateRawToken();
    const id = await withOwnerClient(async (client) => {
      const res = await client.query(
        `INSERT INTO session (user_id, token_hash, user_agent, ip, expires_at)
         VALUES ($1, $2, $3, '203.0.113.7', $4) RETURNING id`,
        [userId, hashToken(raw), userAgent, new Date(Date.now() + expiresIn)],
      );
      return res.rows[0].id as string;
    });
    return { raw, id };
  }

  const count = (sql: string, userId: number) =>
    withOwnerClient(async (client) => (await client.query(sql, [userId])).rows[0].n as number);
  const sessions = (userId: number) =>
    count("SELECT count(*)::int AS n FROM session WHERE user_id = $1", userId);
  const revokedEvents = (userId: number) =>
    count(
      "SELECT count(*)::int AS n FROM auth_event WHERE user_id = $1 AND kind = 'session_revoked'",
      userId,
    );

  it("yalnız kendi geçerli oturumlarını listeler; mevcut olan işaretli ve ilk sırada", async () => {
    const me = await createUser();
    const other = await createUser();
    const phone = await addSession(me, "ManiCepte/1.0.0 (android 36) Mobile");
    const current = await addSession(
      me,
      "Mozilla/5.0 (Macintosh; Intel Mac OS X) AppleWebKit/537.36 Chrome/140 Safari/537.36",
    );
    await addSession(me, null, -HOUR); // süresi dolmuş
    await addSession(other);

    const list = await listOwnSessions(db, { id: me, role: "user", sessionId: current.id });
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({
      current: true,
      mobileApp: false,
      deviceClass: "desktop",
      browserFamily: "chrome",
    });
    expect(list[1]).toMatchObject({ current: false, mobileApp: true, deviceClass: "mobile" });

    // Kimlik, token özeti, IP ya da ham user agent dışarı çıkmaz.
    const exposed = JSON.stringify(list);
    for (const secret of [current.id, phone.id, current.raw, hashToken(current.raw)]) {
      expect(exposed).not.toContain(secret);
    }
    expect(exposed).not.toContain("203.0.113.7");
    expect(exposed).not.toContain("Mozilla");
  });

  it("tek oturum kapatma yalnız onu kapatır ve olay yazar", async () => {
    const me = await createUser();
    const current = await addSession(me);
    const a = await addSession(me);
    const b = await addSession(me);
    const owner = { id: me, role: "user" as const, sessionId: current.id };
    const [aRef] = (await listOwnSessions(db, { ...owner, sessionId: a.id })).map((s) => s.ref);

    expect(await revokeOwnSession(db, owner, aRef)).toBe(true);
    expect(await verifySessionToken(db, a.raw)).toBeNull();
    expect((await verifySessionToken(db, b.raw))?.id).toBe(me);
    expect((await verifySessionToken(db, current.raw))?.id).toBe(me);
    expect(await revokedEvents(me)).toBe(1);
    // İkinci kez: zaten kapalı.
    expect(await revokeOwnSession(db, owner, aRef)).toBe(false);
    expect(await revokedEvents(me)).toBe(1);
  });

  it("başka hesabın ref'i, satır kimliği, token ve mevcut oturum reddedilir", async () => {
    const me = await createUser();
    const victim = await createUser();
    const current = await addSession(me);
    const target = await addSession(victim);
    const owner = { id: me, role: "user" as const, sessionId: current.id };
    const victimRef = (
      await listOwnSessions(db, { id: victim, role: "user", sessionId: target.id })
    )[0]?.ref;
    const ownCurrentRef = (await listOwnSessions(db, owner))[0]?.ref;

    for (const ref of [
      victimRef,
      target.id,
      target.raw,
      hashToken(target.raw),
      ownCurrentRef,
      "",
      null,
      { ref: victimRef },
    ]) {
      expect(await revokeOwnSession(db, owner, ref)).toBe(false);
    }
    expect(await sessions(me)).toBe(1);
    expect(await sessions(victim)).toBe(1);
    expect(await revokedEvents(victim)).toBe(0);
  });

  it("diğer oturumlar kapanır; mevcut oturum ve başka hesap kalır, sayı yalnız geçerli olanlar", async () => {
    const me = await createUser();
    const other = await createUser();
    const current = await addSession(me);
    const a = await addSession(me);
    await addSession(me);
    await addSession(me, null, -HOUR);
    const foreign = await addSession(other);
    const owner = { id: me, role: "user" as const, sessionId: current.id };

    expect(await revokeOtherSessions(db, owner)).toBe(2);
    expect(await sessions(me)).toBe(1);
    expect((await verifySessionToken(db, current.raw))?.id).toBe(me);
    expect(await verifySessionToken(db, a.raw)).toBeNull();
    expect((await verifySessionToken(db, foreign.raw))?.id).toBe(other);
    expect(await revokeOtherSessions(db, owner)).toBe(0);
  });

  it("mevcut oturum bilinmiyorsa hiçbir şey silinmez", async () => {
    const me = await createUser();
    await addSession(me);
    await expect(revokeOtherSessions(db, { id: me, role: "user" })).rejects.toThrow();
    await expect(revokeOwnSession(db, { id: me, role: "user" }, "x")).rejects.toThrow();
    expect(await sessions(me)).toBe(1);
  });

  it("personelin kendi kapatması denetim kaydına yazılır", async () => {
    const admin = await createUser("admin");
    const current = await addSession(admin);
    await addSession(admin);
    await revokeOtherSessions(db, { id: admin, role: "admin", sessionId: current.id });
    expect(
      await count(
        "SELECT count(*)::int AS n FROM admin_audit_event WHERE actor_user_id = $1 AND action = 'sessions.revoke_own'",
        admin,
      ),
    ).toBe(1);
  });

  describe("yeniden doğrulama", () => {
    const fresh = () => new Date(Date.now() - 30 * 60 * 1000);
    const stale = () => new Date(Date.now() - 2 * HOUR);

    it("son 1 saatte giriş yeter; eskisinde şifre, şifresiz hesapta yeniden giriş", async () => {
      const withPassword = await createUser("user", PASSWORD);
      const without = await createUser();
      const user = (id: number, at: Date) => ({ id, role: "user" as const, sessionCreatedAt: at });

      expect(await sessionConfirmationFor(db, user(without, fresh()))).toBe("none");
      expect(await sessionConfirmationFor(db, user(withPassword, stale()))).toBe("password");
      expect(await sessionConfirmationFor(db, user(without, stale()))).toBe("reauth");

      await confirmSessionAction(db, user(without, fresh()), undefined);
      await confirmSessionAction(db, user(withPassword, stale()), PASSWORD);
      await expect(
        confirmSessionAction(db, user(withPassword, stale()), undefined),
      ).rejects.toBeInstanceOf(SessionReauthRequiredError);
      await expect(
        confirmSessionAction(db, user(withPassword, stale()), "yanlis-sifre-123"),
      ).rejects.toBeInstanceOf(InvalidCredentialsError);
      await expect(
        confirmSessionAction(db, user(without, stale()), PASSWORD),
      ).rejects.toBeInstanceOf(SessionReauthRequiredError);
      // Oturum yaşı bilinmiyorsa taze sayılmaz.
      await expect(confirmSessionAction(db, { id: without }, undefined)).rejects.toBeInstanceOf(
        SessionReauthRequiredError,
      );
    });

    it("personel eski oturumda şifreyle geçemez", async () => {
      const admin = await createUser("admin", PASSWORD);
      await expect(
        confirmSessionAction(db, { id: admin, sessionCreatedAt: stale() }, PASSWORD),
      ).rejects.toBeInstanceOf(SessionReauthRequiredError);
    });

    it("şifre denemesi 15 dakikada 5 ile sınırlı", async () => {
      const me = await createUser("user", PASSWORD);
      const user = { id: me, sessionCreatedAt: stale() };
      for (let i = 0; i < 5; i++) {
        await expect(confirmSessionAction(db, user, "yanlis-sifre-123")).rejects.toBeInstanceOf(
          InvalidCredentialsError,
        );
      }
      await expect(confirmSessionAction(db, user, PASSWORD)).rejects.toBeInstanceOf(
        RateLimitExceededError,
      );
    });
  });
});
