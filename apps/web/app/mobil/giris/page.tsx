import { isMobileApiEnabled, isMobileChallenge, isMobileState } from "@arilla/core";
import { Button } from "@arilla/ui";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { CredentialShell } from "../../giris/credential-shell.tsx";
import styles from "../../giris/page.module.css";
import { verifySession } from "../../lib/dal.ts";
import { SITE_BRAND } from "../../site-config.ts";

export const metadata: Metadata = {
  title: "Uygulamaya giriş",
  robots: { index: false, follow: false },
};

/**
 * Karar 0345: sistem tarayıcısındaki web girişinin son adımı. Kod ancak kullanıcı düğmeye
 * basınca üretilir; adresi açan bir bağlantı tek başına uygulamaya oturum aktaramaz.
 */
export default async function MobileSignInPage({
  searchParams,
}: {
  searchParams: Promise<{ challenge?: string; state?: string; p?: string }>;
}) {
  if (!isMobileApiEnabled()) notFound();
  const { challenge, state, p } = await searchParams;
  if (!isMobileChallenge(challenge) || !isMobileState(state)) notFound();
  const provider = p === "apple" || p === "email" ? p : "google";
  const user = await verifySession();
  if (!user) {
    const next = `/mobil/giris?${new URLSearchParams({ challenge, state, p: provider })}`;
    redirect(`/giris?next=${encodeURIComponent(next)}`);
  }
  return (
    <CredentialShell
      titleId="mobil-giris-baslik"
      title="Uygulamaya giriş yap"
      closeHref="/"
      backHref="/"
    >
      <p className={styles.legal}>
        {SITE_BRAND} uygulamasında {user.email ?? user.displayName ?? "hesabınla"} olarak devam
        edeceksin. Bu isteği sen başlatmadıysan sayfayı kapat.
      </p>
      <form className={styles.form} method="post" action="/mobil/giris/tamam">
        <input type="hidden" name="challenge" value={challenge} />
        <input type="hidden" name="state" value={state} />
        <input type="hidden" name="p" value={provider} />
        <Button type="submit" variant="primary" size="lg" fullWidth>
          Uygulamada devam et
        </Button>
      </form>
    </CredentialShell>
  );
}
