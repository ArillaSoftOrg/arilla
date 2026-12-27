/**
 * Karar 0330: kayıt panelindeki e-posta kutusunun seçimi. Tarayıcı yazar (`1`/`0`),
 * giriş sonunda sunucu okur ve siler. Google/Apple'a gidip dönerken korunması için
 * `SameSite=None; Secure` (`auth_next` ile aynı gerekçe). Kişisel veri taşımaz.
 */
export const SIGNUP_EMAIL_COOKIE = "eposta_secimi";
export const SIGNUP_EMAIL_COOKIE_PATH = "/giris";
export const SIGNUP_EMAIL_COOKIE_MAX_AGE_SECONDS = 24 * 60 * 60;
