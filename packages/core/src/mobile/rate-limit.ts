/**
 * Mobil acik uclarda IP basina sabit pencere siniri. Adres anahtara takma adla yazilir. Redis
 * erisilemezse istek gecer: arama Redis arizasinda kapanmamali.
 */
import { pseudonymize } from "../auth/token.ts";
import { incrementFixedWindow } from "../redis/counter.ts";

export async function allowMobileRequest(
  scope: "guest_search" | "sign_in",
  ip: string | null,
  max: number,
  windowSeconds = 60,
): Promise<boolean> {
  if (!ip) return true;
  try {
    const key = `ratelimit:mobile:${scope}:${pseudonymize("auth", ip)}`;
    return (await incrementFixedWindow(key, windowSeconds)) <= max;
  } catch {
    return true;
  }
}
