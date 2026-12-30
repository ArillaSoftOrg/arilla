import { sessionWindowMs } from "@arilla/core/session-lifetime";
import { cookies } from "next/headers";
import { SESSION_COOKIE, sessionCookieOptions } from "./session-cookie-options.ts";

/**
 * decision 0006 madde 3: httpOnly, Secure, SameSite=Lax çerez. `theme-
 * actions.ts` ile aynı üslup - ince bir `cookies()` sarmalayıcısı.
 *
 * Çerez adı bilerek `session` - `apps/web/app/git/[offerId]/route.ts`'teki
 * anonim tıklama takip çerezi `session_id` ile karıştırılmasın diye.
 */
export async function setSessionCookie(rawToken: string): Promise<void> {
  const store = await cookies();
  store.set(SESSION_COOKIE, rawToken, sessionCookieOptions(sessionWindowMs()));
}

export async function readSessionCookie(): Promise<string | undefined> {
  const store = await cookies();
  return store.get(SESSION_COOKIE)?.value;
}

/** `setSessionCookie` ile aynı `path`: silme, isteğin yolundan bağımsız aynı çerezi hedefler. */
export async function clearSessionCookie(): Promise<void> {
  const store = await cookies();
  store.delete({ name: SESSION_COOKIE, path: "/" });
}
