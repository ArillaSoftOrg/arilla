/**
 * Mobil yapay zeka izni (karar 0387): ilk model cagrisindan once sunucuda kayitli acik onay.
 * `text_version` metinle birlikte artar; eski surume verilen onay gecmez.
 */
import { type Database, userConsent } from "@arilla/db";
import { getLatestConsents } from "../consent/account-consent.ts";

/** Uygulamadaki izin metni (`apps/mobile/src/lib/consent.tsx`) degisince artar. */
export const MOBILE_AI_CONSENT_VERSION = "ai-2027-01-01";

export async function hasMobileAiConsent(db: Database, userId: number): Promise<boolean> {
  const latest = (await getLatestConsents(db, userId, ["ai_chat"])).get("ai_chat");
  return latest?.granted === true && latest.textVersion === MOBILE_AI_CONSENT_VERSION;
}

export async function setMobileAiConsent(
  db: Database,
  userId: number,
  granted: boolean,
  now: Date = new Date(),
): Promise<void> {
  if ((await hasMobileAiConsent(db, userId)) === granted) return;
  await db.insert(userConsent).values({
    userId,
    kind: "ai_chat",
    granted,
    grantedAt: now,
    source: "account_settings",
    textVersion: MOBILE_AI_CONSENT_VERSION,
    ip: null,
  });
}
