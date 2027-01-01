import type { Metadata } from "next";
import Link from "next/link";
import { ContactFormClient } from "../iletisim/contact-form-client.tsx";
import styles from "../iletisim/page.module.css";
import { verifySession } from "../lib/dal.ts";
import { PUBLIC_CONTACT_EMAIL, SITE_BRAND } from "../site-config.ts";

export const metadata: Metadata = {
  title: `Destek – ${SITE_BRAND}`,
  description: `${SITE_BRAND} uygulaması ve sitesi için yardım, sorun bildirme ve hesap silme.`,
  alternates: { canonical: "/destek" },
};

/** Mağaza kayıtlarındaki destek adresi (karar 0387). Form `/iletisim` ile aynı yazma yoludur. */
export default async function DestekPage() {
  const user = await verifySession();

  return (
    <div className={styles.page}>
      <section className={styles.panel} aria-labelledby="destek-baslik">
        <header className={styles.intro}>
          <h1 id="destek-baslik" className={styles.title}>
            Destek
          </h1>
          <p className={styles.description}>
            {SITE_BRAND} uygulaması ya da sitesiyle ilgili bir sorun yaşıyorsan buradan yaz. Yapay
            zekâ yanıtıyla ilgili sorunu yanıtın altındaki bildirme seçeneğiyle de iletebilirsin.
          </p>
          <p className={styles.faqPrompt}>
            <Link href="/sss">Sık sorulan sorular</Link> ·{" "}
            <Link href="/hesap-silme">Hesabını silme</Link> · <Link href="/gizlilik">Gizlilik</Link>
          </p>
        </header>
        <ContactFormClient
          signedIn={user !== null}
          defaultName={user?.displayName ?? ""}
          defaultEmail={user?.email ?? ""}
        />
        <p className={styles.emailAlternative}>
          E-postayla da yazabilirsin:{" "}
          <a href={`mailto:${PUBLIC_CONTACT_EMAIL}`} className={styles.emailLink}>
            {PUBLIC_CONTACT_EMAIL}
          </a>
        </p>
      </section>
    </div>
  );
}
