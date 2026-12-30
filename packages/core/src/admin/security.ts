/**
 * Yönetim güvenlik olayları ve oturum kapatma (docs/decisions/0050).
 *
 * - Reddedilen yönetim erişimi ve sunucuda sonlandırılan yönetim oturumu
 *   denetim kaydına düşer: yetki yükseltme denemesi ve çalınmış çerezle
 *   gelen istek `/yonetim/denetim`'de görünür. Yol, IP, user agent, e-posta
 *   YAZILMAZ; yalnızca hesap kimliği, rol ve yetenek/neden.
 * - "Tüm oturumları kapat": kullanıcının kendisi (`/hesap`) ya da yönetici
 *   (`/yonetim/kullanicilar/[publicId]`, taze giriş). Acil durum için
 *   veritabanı betiği: `pnpm db:revoke-sessions` (docs/ops.md).
 */
import { appUser, type Database } from "@arilla/db";
import { eq, sql } from "drizzle-orm";
import { revokeAllSessionsInTx } from "../auth/session.ts";
import type { UserRole } from "../auth/types.ts";
import { recordAdminEvent } from "./audit.ts";
import {
  type AdminActor,
  assertCapability,
  type Capability,
  hasCapability,
} from "./capabilities.ts";

/** Aynı hesap + yetenek için reddedilen erişim en fazla bu aralıkta bir kez yazılır. */
export const ACCESS_DENIED_DEDUPE_MINUTES = 10;

/**
 * Girişli ama yetkisiz hesabın yönetim isteği. Sayfa yenilemeleri ve
 * otomatik denemeler tabloyu şişirmesin diye hesap + yetenek başına
 * `ACCESS_DENIED_DEDUPE_MINUTES` dakikada bir satır (koşullu INSERT;
 * `admin_audit_event_actor_idx` ile tek indeks taraması).
 *
 * Next aynı istekte layout ile sayfayı EŞZAMANLI çizer; ikisi de yetki
 * kapısından geçer. Koşullu INSERT tek başına yarışı kaybeder (iki işlem de
 * "yok" görür), bu yüzden hesap + yetenek başına işlem kilidi alınır.
 */
export async function recordAccessDenied(
  db: Database,
  user: { id: number; role: UserRole },
  capability: Capability,
): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${`access_denied:${user.id}:${capability}`}, 0))`,
    );
    await insertAccessDenied(tx, user, capability);
  });
}

async function insertAccessDenied(
  db: Pick<Database, "execute">,
  user: { id: number; role: UserRole },
  capability: Capability,
): Promise<void> {
  await db.execute(sql`
    INSERT INTO admin_audit_event
      (actor_user_id, actor_role, action, target_type, target_id, after)
    SELECT ${user.id}, ${user.role}, 'security.access_denied', 'capability', ${capability},
           ${JSON.stringify({ outcome: "denied" })}::jsonb
    WHERE NOT EXISTS (
      SELECT 1 FROM admin_audit_event
       WHERE actor_user_id = ${user.id}
         AND action = 'security.access_denied'
         AND target_id = ${capability}
         AND created_at > now() - make_interval(mins => ${ACCESS_DENIED_DEDUPE_MINUTES})
    )
  `);
}

export type AdminSessionEndReason = "expired" | "idle";

/**
 * Yönetim yetkisi 7 gün / 24 saat kuralıyla sona erdi (karar 0361). Site oturumu silinmediği için
 * süresi dolmuş her istek buraya gelir: oturum + neden başına TEK satır yazılır.
 */
export async function recordAdminSessionEnded(
  db: Database,
  user: { id: number; role: UserRole; sessionId?: string },
  reason: AdminSessionEndReason,
): Promise<void> {
  const sid = user.sessionId ?? "";
  await db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${`admin_ended:${sid}:${reason}`}, 0))`,
    );
    await tx.execute(sql`
      INSERT INTO admin_audit_event
        (actor_user_id, actor_role, action, target_type, target_id, after)
      SELECT ${user.id}, ${user.role}, 'security.admin_session_ended', 'app_user', ${String(user.id)},
             ${JSON.stringify({ reason, outcome: "admin_access_ended", sid })}::jsonb
      WHERE NOT EXISTS (
        SELECT 1 FROM admin_audit_event
         WHERE actor_user_id = ${user.id}
           AND action = 'security.admin_session_ended'
           AND after->>'reason' = ${reason}
           AND after->>'sid' = ${sid}
      )
    `);
  });
}

/**
 * Kullanıcının kendi isteği: bu cihaz dahil bütün oturumları silinir.
 * Yönetim yetkili hesapta denetim satırı da yazılır (çalınmış oturum
 * şüphesi sonrası iz). `userId` yalnızca doğrulanmış oturumdan gelir.
 */
export async function revokeOwnSessions(
  db: Database,
  user: { id: number; role: UserRole },
): Promise<{ count: number }> {
  return db.transaction(async (tx) => {
    const count = await revokeAllSessionsInTx(tx, user.id);
    if (hasCapability(user.role, "admin.access")) {
      await recordAdminEvent(tx, {
        actor: { userId: user.id, role: user.role },
        action: "sessions.revoke_all",
        targetType: "app_user",
        targetId: user.id,
        after: { count, scope: "self", outcome: "applied" },
      });
    }
    return { count };
  });
}

export class SessionRevokeValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SessionRevokeValidationError";
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REVOKE_REASON_MIN = 5;
const REVOKE_REASON_MAX = 300;

/**
 * Yöneticinin başka (ya da kendi) hesabın bütün oturumlarını kapatması:
 * ele geçirilmiş hesap şüphesi. Hesap bir sonraki istekte girişsiz kalır;
 * rol değişmez (rol düşürme ayrı, denetimli işlem: docs/ops.md).
 * Gerekçe zorunlu ve denetime yazılır.
 */
export async function revokeUserSessions(
  db: Database,
  actor: AdminActor,
  input: { publicId: unknown; reason: unknown },
): Promise<{ found: false } | { found: true; count: number }> {
  assertCapability(actor, "users.sessions.revoke");
  const publicId = typeof input.publicId === "string" ? input.publicId.trim().toLowerCase() : "";
  if (!UUID.test(publicId)) return { found: false };
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (reason.length < REVOKE_REASON_MIN || reason.length > REVOKE_REASON_MAX) {
    throw new SessionRevokeValidationError(
      `Gerekçe ${REVOKE_REASON_MIN}-${REVOKE_REASON_MAX} karakter olmalı.`,
    );
  }

  return db.transaction(async (tx) => {
    const target = (
      await tx
        .select({ id: appUser.id })
        .from(appUser)
        .where(eq(appUser.publicId, publicId))
        .limit(1)
    )[0];
    if (!target) return { found: false } as const;

    const count = await revokeAllSessionsInTx(tx, target.id);
    await recordAdminEvent(tx, {
      actor,
      action: "sessions.revoke_all",
      targetType: "app_user",
      targetId: target.id,
      after: { count, scope: "admin", outcome: "applied" },
      reason,
    });
    return { found: true, count } as const;
  });
}
