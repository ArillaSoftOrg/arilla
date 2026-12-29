/** Hesap ekranının okuması ve ad değişikliği (karar 0350). Şifre özeti buradan dışarı çıkmaz. */
import { appUser, type Database, passwordCredential, userIdentity } from "@arilla/db";
import { eq } from "drizzle-orm";

export const DISPLAY_NAME_MAX = 60;

export type SignInMethod = "google" | "apple" | "phone" | "password";

export interface AccountFacts {
  createdAt: Date;
  methods: SignInMethod[];
}

export async function getAccountFacts(db: Database, userId: number): Promise<AccountFacts | null> {
  const [users, identities, passwords] = await Promise.all([
    db.select({ createdAt: appUser.createdAt }).from(appUser).where(eq(appUser.id, userId)),
    db
      .select({ provider: userIdentity.provider })
      .from(userIdentity)
      .where(eq(userIdentity.userId, userId)),
    db
      .select({ userId: passwordCredential.userId })
      .from(passwordCredential)
      .where(eq(passwordCredential.userId, userId)),
  ]);
  const user = users[0];
  if (!user) return null;
  const methods = new Set<SignInMethod>(identities.map((row) => row.provider as SignInMethod));
  if (passwords.length > 0) methods.add("password");
  return { createdAt: user.createdAt, methods: [...methods] };
}

export function cleanDisplayName(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw
    .replace(/[\p{Cc}\p{Cf}\s]+/gu, " ")
    .trim()
    .slice(0, DISPLAY_NAME_MAX)
    .trim();
}

/** Kaydedilen adı döner; boş ad kabul edilmez. */
export async function updateDisplayName(
  db: Database,
  userId: number,
  raw: unknown,
): Promise<string | null> {
  const displayName = cleanDisplayName(raw);
  if (!displayName) return null;
  await db.update(appUser).set({ displayName }).where(eq(appUser.id, userId));
  return displayName;
}
