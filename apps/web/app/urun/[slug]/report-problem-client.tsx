"use client";

import { useState, useTransition } from "react";
import styles from "./report-problem.module.css";
import { reportProblemAction } from "./report-problem-actions.ts";

const KINDS = [
  { kind: "match", label: "Yanlış ürün eşleşmesi" },
  { kind: "price", label: "Fiyat hatalı" },
  { kind: "link", label: "Mağaza bağlantısı çalışmıyor" },
] as const;

const MESSAGES = {
  received: "Bildirimin alındı. Onaylanırsa ManiPuan eklenir.",
  duplicate: "Bu sorunu daha önce bildirdin.",
  limit: "Onay bekleyen bildirimlerin var. Sonuçlanınca yeniden bildirebilirsin.",
  unavailable: "Bildirim şu an gönderilemedi.",
} as const;

/** Sorun bildirimi (karar 0382). Yalnız bayrak açık ve kullanıcı ManiPuan kazanabiliyorsa çizilir. */
export function ReportProblemClient({ productId }: { productId: number }) {
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <details className={styles.box}>
      <summary className={styles.summary}>Sorun bildir</summary>
      <div className={styles.options}>
        {KINDS.map((item) => (
          <button
            key={item.kind}
            type="button"
            className={styles.option}
            disabled={pending}
            onClick={() =>
              start(async () => {
                const result = await reportProblemAction(item.kind, productId).catch(
                  () => "unavailable" as const,
                );
                setMessage(MESSAGES[result]);
              })
            }
          >
            {item.label}
          </button>
        ))}
      </div>
      <p className={styles.status} role="status">
        {message}
      </p>
    </details>
  );
}
