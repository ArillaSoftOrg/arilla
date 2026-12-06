import type { ButtonHTMLAttributes, ReactNode } from "react";
import styles from "./HeaderCircleButton.module.css";

export interface HeaderCircleButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children" | "className"> {
  /** Ikon; metin yok, bu yuzden `aria-label` zorunlu. */
  children?: ReactNode;
  "aria-label": string;
}

/**
 * Sohbet basligi eylem dugmesi (paylas gibi): dairesel, ince cerceveli, 44 px dokunma hedefi.
 * Ara dugmesiyle (`HomeHeader` `.chatActionIcon`) ayni gorunum.
 */
export function HeaderCircleButton({
  children,
  type = "button",
  ...rest
}: HeaderCircleButtonProps) {
  return (
    <button type={type} className={styles.button} {...rest}>
      {children}
    </button>
  );
}
