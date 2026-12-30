/** Oturum çerezinin tek tanımı: giriş (`session-cookie.ts`) ve kayan yenileme (`proxy.ts`). */
export const SESSION_COOKIE = "session";

export function sessionCookieOptions(maxAgeMs: number): {
  httpOnly: true;
  secure: boolean;
  sameSite: "lax";
  path: "/";
  maxAge: number;
} {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: Math.max(0, Math.floor(maxAgeMs / 1000)),
  };
}
