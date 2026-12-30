import { type AuthEventProvider, appUser, type Database, session, userIdentity } from "@arilla/db";
import { and, eq, gt } from "drizzle-orm";
import type { RequestContext } from "../activity/request-context.ts";
import { createSessionForUser } from "../auth/session.ts";

/**
 * Kodu çözülen kullanıcı için uygulamaya özel YENİ oturum (tarayıcı oturumundan ayrı). Kodu üreten
 * web oturumu hâlâ geçerli olmalıdır (iptalden sonra kod işlemez) ve yeni oturum onun kimlik
 * doğrulama anını devralır: devir "taze giriş" kazandırmaz (karar 0370).
 */
export async function createMobileSession(
  db: Database,
  input: {
    userId: number;
    sourceSessionId: string;
    provider: AuthEventProvider;
    ip: string | null;
    userAgent: string | null;
    context?: RequestContext;
  },
): Promise<string | null> {
  const { sourceSessionId, ...rest } = input;
  return db.transaction(async (tx) => {
    const [source] = await tx
      .select({
        role: appUser.role,
        createdAt: session.createdAt,
        authenticatedAt: session.authenticatedAt,
      })
      .from(session)
      .innerJoin(appUser, eq(appUser.id, session.userId))
      .where(
        and(
          eq(session.id, sourceSessionId),
          eq(session.userId, input.userId),
          gt(session.expiresAt, new Date()),
        ),
      )
      .for("update", { of: session })
      .limit(1);
    if (!source) return null;
    return createSessionForUser(tx, {
      ...rest,
      role: source.role,
      isNewUser: false,
      authenticatedAt: source.authenticatedAt ?? source.createdAt,
    });
  });
}

export async function hasAppleIdentity(db: Database, userId: number): Promise<boolean> {
  const rows = await db
    .select({ userId: userIdentity.userId })
    .from(userIdentity)
    .where(and(eq(userIdentity.userId, userId), eq(userIdentity.provider, "apple")))
    .limit(1);
  return rows.length > 0;
}
