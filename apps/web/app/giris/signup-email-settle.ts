import { recordSignupEmailChoice } from "@arilla/core";
import { getDatabase } from "@arilla/db";
import type { cookies } from "next/headers";
import { SIGNUP_EMAIL_COOKIE, SIGNUP_EMAIL_COOKIE_PATH } from "./signup-email-cookie.ts";

type CookieStore = Awaited<ReturnType<typeof cookies>>;

/**
 * Başarılı girişin sonunda çağrılır. Yalnızca yeni hesapta kutunun seçimi yazılır;
 * çerez yoksa (kutu görülmedi, başka cihazda doğrulandı) izin yazılmaz. Girişi
 * asla bozmaz.
 */
export async function settleSignupEmailChoice(
  store: CookieStore,
  result: { user: { id: number }; isNewUser: boolean },
): Promise<void> {
  const choice = store.get(SIGNUP_EMAIL_COOKIE)?.value;
  if (choice !== "1" && choice !== "0") return;
  store.delete({ name: SIGNUP_EMAIL_COOKIE, path: SIGNUP_EMAIL_COOKIE_PATH });
  if (!result.isNewUser) return;
  try {
    await recordSignupEmailChoice(getDatabase(), {
      userId: result.user.id,
      granted: choice === "1",
    });
  } catch (error) {
    console.error(
      "[giris] signup email choice failed",
      error instanceof Error ? error.name : "unknown",
    );
  }
}
