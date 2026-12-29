import { authProviderAvailability, safeRedirectPath } from "@arilla/core";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { CREDENTIAL_COPY as COPY } from "../credential-copy.ts";
import { RegisterForm } from "../credential-forms-client.tsx";
import { CredentialShell, LegalNote, withNext } from "../credential-shell.tsx";
import styles from "../page.module.css";
import { SignupEmailChoice } from "../signup-email-choice-client.tsx";
import { SIGNUP_EMAIL_COOKIE, signupEmailChoice } from "../signup-email-cookie.ts";

export const metadata: Metadata = {
  title: "Hesap oluştur",
  robots: { index: false, follow: false },
};

/** docs/routes.md `/giris/kayit`: e-posta + şifre ile kayıt; hesap e-posta doğrulanınca açılır. */
export default async function KayitPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const safeNext = safeRedirectPath((await searchParams).next);
  const available = authProviderAvailability().email;
  // Kayıt niyeti geri dönüşte korunur: Google/Apple seçenekleri aynı `next` ile açılır.
  const chooserHref = withNext("/giris?kayit=1", safeNext);

  const emailChecked =
    signupEmailChoice((await cookies()).get(SIGNUP_EMAIL_COOKIE)?.value)?.granted !== false;

  return (
    <CredentialShell
      titleId="kayit-baslik"
      title={COPY.registerTitle}
      backHref={chooserHref}
      notice={available ? undefined : COPY.unavailableNotice}
      footer={
        <a className={styles.legal} href={withNext("/giris/eposta", safeNext)}>
          {COPY.loginLink}
        </a>
      }
    >
      {available ? <RegisterForm next={safeNext} /> : null}
      {available ? <SignupEmailChoice initialChecked={emailChecked} /> : null}
      {available ? <LegalNote /> : null}
    </CredentialShell>
  );
}
