"use client";

/** Onaylı kart kalbi (karar 0399): sohbet ve diğer kartlar aynı düğmeyi çizer. */
import { HeartIcon } from "@arilla/ui";
import styles from "../sohbet/chat-product-tools.module.css";

export function HeartButton({
  saved,
  productTitle,
  disabled = false,
  hint,
  onClick,
}: {
  saved: boolean;
  productTitle: string;
  disabled?: boolean;
  /** Fare üstü metni; verilmezse duruma göre. */
  hint?: string;
  onClick: () => void;
}) {
  return (
    <div className={styles.cardActions}>
      <button
        type="button"
        className={styles.iconButton}
        aria-label={`${saved ? "Kaydettiklerinden kaldır" : "Kaydet"}: ${productTitle}`}
        title={hint ?? (saved ? "Kaydedildi" : "Kaydet")}
        aria-pressed={saved}
        disabled={disabled}
        onClick={onClick}
      >
        <HeartIcon filled={saved} size={20} />
      </button>
    </div>
  );
}
