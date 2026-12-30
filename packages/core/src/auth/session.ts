/**
 * Oturum dogrulama ve sonlandirma. `apps/web/app/lib/dal.ts` buradaki
 * `verifySessionToken`'i cerezden okudugu ham token ile cagirir - Next.js
 * authentication rehberinin DAL deseni, `cookies()` erisimi apps/web'de kalir.
 *
 * 0049: giris/cikis gecmisi (`auth_event`) ve kullanici ozeti burada, oturum
 * yazimiyla AYNI islemde uretilir. Yeni tablolara IP ve ham user agent
 * yazilmaz; `session` satiri mevcut alanlarini (oturum omru boyunca) korur.
 */

import { type AuthEventProvider, appUser, type Database, session } from "@arilla/db";
import { and, eq, sql } from "drizzle-orm";
import { ensureEarlyAccess } from "../access/early-access.ts";
import { shouldJoinEarlyAccess } from "../access/product-access.ts";
import { applySignupConsentDefaults } from "../account/onboarding.ts";
import { recordSessionEnd, recordSignIn, type SessionEndKind } from "../activity/auth-events.ts";
import { EMPTY_REQUEST_CONTEXT, type RequestContext } from "../activity/request-context.ts";
import { touchLastActive } from "../activity/summary.ts";
import { ADMIN_IDLE_TIMEOUT_MS, ADMIN_SESSION_MAX_AGE_MS } from "../admin/session-policy.ts";
import {
  SESSION_ABSOLUTE_MAX_MS,
  SESSION_RENEW_INTERVAL_MS,
  sessionWindowMs,
} from "./session-lifetime.ts";
import { generateRawToken, hashToken } from "./token.ts";
import type { SessionUser, UserRole } from "./types.ts";

export interface CreateSessionInput {
  userId: number;
  role: UserRole;
  ip: string | null;
  userAgent: string | null;
  /** 0049: giris yontemi (`auth_event.provider`). */
  provider: AuthEventProvider;
  /** 0049: hesap bu islemde mi acildi (`sign_up` olayi). */
  isNewUser: boolean;
  /** 0370: yalniz mobil devir verir; kaynak oturumun kimlik dogrulama ani. */
  authenticatedAt?: Date;
  /** 0049: kaba istek baglami; verilmezse bos. */
  context?: RequestContext;
}

/**
 * Dort giris yolunun (e-posta, Google, Apple, telefon) ortak son adimi.
 * Urune erisemeyen kullanici (lansman oncesi normal kullanici) ayni
 * transaction'da erken erisim listesine yazilir; tekrar giriste satir
 * zaten vardir, yeni satir olusmaz (`ensureEarlyAccess`).
 */
export async function createSessionForUser(
  db: Pick<Database, "insert" | "execute">,
  input: CreateSessionInput,
): Promise<string> {
  if (shouldJoinEarlyAccess({ role: input.role })) {
    await ensureEarlyAccess(db, input.userId);
  }

  const context = input.context ?? EMPTY_REQUEST_CONTEXT;
  const rawSessionToken = generateRawToken();
  const sessionExpiresAt = new Date(Date.now() + sessionWindowMs());

  const inserted = await db
    .insert(session)
    .values({
      userId: input.userId,
      tokenHash: hashToken(rawSessionToken),
      userAgent: input.userAgent,
      ip: input.ip,
      expiresAt: sessionExpiresAt,
      authenticatedAt: input.authenticatedAt,
      deviceClass: context.deviceClass,
      browserFamily: context.browserFamily,
      countryCode: context.countryCode,
    })
    .returning({ id: session.id });
  const sessionId = inserted[0]?.id;
  if (!sessionId) throw new Error("oturum olusturulamadi");

  await recordSignIn(db, {
    userId: input.userId,
    provider: input.provider,
    isNewUser: input.isNewUser,
    sessionId,
    context,
  });

  // 0060: yeni hesapta kişiselleştirme ve anonim keşif varsayılan AÇIK.
  if (input.isNewUser) await applySignupConsentDefaults(db, input.userId);

  return rawSessionToken;
}

/** `session.last_used_at` yazimlari arasindaki en kisa aralik. */
export const SESSION_TOUCH_INTERVAL_MS = 60 * 1000;

export async function verifySessionToken(
  db: Database,
  rawToken: string,
): Promise<SessionUser | null> {
  const tokenHash = hashToken(rawToken);

  const rows = await db
    .select({
      sessionId: session.id,
      expiresAt: session.expiresAt,
      sessionCreatedAt: session.createdAt,
      sessionAuthenticatedAt: session.authenticatedAt,
      sessionLastUsedAt: session.lastUsedAt,
      sessionAdminActiveAt: session.adminLastActiveAt,
      userId: appUser.id,
      publicId: appUser.publicId,
      email: appUser.email,
      displayName: appUser.displayName,
      avatarUrl: appUser.avatarUrl,
      role: appUser.role,
    })
    .from(session)
    .innerJoin(appUser, eq(appUser.id, session.userId))
    .where(eq(session.tokenHash, tokenHash))
    .limit(1);

  const row = rows[0];
  if (
    !row ||
    row.expiresAt.getTime() < Date.now() ||
    row.sessionCreatedAt.getTime() + SESSION_ABSOLUTE_MAX_MS < Date.now()
  ) {
    return null;
  }

  const now = new Date();
  // Sicak satir yazimi: sohbet 700 ms'de bir yokladigi icin her istekte UPDATE
  // atilmaz. En fazla dakikada bir yazilir; yonetim bosta kalma karari (30 dk)
  // en fazla bu kadar erken duser — guvenli taraf.
  if (now.getTime() - row.sessionLastUsedAt.getTime() >= SESSION_TOUCH_INTERVAL_MS) {
    await db.update(session).set({ lastUsedAt: now }).where(eq(session.id, row.sessionId));
  }
  // 0049: "son aktif" en fazla 15 dakikada bir yazilir; bu oturumun onceki
  // kullanimi yeniyse sorgu bile atilmaz.
  await touchLastActive(db, { userId: row.userId, previousUse: row.sessionLastUsedAt, now });

  return {
    id: row.userId,
    publicId: row.publicId,
    email: row.email,
    displayName: row.displayName,
    avatarUrl: row.avatarUrl,
    role: row.role,
    // 0370: taze giris ve yonetim penceresi dogrulama anindan sayilir; devir bunu yenilemez.
    sessionCreatedAt: row.sessionAuthenticatedAt ?? row.sessionCreatedAt,
    sessionId: row.sessionId,
    // Yonetim hareketsizligi: yalniz konsoldaki gercek etkilesim yazar (karar 0361).
    sessionAdminActiveAt: row.sessionAdminActiveAt,
  };
}

