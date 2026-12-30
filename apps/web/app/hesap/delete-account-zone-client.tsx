"use client";

import { Button } from "@arilla/ui";
import { useState } from "react";
import styles from "./account.module.css";
import { IconTile, Section } from "./account-ui.tsx";
import { DeleteAccountConfirmClient } from "./delete-account-button-client.tsx";
import pageStyles from "./page.module.css";

/** Güvenlik sayfasının hesap silme bölümü; onay ve eylem `DeleteAccountConfirmClient`'tadır. */
export function DeleteAccountZoneClient() {
  const [trigger, setTrigger] = useState<HTMLElement | null>(null);

  return (
    <Section id="hesap-sil-bolum" title="Tehlikeli işlemler" danger>
      <div className={`${styles.panel} ${styles.dangerPanel}`}>
        <div className={`${styles.row} ${pageStyles.dangerRow}`}>
          <IconTile name="trash" />
          <span className={styles.rowText}>
            <span className={styles.rowTitle}>Hesabı kalıcı olarak sil</span>
            <span className={styles.rowMeta}>Bu işlem geri alınamaz.</span>
          </span>
          <div className={pageStyles.dangerAction}>
            <Button
              type="button"
              variant="secondary"
              shape="pill"
              className={`${styles.dangerButton} ${styles.compactButton}`}
              aria-haspopup="dialog"
              onClick={(event) => setTrigger(event.currentTarget)}
            >
              Hesabı sil
            </Button>
          </div>
        </div>
      </div>
      {trigger ? (
        <DeleteAccountConfirmClient returnFocusTo={trigger} onCancel={() => setTrigger(null)} />
      ) : null}
    </Section>
  );
}
