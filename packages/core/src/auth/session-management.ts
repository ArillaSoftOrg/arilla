/**
 * Kullanıcının kendi oturumlarını görmesi ve kapatması (karar 0370).
 *
 * Her fonksiyondaki `userId` yalnızca doğrulanmış oturumdan gelmelidir; bütün okuma ve silmeler bu
 * kimliğe bağlıdır. Oturum satır kimliği ve token özeti dışarı ÇIKMAZ: arayüz bir oturumu yalnızca
 * `ref` ile gösterir. `ref` kullanıcıya bağlı HMAC'tir, giriş için kullanılamaz ve başka kullanıcının
 * oturumuna çözülmez.
 */
import { appUser, type Database, passwordCredential, session } from "@arilla/db";
import { and, eq, gt, ne, sql } from "drizzle-orm";
import { recordSessionEnd } from "../activity/auth-events.ts";
import { classifyBrowser, classifyDevice } from "../activity/request-context.ts";
import { recordAdminEvent } from "../admin/audit.ts";
import { hasCapability } from "../admin/capabilities.ts";
import { isFreshAuth } from "../admin/session-policy.ts";
import { isStaffRole } from "./email-password.ts";
import { InvalidCredentialsError } from "./password-errors.ts";
import { burnPasswordVerification, verifyPassword } from "./password-hash.ts";
import { checkPasswordChangeRateLimit } from "./password-rate-limit.ts";
import { SESSION_ABSOLUTE_MAX_MS } from "./session-lifetime.ts";
import { pseudonymize } from "./token.ts";
import type { UserRole } from "./types.ts";

/** Mobil uygulamanın `User-Agent` öneki (`apps/mobile/src/lib/api.ts`). */
const MOBILE_APP_AGENT = /^ManiCepte\//;

/** Doğrulanmış oturum (`verifySessionToken` sonucu). */
export interface SessionOwner {
  id: number;
  role: UserRole;
  sessionId?: string;
}

export interface OwnSession {
  ref: string;
  current: boolean;
  mobileApp: boolean;
  deviceClass: ReturnType<typeof classifyDevice>;
  browserFamily: ReturnType<typeof classifyBrowser>;
  signedInAt: Date;
  lastUsedAt: Date;
}

/** Kritik oturum işlemi için kimlik yeniden doğrulanmalı. */
export class SessionReauthRequiredError extends Error {
  constructor() {
    super("oturum islemi icin yeniden kimlik dogrulama gerekli");
    this.name = "SessionReauthRequiredError";
  }
}

const sessionRef = (userId: number, sessionId: string) =>
  pseudonymize("session_ref", `${userId}:${sessionId}`);

/** `verifySessionToken` ile aynı geçerlilik kuralı: süresi dolmamış ve mutlak tavanı aşmamış. */
const isLive = (now: Date) =>
  and(
    gt(session.expiresAt, now),
    gt(session.createdAt, new Date(now.getTime() - SESSION_ABSOLUTE_MAX_MS)),
  );

export async function listOwnSessions(
  db: Database,
  owner: SessionOwner,
  now: Date = new Date(),
): Promise<OwnSession[]> {
  const rows = await db
    .select({
      id: session.id,
      userAgent: session.userAgent,
      deviceClass: session.deviceClass,
      browserFamily: session.browserFamily,
      createdAt: session.createdAt,
      lastUsedAt: session.lastUsedAt,
    })
    .from(session)
    .where(and(eq(session.userId, owner.id), isLive(now)))
    .orderBy(sql`${session.lastUsedAt} DESC`, session.id);

  return rows
    .map((row) => ({
      ref: sessionRef(owner.id, row.id),
      current: row.id === owner.sessionId,
      mobileApp: MOBILE_APP_AGENT.test(row.userAgent ?? ""),
      // 0036 öncesi satırlarda kaba sınıf yok; aynı sınıflandırıcıyla türetilir.
      deviceClass: row.deviceClass ?? classifyDevice(row.userAgent),
      browserFamily: row.browserFamily ?? classifyBrowser(row.userAgent),
      signedInAt: row.createdAt,
      lastUsedAt: row.lastUsedAt,
    }))
    .sort((a, b) => Number(b.current) - Number(a.current));
}

/** Arayüzün hangi doğrulamayı isteyeceği: hiçbiri, mevcut şifre ya da yeniden giriş. */
export type SessionConfirmation = "none" | "password" | "reauth";

export async function sessionConfirmationFor(
  db: Database,
  user: { id: number; role: UserRole; sessionCreatedAt?: Date },
): Promise<SessionConfirmation> {
  if (isFreshAuth(user.sessionCreatedAt)) return "none";
  return (await passwordHashFor(db, user.id)) ? "password" : "reauth";
}

