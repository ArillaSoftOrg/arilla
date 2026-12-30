import type { ReactNode } from "react";
import { verifySession } from "../lib/dal.ts";
import { SubpageShell } from "../public-site-shell.tsx";
import styles from "./account.module.css";
import { AccountNavClient } from "./account-nav-client.tsx";
import { accountIdentity } from "./account-sections.tsx";

/**
 * Public site kabugu (header + menu paneli + footer) ve hesap merkezi gezinmesi (karar 0378).
 * Oturum kapisi sayfada; oturum yoksa sayfa yonlendirir, gezinme cizilmez.
 */
export default async function Layout({ children }: { children: ReactNode }) {
  const user = await verifySession();
  return (
    <SubpageShell currentPath="/hesap">
      {user ? (
        <div className={styles.frame}>
          <AccountNavClient identity={accountIdentity(user)} />
          <div className={styles.content}>{children}</div>
        </div>
      ) : (
        children
      )}
    </SubpageShell>
  );
}