/**
 * Kayan sure (karar 0361): gecerli oturumun sonunu `simdi + pencere`ye tasir, giristen itibaren
 * mutlak tavani asmaz. Tek kosullu UPDATE: silinmis, suresi dolmus ya da son gun icinde yenilenmis
 * oturumda satir donmez. Donen deger yeni `expires_at`; cagiran cerezi ayni ana kadar yazar.
 */
export async function renewSessionExpiry(
  db: Database,
  rawToken: string,
  now: Date = new Date(),
): Promise<Date | null> {
  const nowSql = sql`${now.toISOString()}::timestamptz`;
  const target = sql`LEAST(
    ${new Date(now.getTime() + sessionWindowMs()).toISOString()}::timestamptz,
    ${session.createdAt} + make_interval(secs => ${SESSION_ABSOLUTE_MAX_MS / 1000})
  )`;
  const rows = await db
    .update(session)
    .set({ expiresAt: target })
    .where(
      and(
        eq(session.tokenHash, hashToken(rawToken)),
        sql`${session.expiresAt} > ${nowSql}`,
        sql`${target} > ${session.expiresAt} + make_interval(secs => ${SESSION_RENEW_INTERVAL_MS / 1000})`,
      ),
    )
    .returning({ expiresAt: session.expiresAt });
  return rows[0]?.expiresAt ?? null;
}

/**
 * Yonetim konsolunda gercek kullanici etkilesimi. Suresi dolmus yonetim oturumunu CANLANDIRMAZ:
 * kosul ayni UPDATE icindedir. `false`: yonetim yetkisi bu oturumda sona ermis.
 */
export async function touchAdminActivity(
  db: Database,
  sessionId: string,
  now: Date = new Date(),
): Promise<boolean> {
  const at = (ms: number) => sql`${new Date(ms).toISOString()}::timestamptz`;
  const rows = await db
    .update(session)
    .set({ adminLastActiveAt: now })
    .where(
      and(
        eq(session.id, sessionId),
        sql`COALESCE(${session.authenticatedAt}, ${session.createdAt}) >= ${at(now.getTime() - ADMIN_SESSION_MAX_AGE_MS)}`,
        sql`COALESCE(${session.adminLastActiveAt}, ${session.createdAt}) >= ${at(now.getTime() - ADMIN_IDLE_TIMEOUT_MS)}`,
      ),
    )
    .returning({ id: session.id });
  return rows.length > 0;
}

/**
 * Cikis: yalnizca bu cihazin oturumu silinir (`apps/web/app/cikis-actions.ts`).
 * `kind`: kullanicinin kendi cikisi `sign_out`; yonetim oturum politikasinin
 * sonlandirmasi `session_revoked` (`apps/web/app/lib/dal.ts`). Olay oturum
 * silmeyle ayni islemde yazilir; oturum yoksa (zaten silinmis) olay da yok.
 */
export async function deleteSession(
  db: Database,
  rawToken: string,
  kind: SessionEndKind = "sign_out",
): Promise<void> {
  await db.transaction(async (tx) => {
    const deleted = await tx
      .delete(session)
      .where(eq(session.tokenHash, hashToken(rawToken)))
      .returning({ id: session.id, userId: session.userId });
    const row = deleted[0];
    if (row) {
      await recordSessionEnd(tx, { userId: row.userId, sessionId: row.id, kind });
    }
  });
}

/**
 * Tum cihazlardan cikis: kullanicinin butun oturumlari silinir. Silinen
 * oturum sayisini dondurur. `userId` yalnizca dogrulanmis oturumdan gelmelidir.
 * Her silinen oturum icin `session_revoked` yazilir.
 */
export async function deleteAllSessionsForUser(db: Database, userId: number): Promise<number> {
  return db.transaction((tx) => revokeAllSessionsInTx(tx, userId));
}

/**
 * `deleteAllSessionsForUser`'in çağıranın işlemi içindeki hâli: oturumları
 * siler ve her biri için `session_revoked` yazar. Denetim kaydıyla aynı
 * işlemde oturum kapatan yollar (karar 0050, `admin/security.ts`) bunu
 * kullanır; olay kaydı atlanmaz.
 */
export async function revokeAllSessionsInTx(
  tx: Pick<Database, "delete" | "insert">,
  userId: number,
): Promise<number> {
  const deleted = await tx
    .delete(session)
    .where(and(eq(session.userId, userId)))
    .returning({ id: session.id });
  for (const row of deleted) {
    await recordSessionEnd(tx, { userId, sessionId: row.id, kind: "session_revoked" });
  }
  return deleted.length;
}