async function passwordHashFor(db: Database, userId: number): Promise<string | null> {
  const [row] = await db
    .select({ hash: passwordCredential.passwordHash, role: appUser.role })
    .from(passwordCredential)
    .innerJoin(appUser, eq(appUser.id, passwordCredential.userId))
    .where(eq(passwordCredential.userId, userId))
    .limit(1);
  // Personel şifre kullanmaz (karar 0150).
  return row && !isStaffRole(row.role) ? row.hash : null;
}

/**
 * Oturum kapatmadan ÖNCE çağrılır. Son 1 saat içinde giriş yapılmışsa yeter; değilse mevcut şifre
 * (oran sınırı şifre değiştirmeyle ortak). Şifresiz hesap yeniden giriş yapar.
 */
export async function confirmSessionAction(
  db: Database,
  user: { id: number; sessionCreatedAt?: Date },
  password: unknown,
): Promise<void> {
  if (isFreshAuth(user.sessionCreatedAt)) return;
  if (typeof password !== "string" || password.length === 0) {
    throw new SessionReauthRequiredError();
  }
  await checkPasswordChangeRateLimit(user.id);
  const hash = await passwordHashFor(db, user.id);
  if (!hash) {
    await burnPasswordVerification(password);
    throw new SessionReauthRequiredError();
  }
  if (!(await verifyPassword(password, hash))) throw new InvalidCredentialsError();
}

/** Mevcut oturum bilinmiyorsa "diğer oturumlar" tanımsızdır: hiçbir şey silinmez. */
function currentSessionId(owner: SessionOwner): string {
  if (!owner.sessionId) throw new Error("mevcut oturum bilinmiyor");
  return owner.sessionId;
}

/**
 * Kendi BAŞKA bir oturumunu kapatır. Mevcut oturum bu yoldan kapanmaz (çıkış ayrı işlemdir).
 * `false`: böyle bir oturum yok (zaten kapanmış, mevcut oturum ya da başkasının `ref`'i).
 */
export async function revokeOwnSession(
  db: Database,
  owner: SessionOwner,
  ref: unknown,
): Promise<boolean> {
  if (typeof ref !== "string") return false;
  const current = currentSessionId(owner);
  return db.transaction(async (tx) => {
    const rows = await tx
      .select({ id: session.id })
      .from(session)
      .where(and(eq(session.userId, owner.id), ne(session.id, current)));
    const target = rows.find((row) => sessionRef(owner.id, row.id) === ref);
    if (!target) return false;
    const deleted = await tx
      .delete(session)
      .where(and(eq(session.id, target.id), eq(session.userId, owner.id)))
      .returning({ id: session.id });
    if (deleted.length === 0) return false;
    await recordSessionEnd(tx, {
      userId: owner.id,
      sessionId: target.id,
      kind: "session_revoked",
    });
    await recordStaffRevoke(tx, owner, 1, "single");
    return true;
  });
}

/** Mevcut oturum dışındaki bütün oturumlar. Dönen sayı yalnızca hâlâ geçerli olanlardır. */
export async function revokeOtherSessions(
  db: Database,
  owner: SessionOwner,
  now: Date = new Date(),
): Promise<number> {
  const current = currentSessionId(owner);
  return db.transaction(async (tx) => {
    const deleted = await tx
      .delete(session)
      .where(and(eq(session.userId, owner.id), ne(session.id, current)))
      .returning({
        id: session.id,
        expiresAt: session.expiresAt,
        createdAt: session.createdAt,
      });
    for (const row of deleted) {
      await recordSessionEnd(tx, { userId: owner.id, sessionId: row.id, kind: "session_revoked" });
    }
    const live = deleted.filter(
      (row) =>
        row.expiresAt.getTime() > now.getTime() &&
        row.createdAt.getTime() > now.getTime() - SESSION_ABSOLUTE_MAX_MS,
    ).length;
    await recordStaffRevoke(tx, owner, deleted.length, "others");
    return live;
  });
}

async function recordStaffRevoke(
  tx: Pick<Database, "insert">,
  owner: SessionOwner,
  count: number,
  scope: "single" | "others",
): Promise<void> {
  if (!hasCapability(owner.role, "admin.access")) return;
  await recordAdminEvent(tx, {
    actor: { userId: owner.id, role: owner.role },
    action: "sessions.revoke_own",
    targetType: "app_user",
    targetId: owner.id,
    after: { count, scope, outcome: "applied" },
  });
}
