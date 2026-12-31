"use client";

import { type FormEvent, type ReactNode, useEffect, useId, useRef } from "react";
import styles from "./ConfirmDialog.module.css";

export interface ConfirmDialogProps {
  title: string;
  /** Açıklama; `aria-describedby` ile okunur. */
  children: ReactNode;
  /** Açıklamanın dışında kalan alanlar (ör. şifre). */
  fields?: ReactNode;
  /** Vazgeç ve onay düğmeleri; klavye açıkken de görünür kalır. */
  actions: ReactNode;
  /** İşlem sürerken pencere kapanmaz. */
  busy: boolean;
  /** Kapanınca odağın döneceği öğe. Safari tıklanan düğmeyi odaklamaz; o yüzden açıkça verilir. */
  returnFocusTo?: HTMLElement | null;
  onClose: () => void;
  onSubmit: () => void | Promise<void>;
  /** Form alanlarını okumak için. */
  formRef?: React.Ref<HTMLFormElement>;
}

/**
 * Tek onay penceresi (karar 0378, 0395): yerel modal `<dialog>` (üst katman, odak tuzağı),
 * Escape, kaydırma kilidi, odağın geri verilmesi ve görünür alana (mobil klavye) göre yükseklik.
 * İlk odak `data-autofocus` taşıyan güvenli düğmededir (Vazgeç). Düğme sırası: solda Vazgeç,
 * sağda işlem; sığmazsa alt alta. Açıkken çizilir; kapanınca çağıran kaldırır.
 */
export function ConfirmDialog({
  title,
  children,
  fields,
  actions,
  busy,
  returnFocusTo,
  onClose,
  onSubmit,
  formRef,
}: ConfirmDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const textId = useId();
  const returnRef = useRef(returnFocusTo);
  const wasBusy = useRef(false);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const previous = returnRef.current ?? document.activeElement;
    if (!dialog.open) dialog.showModal();
    dialog.querySelector<HTMLElement>("[data-autofocus]")?.focus();

    const root = document.documentElement;
    const overflow = root.style.overflow;
    root.style.overflow = "hidden";

    // Mobil klavye yalnız görünür alanı küçültür; `dvh` bunu her tarayıcıda izlemez.
    const viewport = window.visualViewport;
    const fit = () => {
      if (!viewport) return;
      dialog.style.setProperty("--visible-top", `${viewport.offsetTop}px`);
      dialog.style.setProperty("--visible-height", `${viewport.height}px`);
    };
    fit();
    viewport?.addEventListener("resize", fit);
    viewport?.addEventListener("scroll", fit);

    return () => {
      viewport?.removeEventListener("resize", fit);
      viewport?.removeEventListener("scroll", fit);
      root.style.overflow = overflow;
      if (previous instanceof HTMLElement && previous.isConnected) {
        previous.focus({ preventScroll: true });
      }
    };
  }, []);

  // İşlem sürerken düğmeler devre dışı kalır ve odak gövdeye düşer: o durumda Escape pencereye
  // ulaşmaz, tarayıcı pencereyi kendi kapatabilir. Odak pencerede tutulur, sonra geri verilir.
  useEffect(() => {
    const dialog = ref.current;
    if (busy) dialog?.focus();
    else if (wasBusy.current && document.activeElement === dialog) {
      dialog?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    }
    wasBusy.current = busy;
  }, [busy]);

  function dismiss() {
    if (!busy) onClose();
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!busy) void onSubmit();
  }

  return (
    <dialog
      ref={ref}
      role="alertdialog"
      className={styles.dialog}
      tabIndex={-1}
      aria-labelledby={titleId}
      aria-describedby={textId}
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
      onKeyDown={(event) => {
        // Chromium art arda ikinci Escape'te `cancel` göndermeden kapatır; tuş burada karşılanır.
        // `preventDefault` alttaki yüzeye (Kütüphane menüsü) tuşun kullanıldığını da söyler.
        if (event.key !== "Escape") return;
        event.preventDefault();
        dismiss();
      }}
    >
      <form ref={formRef} onSubmit={submit} className={styles.form}>
        <h2 id={titleId} className={styles.title}>
          {title}
        </h2>
        <div className={styles.body}>
          <div id={textId} className={styles.stack}>
            {children}
          </div>
          {fields}
        </div>
        <div className={styles.actions}>{actions}</div>
      </form>
    </dialog>
  );
}

/** Neyin etkileneceği: sohbet adı gibi. */
export function DialogSubject({ children }: { children: ReactNode }) {
  return <p className={styles.subject}>{children}</p>;
}

export function DialogText({ children }: { children: ReactNode }) {
  return <p className={styles.text}>{children}</p>;
}

export function DialogError({ children }: { children: ReactNode }) {
  return (
    <p className={styles.error} role="alert">
      {children}
    </p>
  );
}
