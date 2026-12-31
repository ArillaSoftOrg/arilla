"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { logoutAction } from "../cikis-actions.ts";
import styles from "./account.module.css";
import { ACCOUNT_SECTIONS, type AccountIdentity, Avatar } from "./account-sections.tsx";
import { Icon } from "./account-ui.tsx";

const HUB = "/hesap";

/**
 * Hesap merkezi gezinmesi (karar 0378): masaüstünde sol sütun, mobilde alt sayfalarda "Hesabım"
 * geri bağlantısı (mobil menü `/hesap` sayfasının kendisindedir). Genel bakışta kimlik sayfanın
 * başlığındadır; sütunda tekrar edilmez.
 */
export function AccountNavClient({ identity }: { identity: AccountIdentity }) {
  const pathname = usePathname();

  return (
    <>
      {pathname === HUB ? null : (
        <Link href={HUB} className={styles.back}>
          <Icon name="back" />
          Hesabım
        </Link>
      )}
      <nav className={styles.nav} aria-label="Hesap ayarları">
        {pathname === HUB ? null : (
          <div className={styles.identity}>
            <Avatar identity={identity} />
            <span className={styles.identityText}>
              <span className={styles.identityName}>{identity.name}</span>
              <span className={styles.identityEmail}>{identity.email}</span>
            </span>
          </div>
        )}
        {[{ href: HUB, label: "Hesabım", icon: "user" as const }, ...ACCOUNT_SECTIONS].map(
          (item) => (
            <Link
              key={item.href}
              href={item.href}
              className={styles.navLink}
              aria-current={pathname === item.href ? "page" : undefined}
            >
              <Icon name={item.icon} size={18} />
              <span data-reserve-label={item.label}>{item.label}</span>
            </Link>
          ),
        )}
        <form action={logoutAction} className={styles.navFooter}>
          <button type="submit" className={styles.navLink}>
            <Icon name="out" size={18} />
            Çıkış yap
          </button>
        </form>
      </nav>
    </>
  );
}
