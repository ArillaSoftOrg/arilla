"use client";

import { Button } from "@arilla/ui";
import { unstable_rethrow } from "next/navigation";
import { useState } from "react";
import account from "./account.module.css";
import { deleteAccountAction } from "./actions.ts";
import { ConfirmDialog, DialogError, DialogText } from "./confirm-dialog-client.tsx";

/**
 * docs/pages.md: "Onay adımı vardır ama geri alınamaz olduğu açıkça yazılır."
 * (docs/copy.md `legal.delete_warning`). Güvenlik sayfasından açılır (karar 0378); asıl
 * silme `deleteAccountAction` (karar 0050) - bu bileşen yalnızca onay adımı.
 */
export function DeleteAccountConfirmClient({
  onCancel,
  returnFocusTo,
}: {
  onCancel: () => void;
  returnFocusTo?: HTMLElement | null;
}) {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function confirm() {
    setPending(true);
    setMessage(null);
    try {
      // Başarıda yönlendirme olur; dönen değer yalnızca reddedilen durum.
      const result = await deleteAccountAction();
      setMessage(result.message);
      setPending(false);
    } catch (error) {
      // Yönlendirme de hata olarak gelir; onu yutma.
      unstable_rethrow(error);
      setMessage("Hesabın silinemedi. Biraz sonra tekrar dene.");
      setPending(false);
    }
  }

  return (
    <ConfirmDialog
      title="Hesabını silmek istiyor musun?"
      busy={pending}
      returnFocusTo={returnFocusTo}
      onClose={onCancel}
      onSubmit={confirm}
      actions={
        <>
          <Button
            type="button"
            variant="secondary"
            shape="pill"
            disabled={pending}
            onClick={onCancel}
            data-autofocus
          >
            Vazgeç
          </Button>
          <Button
            type="submit"
            variant="secondary"
            shape="pill"
            className={account.destructiveButton}
            disabled={pending}
          >
            Evet, hesabımı sil
          </Button>
        </>
      }
    >
      <DialogText>Bu işlem geri alınamaz.</DialogText>
      {message ? <DialogError>{message}</DialogError> : null}
    </ConfirmDialog>
  );
}
