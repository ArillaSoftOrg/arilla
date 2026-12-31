"use client";

import { useRef, useState } from "react";
import { Button } from "./Button.tsx";
import { ConfirmDialog, DialogError, DialogSubject, DialogText } from "./ConfirmDialog.tsx";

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
 * Sohbet silme onayı (karar 0367); pencere davranışı ortak `ConfirmDialog`'dadır (karar 0395).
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
  const busyRef = useRef(false);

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

  const pending = state === "pending";

  return (
    <ConfirmDialog
      title={copy.title}
      busy={pending}
      onClose={() => onDismiss(state === "missing")}
      onSubmit={confirm}
      actions={
        <>
          <Button
            variant="secondary"
            shape="pill"
            disabled={pending}
            onClick={() => onDismiss(state === "missing")}
            data-autofocus
          >
            {state === "missing" ? copy.close : copy.cancel}
          </Button>
          {state === "missing" ? null : (
            <Button
              type="submit"
              variant="danger"
              shape="pill"
              disabled={pending}
              aria-busy={pending}
            >
              {pending ? copy.pending : copy.confirm}
            </Button>
          )}
        </>
      }
    >
      {chatTitle ? <DialogSubject>{chatTitle}</DialogSubject> : null}
      <DialogText>{copy.description}</DialogText>
      {error ? <DialogError>{error}</DialogError> : null}
    </ConfirmDialog>
  );
}
