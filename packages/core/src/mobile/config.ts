/** Mobil API bayrağı (karar 0345). Varsayılan KAPALI: kapalıyken `/api/mobile/v1` 404'tür. */
type Env = Readonly<Record<string, string | undefined>>;

export function isMobileApiEnabled(env: Env = process.env): boolean {
  return env.MOBILE_API_ENABLED?.trim() === "true";
}

/** Sunucunun desteklediği en düşük uygulama sürümü. */
export function mobileMinVersion(env: Env = process.env): string {
  return env.MOBILE_MIN_VERSION?.trim() || "1.0.0";
}
