/**
 * Tarayıcıda açılan web girişinden uygulamaya geçiş (karar 0345).
 *
 * Uygulama rastgele bir `verifier` üretir, adrese yalnız SHA-256'sını (`challenge`) koyar. Giriş
 * tamamlanınca kullanıcının onayıyla tek kullanımlık bir kod üretilir; kod ancak `verifier`i bilen
 * uygulamada oturuma çevrilir. Kodu yakalayan başka bir uygulama oturum açamaz.
 *
 * Kayıt yalnız Redis'te, 60 sn, `GETDEL` ile tek kullanımlık.
 */
import { createHash } from "node:crypto";
import type { AuthEventProvider } from "@arilla/db";
import { generateRawToken, hashToken } from "../auth/token.ts";
import { getRedis } from "../redis/client.ts";

export const MOBILE_AUTH_CODE_TTL_SECONDS = 60;
/** base64url SHA-256: 43 karakter. */
const CHALLENGE = /^[A-Za-z0-9_-]{43}$/;
const VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/;
const STATE = /^[A-Za-z0-9_-]{16,64}$/;

export interface MobileAuthCodeStore {
  put(key: string, value: string, ttlSeconds: number): Promise<void>;
  take(key: string): Promise<string | null>;
}

const redisStore: MobileAuthCodeStore = {
  async put(key, value, ttlSeconds) {
    await getRedis().set(key, value, "EX", ttlSeconds);
  },
  take: (key) => getRedis().getdel(key),
};

export function isMobileChallenge(value: unknown): value is string {
  return typeof value === "string" && CHALLENGE.test(value);
}

export function isMobileState(value: unknown): value is string {
  return typeof value === "string" && STATE.test(value);
}

export function mobileChallengeOf(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

const keyOf = (code: string) => `mobile:auth:${hashToken(code)}`;

export async function issueMobileAuthCode(
  input: { userId: number; sessionId: string; challenge: string; provider: AuthEventProvider },
  store: MobileAuthCodeStore = redisStore,
): Promise<string> {
  const code = generateRawToken();
  await store.put(keyOf(code), JSON.stringify(input), MOBILE_AUTH_CODE_TTL_SECONDS);
  return code;
}

/** Geçersiz, süresi dolmuş, kullanılmış ya da `verifier` uyuşmuyorsa `null`. */
export async function redeemMobileAuthCode(
  input: { code: unknown; verifier: unknown },
  store: MobileAuthCodeStore = redisStore,
): Promise<{ userId: number; sessionId: string; provider: AuthEventProvider } | null> {
  const { code, verifier } = input;
  if (typeof code !== "string" || code.length < 16 || code.length > 128) return null;
  if (typeof verifier !== "string" || !VERIFIER.test(verifier)) return null;
  const raw = await store.take(keyOf(code));
  if (!raw) return null;
  const record = JSON.parse(raw) as {
    userId: number;
    sessionId?: string;
    challenge: string;
    provider: AuthEventProvider;
  };
  if (!record.sessionId || record.challenge !== mobileChallengeOf(verifier)) return null;
  return { userId: record.userId, sessionId: record.sessionId, provider: record.provider };
}
