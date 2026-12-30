"use client";

import { Button } from "@arilla/ui";
import Link from "next/link";
import { useState } from "react";
import { withdrawChatImageConsentAction } from "../../sohbet/actions.ts";
import { CHAT_IMAGE_CONSENT_COPY as COPY } from "../../sohbet/chat-image-consent-copy.ts";
import account from "../account.module.css";
import { Section } from "../account-ui.tsx";
import styles from "./page.module.css";

const SUMMARY_TITLES = [
  "Cihazından ne zaman çıkar",
  "Nasıl işlenir",
  "Saklama ve görünürlük",
  "Neleri ekleme",
] as const;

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

  // Metin sürümlüdür ve aynen gösterilir; burada yalnız cümlelere başlık verilir. Cümle sayısı
  // değişirse tek paragraf olarak kalır.
  const sentences = COPY.summary.split(/(?<=\.)\s+/);
  const titled = sentences.length === SUMMARY_TITLES.length;

  return (
    <Section id="chat-image-consent-title" title={COPY.settingsTitle}>
      <div className={account.panel}>
        <div className={styles.panelBody}>
          {state === "done" ? (
            <p className={styles.status} role="status">
              {COPY.settingsWithdrawn}
            </p>
          ) : (
            <p className={styles.status}>
              {granted ? COPY.settingsStatusGranted : COPY.settingsStatusNone}
            </p>
          )}
        </div>
        <div className={styles.panelBody}>
          {titled ? (
            <dl className={styles.facts}>
              {sentences.map((sentence, index) => (
                <div key={sentence}>
                  <dt className={styles.factTitle}>{SUMMARY_TITLES[index]}</dt>
                  <dd className={styles.fact}>{sentence}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className={styles.text}>{COPY.summary}</p>
          )}
          <p className={styles.text}>
            <Link href={COPY.detailsHref} className={styles.textLink}>
              {COPY.detailsLabel}
            </Link>
          </p>
        </div>
        {granted && state !== "done" ? (
          <div className={styles.panelBody}>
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
            {state === "error" ? (
              <p className={styles.text} role="alert">
                Tercihin kaydedilemedi. Biraz sonra tekrar dene.
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </Section>
  );
}
