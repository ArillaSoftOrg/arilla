/**
 * ManiPuan 18+ beyani (docs/decisions/0403). Kimlik ya da yas DOGRULAMASI degildir: kullanicinin
 * tek seferlik beyani `user_consent`e eklenir; guncel durum en son satirdir.
 */
import { type Database, userConsent } from "@arilla/db";
import { getLatestConsents } from "../consent/account-consent.ts";

export const ADULT_DECLARATION_VERSION = "adult-2026-12-31";

/** Gecerli beyanin ani; beyan yoksa ya da geri alindiysa `null`. */
export async function adultDeclaredAt(db: Database, userId: number): Promise<Date | null> {
  const latest = (await getLatestConsents(db, userId, ["adult_declaration"])).get(
    "adult_declaration",
  );
  return latest?.granted ? latest.grantedAt : null;
}

/** Beyani yazar ya da geri alir; durum degismiyorsa satir eklenmez (ilk beyan ani korunur). */
export async function setAdultDeclaration(
  db: Database,
  userId: number,
  declared: boolean,
  now: Date = new Date(),
): Promise<void> {
  if (((await adultDeclaredAt(db, userId)) !== null) === declared) return;
  await db.insert(userConsent).values({
    userId,
    kind: "adult_declaration",
    granted: declared,
    grantedAt: now,
    source: "account_settings",
    textVersion: ADULT_DECLARATION_VERSION,
    ip: null,
  });
}
