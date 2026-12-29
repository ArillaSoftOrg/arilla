import type { Metadata } from "next";
import Link from "next/link";
import styles from "../iletisim/page.module.css";
import { PUBLIC_CONTACT_EMAIL, SITE_BRAND } from "../site-config.ts";

export const metadata: Metadata = {
  title: `Hesap silme – ${SITE_BRAND}`,
  description: `${SITE_BRAND} hesabını ve ilişkili verileri silme adımları.`,
  alternates: { canonical: "/hesap-silme" },
};

/** Mağaza şartı (karar 0345): uygulamayı kurmadan ulaşılabilen hesap silme açıklaması. */
export default function HesapSilmePage() {
  return (
    <div className={styles.page}>
      <section className={styles.panel} aria-labelledby="hesap-silme-baslik">
        <header className={styles.intro}>
          <h1 id="hesap-silme-baslik" className={styles.title}>
            Hesabını silme
          </h1>
          <p className={styles.description}>
            Hesabını uygulamada Ayarlar ekranındaki “Hesabı sil” ile ya da sitede{" "}
            <Link href="/giris?next=%2Fhesap">giriş yapıp Hesabım sayfasından</Link> silebilirsin.
            Silme geri alınamaz.
          </p>
          <p className={styles.description}>
            Hesabınla birlikte sohbetlerin, kütüphanen, kayıtların, tercihlerin ve oturumların
            silinir. Mağaza yönlendirme kayıtları mali mevzuat gereği saklanır ama hesabınla bağı
            kaldırılır.
          </p>
          <p className={styles.description}>
            Giriş yapamıyorsan <a href={`mailto:${PUBLIC_CONTACT_EMAIL}`}>{PUBLIC_CONTACT_EMAIL}</a>{" "}
            adresine hesabının e-postasından yaz.
          </p>
        </header>
      </section>
    </div>
  );
}
