import { hasPasswordCredential, isStaffRole, listOwnSessions } from "@arilla/core";
import { getDatabase } from "@arilla/db";
import type { Metadata } from "next";
import Link from "next/link";
import { CREDENTIAL_COPY as COPY } from "../../giris/credential-copy.ts";
import { requireUser } from "../../lib/dal.ts";
import account from "../account.module.css";
import { Icon, IconTile, PageHeader, Section } from "../account-ui.tsx";
import { DeleteAccountZoneClient } from "../delete-account-zone-client.tsx";
import styles from "./page.module.css";
import { ChangePasswordForm, SetupPasswordForm } from "./sifre-forms-client.tsx";

export const metadata: Metadata = {
  title: "Güvenlik",
  robots: { index: false, follow: false },
};

/**
 * docs/routes.md `/hesap/sifre` (karar 0150, 0378): Güvenlik. Şifresi olan hesap şifresini
 * değiştirir (bu oturum dışındaki oturumlar kapanır); şifresi olmayan hesap (yalnız Google/Apple)
 * kendi adresine şifre belirleme bağlantısı ister. Personel hesapları ve e-postasız hesaplar şifre
 * kullanmaz: onlarda şifre bölümü çizilmez, oturum bağlantısı ve hesap silme kalır.
 */
export default async function GuvenlikPage() {
  const user = await requireUser();
  const db = getDatabase();
  const usesPassword = !isStaffRole(user.role) && Boolean(user.email);
  const [hasPassword, sessions] = await Promise.all([
    usesPassword ? hasPasswordCredential(db, user.id) : false,
    listOwnSessions(db, user),
  ]);

  return (
    <>
      <PageHeader title="Güvenlik" lead="Şifreni ve hesabına erişimi buradan yönet." />
      {usesPassword ? (
        <Section id="guvenlik-sifre" title={hasPassword ? COPY.changeTitle : COPY.setupTitle}>
          <div className={`${account.panel} ${styles.card}`}>
            <div className={styles.cardBody}>
              <div className={hasPassword ? `${styles.aside} ${styles.wideOnly}` : styles.aside}>
                <IconTile name="lock" />
                <p className={styles.text}>
                  {hasPassword
                    ? "Şifreni değiştirdiğinde bu cihaz açık kalır, diğer oturumların kapatılır."
                    : COPY.setupBody}
                </p>
              </div>
              <div className={styles.formColumn}>
                {hasPassword ? <ChangePasswordForm /> : <SetupPasswordForm />}
              </div>
            </div>
          </div>
        </Section>
      ) : null}
      <Section id="guvenlik-oturumlar" title="Açık oturumlar">
        <div className={account.panel}>
          <Link href="/hesap/oturumlar" className={account.row}>
            <IconTile name="devices" />
            <span className={account.rowText}>
              <span className={account.rowTitle}>Oturumlar ve cihazlar</span>
              <span className={account.rowMeta}>{sessions.length} açık oturum</span>
            </span>
            <Icon name="chevron" size={18} />
          </Link>
        </div>
      </Section>
      <DeleteAccountZoneClient />
    </>
  );
}
