import { authProviderAvailability, safeRedirectPath } from "@arilla/core";
import { cookies } from "next/headers";
import { AuthBrand, LegalNote } from "./credential-shell.tsx";
import { LoginFormClient } from "./login-form-client.tsx";
import styles from "./page.module.css";
import { SignupEmailChoice } from "./signup-email-choice-client.tsx";
import { SIGNUP_EMAIL_COOKIE, signupEmailChoice } from "./signup-email-cookie.ts";

interface GirisSearchParams {
  error?: string;
  next?: string;
  kayit?: string;
}

const ERROR_COPY: Record<string, string> = {
  // docs/copy.md `auth.token_expired` / `auth.token_used` - eski e-posta
  // bağlantılarından gelen dönüşler; giriş artık Google/Apple ile yapılır.
  expired: "Bu bağlantının süresi dolmuş. Google ya da Apple ile giriş yapabilirsin.",
  used: "Bu bağlantı zaten kullanılmış.",
  google:
    "Google ile giriş şu an tamamlanamadı. Apple ile devam edebilir ya da biraz sonra tekrar deneyebilirsin.",
  apple:
    "Apple ile giriş şu an tamamlanamadı. Google ile devam edebilir ya da biraz sonra tekrar deneyebilirsin.",
};

const LOGIN_TITLE = "Tasarruflarını en üst düzeye çıkarmak için giriş yap.";

/** docs/routes.md `/giris`: Google ya da Apple ile giriş. Sağlayıcı ve eski `/giris/dogrula` başarısızlıkları buraya `?error=` ile döner. */
export default async function GirisPage({
  searchParams,
}: {
  searchParams: Promise<GirisSearchParams>;
}) {
  const { error, next, kayit } = await searchParams;
  const errorText = error ? ERROR_COPY[error] : undefined;
  // Giriş sonrası dönüş yolu; güvensizse `/` (open redirect yok).
  const safeNext = safeRedirectPath(next);

  const emailChecked =
    signupEmailChoice((await cookies()).get(SIGNUP_EMAIL_COOKIE)?.value)?.granted !== false;

  return (
    <div className={styles.page}>
      <AuthBrand />
      <a className={styles.close} href="/" aria-label="Giriş ekranını kapat">
        ×
      </a>
      <main id="icerik" tabIndex={-1} className={styles.panel} aria-labelledby="giris-baslik">
        <h1 id="giris-baslik" className={styles.title}>
          {LOGIN_TITLE}
        </h1>
        {errorText ? (
          <p role="alert" className={styles.notice}>
            {errorText}
          </p>
        ) : null}
        <LoginFormClient
          next={safeNext}
          availability={authProviderAvailability()}
          signup={kayit === "1"}
        />
        <SignupEmailChoice initialChecked={emailChecked} />
        <LegalNote />
      </main>
    </div>
  );
}
