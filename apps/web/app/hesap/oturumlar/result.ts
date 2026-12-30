import {
  InvalidCredentialsError,
  isRedisUnavailableError,
  PasswordHashUnavailableError,
  RateLimitExceededError,
  SessionReauthRequiredError,
} from "@arilla/core";

/** Oturum eylemlerinin sonucu ("use server" dosyası yalnızca eylem dışa aktarabilir). */
export type SessionActionResult =
  | { status: "revoked"; count: number }
  | { status: "gone" }
  | { status: "reauth" | "wrong_password" | "rate_limited" | "failed" };

/** Beklenen hatayı duruma çevirir; ayrıntı (kimlik, token, şifre) loglanmaz. */
export function sessionActionFailure(error: unknown): SessionActionResult {
  if (error instanceof SessionReauthRequiredError) return { status: "reauth" };
  if (error instanceof InvalidCredentialsError) return { status: "wrong_password" };
  if (error instanceof RateLimitExceededError) return { status: "rate_limited" };
  if (!(error instanceof PasswordHashUnavailableError) && !isRedisUnavailableError(error)) {
    console.error("[oturum] oturum kapatma basarisiz");
  }
  return { status: "failed" };
}
