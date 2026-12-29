"use client";

import { MARKETING_EMAIL_PURPOSE } from "@arilla/core/marketing-email-copy";
import { useEffect, useState } from "react";
import { SITE_BRAND } from "../site-config.ts";
import styles from "./page.module.css";
import {
  SIGNUP_EMAIL_COOKIE,
  SIGNUP_EMAIL_COOKIE_MAX_AGE_SECONDS,
  SIGNUP_EMAIL_COOKIE_PATH,
} from "./signup-email-cookie.ts";

/**
 * Karar 0330: kayıt panelinde işaretli gelen e-posta kutusu. Karar 0342: giriş modalında
 * (`inModal`) aynı izin, kendi metniyle ve işaretsiz gelir.
 */
export function SignupEmailChoice({
  initialChecked,
  inModal = false,
}: {
  initialChecked: boolean;
  inModal?: boolean;
}) {
  const [checked, setChecked] = useState(initialChecked);

  useEffect(() => {
    // biome-ignore lint/suspicious/noDocumentCookie: Cookie Store API her tarayicida yok.
    document.cookie = `${SIGNUP_EMAIL_COOKIE}=${inModal ? "m" : ""}${checked ? "1" : "0"}; Path=${SIGNUP_EMAIL_COOKIE_PATH}; Max-Age=${SIGNUP_EMAIL_COOKIE_MAX_AGE_SECONDS}; SameSite=None; Secure`;
  }, [checked, inModal]);

  return (
    <label className={styles.emailChoice}>
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => setChecked(event.target.checked)}
      />
      <span>
        {inModal ? (
          <>
            {SITE_BRAND}'nin yeni özelliklerinden, kampanyalarından ve fırsatlarından e-posta ile
            haberdar olmak istiyorum. Dilediğim zaman abonelikten çıkabilirim.
          </>
        ) : (
          <>
            E-posta ile {SITE_BRAND} haberleri gönder: {MARKETING_EMAIL_PURPOSE}. İstediğin zaman
            kapatabilirsin.
          </>
        )}
      </span>
    </label>
  );
}
