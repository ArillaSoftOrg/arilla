import { getConsents, hasChatImageConsent, isChatImageEnabled } from "@arilla/core";
import { getDatabase } from "@arilla/db";
import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "../../lib/dal.ts";
import { ChatImageConsentWithdraw } from "./chat-image-consent-client.tsx";
import styles from "./page.module.css";
import { PrivacyTogglesClient } from "./privacy-toggles-client.tsx";

export const metadata: Metadata = {
  title: "Gizlilik tercihleri",
  robots: { index: false, follow: false },
};

/**
 * Rızanın geri çekilebildiği yer (karar 0060, docs/kvkk.md). Yeni hesaplarda
 * kişiselleştirme ve anonim keşif katkısı varsayılan açık başlar; `/hesap`
 * sade kalsın diye anahtarlar burada, ayrı bir sayfadadır. Pazarlama e-postası
 * izni de buradadır (karar 0333).
 */
export default async function GizlilikTercihleriPage() {
  const user = await requireUser();
  const consents = await getConsents(getDatabase(), user.id);
  // Karar 0101, 0105: geri cekme bayraktan bagimsiz (izin varsa her zaman gorunur); izin yokken
  // bolum yalniz ozellik aciksa gorunur, boylece kapali bir ozellik hakkinda bilgi gosterilmez.
  const chatImageGranted = await hasChatImageConsent(getDatabase(), user.id);

  return (
    <div className={styles.page}>
      <nav className={styles.breadcrumb} aria-label="Konum">
        <Link href="/hesap" className={styles.link}>
          Hesabım
        </Link>{" "}
        › Gizlilik tercihleri
      </nav>
      <h1 className={styles.title}>Gizlilik tercihleri</h1>
      <p className={styles.text}>
        Kişiselleştirme ve anonim keşif yeni hesaplarda açık başlar. Tercihlerini istediğin zaman
        değiştirebilirsin; kapatınca ilgili kullanım durur.
      </p>
      <PrivacyTogglesClient
        historyAndPersonalization={consents.browsing_history || consents.personalization}
        publicDiscovery={consents.public_discovery}
        marketingEmail={consents.marketing_email}
        hasEmail={Boolean(user.email)}
      />
      {chatImageGranted || isChatImageEnabled() ? (
        <ChatImageConsentWithdraw granted={chatImageGranted} />
      ) : null}
      <section className={styles.list} aria-labelledby="veri-indir-baslik">
        <h2 id="veri-indir-baslik" className={styles.itemTitle}>
          Verilerin
        </h2>
        <p className={styles.text}>Hesabındaki verileri JSON dosyası olarak indirebilirsin.</p>
        {/* Düz `a`: indirme ucu sayfa değil; `Link` onu önceden getirmeye çalışırdı. */}
        <a href="/hesap/veri-indir" download className={`${styles.link} ${styles.download}`}>
          Verilerimi indir
        </a>
      </section>
    </div>
  );
}
