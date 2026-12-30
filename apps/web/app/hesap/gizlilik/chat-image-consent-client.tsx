"use client";

import { Button } from "@arilla/ui";
import Link from "next/link";
import { useState } from "react";
import { withdrawChatImageConsentAction } from "../../sohbet/actions.ts";
import { CHAT_IMAGE_CONSENT_COPY as COPY } from "../../sohbet/chat-image-consent-copy.ts";
import account from "../account.module.css";
import { Section } from "../account-ui.tsx";
import styles from "./page.module.css";

/**
 * Karar 0101, 0105: sohbet fotografi izninin durumu, bilgilendirmesi ve geri cekildigi
 * yer. Burada IZIN VERILMEZ: izin yalnizca fotograf eklerken, bilgilendirme seridinden
 * verilebilir. Izin yokken bolum yalnizca durumu ve bilgilendirmeyi gosterir.
 */
export function ChatImageConsentWithdraw({ granted }: { granted: boolean }) {
  const [state, setState] = useState<"idle" | "pending" | "done" | "error">("idle");

  async function withdraw() {
    setState("pending");
    try {
      const { status } = await withdrawChatImageConsentAction();
      setState(status === "saved" ? "done" : "error");
    } catch {
      setState("error");
    }
  }

  return (
    <Section id="chat-image-consent-title" title={COPY.settingsTitle}>
      <div className={account.panel}>
        <div className={styles.panelBody}>
          <p className={styles.text}>{COPY.summary}</p>
          <p className={styles.text}>
            <Link href={COPY.detailsHref} className={styles.textLink}>
              {COPY.detailsLabel}
            </Link>
          </p>
          {state === "done" ? (
            <p className={styles.text} role="status">
              {COPY.settingsWithdrawn}
            </p>
          ) : granted ? (
            <>
              <p className={styles.text}>{COPY.settingsStatusGranted}</p>
              <p className={styles.text}>{COPY.settingsDescription}</p>
              <Button
                type="button"
                variant="secondary"
                shape="pill"
                disabled={state === "pending"}
                onClick={() => void withdraw()}
              >
                {COPY.settingsWithdraw}
              </Button>
            </>
          ) : (
            <p className={styles.text}>{COPY.settingsStatusNone}</p>
          )}
          {state === "error" ? (
            <p className={styles.text} role="alert">
              Tercihin kaydedilemedi. Biraz sonra tekrar dene.
            </p>
          ) : null}
        </div>
      </div>
    </Section>
  );
}
