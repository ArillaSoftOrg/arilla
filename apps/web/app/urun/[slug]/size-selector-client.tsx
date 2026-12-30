"use client";

import { SizeSelector, type SizeSelectorOption } from "@arilla/ui";
import { useId, useState } from "react";
import { LoginGateModal } from "../../login-gate-modal-client.tsx";
import { createAlertAction } from "./actions.ts";
import styles from "./product-page.module.css";

export interface SizeSelectorClientProps {
  productId: number;
  sizes: readonly SizeSelectorOption[];
  /** Kullanıcının sunucuda duran beden alarmları (karar 0366). */
  alertedSizes?: readonly { sizeNorm: string; label: string }[];
}

/** docs/copy.md `alert.size_created`. Olmayan bedene tıklama -> `size_restock` alarmı. */
export function SizeSelectorClient({
  productId,
  sizes,
  alertedSizes = [],
}: SizeSelectorClientProps) {
  // Bu oturumda kurulanlar; sunucudaki liste yenilendikçe ona eklenir.
  const [justNotified, setJustNotified] = useState<ReadonlySet<string>>(new Set());
  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const labelId = useId();
  const serverNorms = new Set(alertedSizes.map((size) => size.sizeNorm));

  async function handleNotifyMe(sizeNorm: string) {
    if (serverNorms.has(sizeNorm) || justNotified.has(sizeNorm)) return;
    const status = await createAlertAction({ productId, kind: "size_restock", sizeNorm });
    if (status === "unauthenticated") {
      setLoginModalOpen(true);
      return;
    }
    setJustNotified((prev) => new Set(prev).add(sizeNorm));
  }

  if (sizes.length === 0) return null;

  const notified = [
    ...alertedSizes.map((size) => size.label),
    ...sizes
      .filter((size) => justNotified.has(size.sizeNorm) && !serverNorms.has(size.sizeNorm))
      .map((size) => size.label),
  ];

  return (
    <div className={styles.fieldGroup}>
      <p id={labelId} className={styles.fieldLabel}>
        Beden
      </p>
      <SizeSelector
        sizes={sizes}
        unavailableLabel="Bu beden şu an yok"
        notifyMeLabel="Bu beden gelince haber ver"
        onNotifyMe={handleNotifyMe}
        aria-labelledby={labelId}
      />
      {/* Canli bolge once bos olarak var olmali ki sonradan gelen metin okunsun. */}
      <p role="status" className={styles.statusText}>
        {notified.length > 0
          ? `${notified.join(", ")} ${notified.length > 1 ? "bedenleri" : "bedeni"} gelince haber vereceğiz.`
          : null}
      </p>
      <LoginGateModal
        open={loginModalOpen}
        onClose={() => setLoginModalOpen(false)}
        title="Stok bildirimi için giriş yap"
        description="Girişten sonra bu sayfaya dönersin; bedene yeniden basman yeterli."
      />
    </div>
  );
}
