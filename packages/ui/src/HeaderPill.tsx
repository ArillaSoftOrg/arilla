import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode } from "react";
import styles from "./HeaderPill.module.css";

interface PillContent {
  /** Simge; etiket dar cubukta gizlenir, bu yuzden `label` her zaman verilir. */
  icon: ReactNode;
  label: string;
}

export type HeaderPillButtonProps = PillContent &
  Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children" | "className">;
export type HeaderPillLinkProps = PillContent &
  Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "children" | "className">;

/** Sohbet cubugu kapsul dugmesi (Paylas gibi): simge + etiket; etiket gorunmese de ekran okuyucuya okunur. */
export function HeaderPillButton({ icon, label, type = "button", ...rest }: HeaderPillButtonProps) {
  return (
    <button type={type} className={styles.pill} {...rest}>
      <span aria-hidden="true" className={styles.icon}>
        {icon}
      </span>
      <span className={styles.label}>{label}</span>
    </button>
  );
}

/** Ayni gorunumde baglanti (Yeni arama gibi). */
export function HeaderPillLink({ icon, label, ...rest }: HeaderPillLinkProps) {
  return (
    // biome-ignore lint/a11y/useValidAnchor: href cagirandan gelir.
    <a className={styles.pill} {...rest}>
      <span aria-hidden="true" className={styles.icon}>
        {icon}
      </span>
      <span className={styles.label}>{label}</span>
    </a>
  );
}
