"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Button } from "./Button.tsx";
import styles from "./DeleteChatDialog.module.css";

export interface DeleteChatCopy {
  /** Tetikleyicinin adı ("Sohbeti sil"). */
  open: string;
  title: string;
  description: string;
  confirm: string;
  pending: string;
  cancel: string;
  close: string;
  failed: string;
  signedOut: string;
  missing: string;
}

export interface DeleteChatResult {
  status: "deleted" | "not_found" | "unauthorized" | "unavailable";
}

/** Sunucu eylemi; sahipliği ve oturumu sunucu denetler. */
export type DeleteChatAction = (conversationId: string) => Promise<DeleteChatResult>;

export interface DeleteChatDialogProps {
  copy: DeleteChatCopy;
  conversationId: string;
  /** Liste satırından açıldığında hangi sohbetin silineceği gösterilir. */
  chatTitle?: string;
  action: DeleteChatAction;
  /** Silme başarılı. */
  onDeleted: () => void;
  /** Silmeden kapandı; `gone`: sohbet zaten yokmuş (liste/ekran tazelenmeli). */
  onDismiss: (gone: boolean) => void;
}

type State = "confirm" | "pending" | "failed" | "signedOut" | "missing";

/**
 * Sohbet silme onayı (karar 0367). Yerel modal `<dialog>`: üst katmanda durur (açan panel ya da
 * başlık kırpamaz), odak tuzağını ve Escape'i tarayıcı verir. İlk odak "Vazgeç"tedir.
 * Bileşen açıkken çizilir; kapanınca çağıran onu kaldırır.
 */
export function DeleteChatDialog({
  copy,
  conversationId,
  chatTitle,
  action,
  onDeleted,
  onDismiss,
}: DeleteChatDialogProps) {
  const [state, setState] = useState<State>("confirm");
  const ref = useRef<HTMLDialogElement>(null);
  const busyRef = useRef(false);
  const titleId = useId();
  const textId = useId();

  useEffect(() => {
    const previous = document.activeElement;
    if (!ref.current?.open) ref.current?.showModal();
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected) {
        previous.focus({ preventScroll: true });
      }
    };
  }, []);

  function dismiss() {
    if (!busyRef.current) onDismiss(state === "missing");
  }

  async function confirm() {
    if (busyRef.current) return;
    busyRef.current = true;
    setState("pending");
    let status: DeleteChatResult["status"];
    try {
      status = (await action(conversationId)).status;
    } catch {
      status = "unavailable";
    }
    busyRef.current = false;
    if (status === "deleted") {
      onDeleted();
      return;
    }
    setState(
      status === "not_found" ? "missing" : status === "unauthorized" ? "signedOut" : "failed",
    );
  }

  const error =
    state === "failed"
      ? copy.failed
      : state === "signedOut"
        ? copy.signedOut
        : state === "missing"
          ? copy.missing
          : null;

  return (
    <dialog
      ref={ref}
      role="alertdialog"
      className={styles.dialog}
      aria-labelledby={titleId}
      aria-describedby={textId}
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
    >
      <h2 id={titleId} className={styles.title}>
        {copy.title}
      </h2>
      {chatTitle ? <p className={styles.chatTitle}>{chatTitle}</p> : null}
      <p id={textId} className={styles.text}>
        {copy.description}
      </p>
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      <div className={styles.actions}>
        <Button variant="secondary" shape="pill" disabled={state === "pending"} onClick={dismiss}>
          {state === "missing" ? copy.close : copy.cancel}
        </Button>
        {state === "missing" ? null : (
          <Button
            variant="secondary"
            shape="pill"
            disabled={state === "pending"}
            onClick={() => void confirm()}
          >
            {state === "pending" ? copy.pending : copy.confirm}
          </Button>
        )}
      </div>
    </dialog>
  );
}
