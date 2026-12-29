/**
 * Karar 0330: kayıt panelindeki e-posta kutusunun seçimi. Tarayıcı yazar (`1`/`0`),
 * giriş sonunda sunucu okur ve siler. Google/Apple'a gidip dönerken korunması için
 * `SameSite=None; Secure` (`auth_next` ile aynı gerekçe). Kişisel veri taşımaz.
 */
export const SIGNUP_EMAIL_COOKIE = "eposta_secimi";
export const SIGNUP_EMAIL_COOKIE_PATH = "/giris";
export const SIGNUP_EMAIL_COOKIE_MAX_AGE_SECONDS = 24 * 60 * 60;

/** Karar 0342: giriş modalındaki kutu `m1`/`m0` yazar (ayrı metin sürümü). */
export function signupEmailChoice(value: string | undefined) {
  if (value === "1" || value === "0") return { granted: value === "1", fromModal: false };
  if (value === "m1" || value === "m0") return { granted: value === "m1", fromModal: true };
  return null;
}
