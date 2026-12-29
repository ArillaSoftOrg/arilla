import { type AuthEventProvider, appUser, type Database, userIdentity } from "@arilla/db";
import { and, eq } from "drizzle-orm";
import type { RequestContext } from "../activity/request-context.ts";
import { createSessionForUser } from "../auth/session.ts";

/** Kodu çözülen kullanıcı için uygulamaya özel YENİ oturum (tarayıcı oturumundan ayrı). */
export async function createMobileSession(
  db: Database,
  input: {
    userId: number;
    provider: AuthEventProvider;
    ip: string | null;
    userAgent: string | null;
    context?: RequestContext;
  },
): Promise<string | null> {
  const [user] = await db
    .select({ role: appUser.role })
    .from(appUser)
    .where(eq(appUser.id, input.userId))
    .limit(1);
  if (!user) return null;
  return db.transaction((tx) =>
    createSessionForUser(tx, { ...input, role: user.role, isNewUser: false }),
  );
}

export async function hasAppleIdentity(db: Database, userId: number): Promise<boolean> {
  const rows = await db
    .select({ userId: userIdentity.userId })
    .from(userIdentity)
    .where(and(eq(userIdentity.userId, userId), eq(userIdentity.provider, "apple")))
    .limit(1);
  return rows.length > 0;
}
