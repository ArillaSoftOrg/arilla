"use client";

import { useEffect, useState } from "react";
import { SITE_BRAND } from "../site-config.ts";
import styles from "./page.module.css";
import {
  SIGNUP_EMAIL_COOKIE,
  SIGNUP_EMAIL_COOKIE_MAX_AGE_SECONDS,
  SIGNUP_EMAIL_COOKIE_PATH,
} from "./signup-email-cookie.ts";

/** Karar 0330: kayıt panelinde işaretli gelen e-posta kutusu. */
export function SignupEmailChoice({ initialChecked }: { initialChecked: boolean }) {
  const [checked, setChecked] = useState(initialChecked);

  useEffect(() => {
    // biome-ignore lint/suspicious/noDocumentCookie: Cookie Store API her tarayicida yok.
    document.cookie = `${SIGNUP_EMAIL_COOKIE}=${checked ? "1" : "0"}; Path=${SIGNUP_EMAIL_COOKIE_PATH}; Max-Age=${SIGNUP_EMAIL_COOKIE_MAX_AGE_SECONDS}; SameSite=None; Secure`;
  }, [checked]);

  return (
    <label className={styles.emailChoice}>
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => setChecked(event.target.checked)}
      />
      <span>
        {SITE_BRAND} güncellemeleri, teklifleri ve daha fazlasını e-posta yoluyla bana bildirin.
        İstediğiniz zaman aboneliğinizi iptal edebilirsiniz.
      </span>
    </label>
  );
}
