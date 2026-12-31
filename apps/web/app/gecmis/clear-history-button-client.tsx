"use client";

import { Button, ConfirmDialog, DialogError, DialogText } from "@arilla/ui";
import { unstable_rethrow, useRouter } from "next/navigation";
import { useState } from "react";
import { clearHistoryAction } from "./actions.ts";

/** Silme geri alınamaz: önce onay penceresi; hata olursa pencere açık kalır ve nedenini söyler. */
export function ClearHistoryButtonClient() {
  const router = useRouter();
  const [trigger, setTrigger] = useState<HTMLElement | null>(null);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  function cancel() {
    setTrigger(null);
    setFailed(false);
  }

  async function confirm() {
    setPending(true);
    setFailed(false);
    try {
      await clearHistoryAction();
      setTrigger(null);
      router.refresh();
    } catch (error) {
      // Oturum düştüyse yönlendirme de hata olarak gelir; onu yutma.
      unstable_rethrow(error);
      setFailed(true);
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <Button
        type="button"
        variant="secondary"
        aria-haspopup="dialog"
        disabled={pending}
        onClick={(event) => setTrigger(event.currentTarget)}
      >
        Geçmişi sil
      </Button>
      {trigger ? (
        <ConfirmDialog
          title="Gezinme geçmişin silinsin mi?"
          busy={pending}
          returnFocusTo={trigger}
          onClose={cancel}
          onSubmit={confirm}
          actions={
            <>
              <Button
                type="button"
                variant="secondary"
                shape="pill"
                disabled={pending}
                onClick={cancel}
                data-autofocus
              >
                Vazgeç
              </Button>
              <Button
                type="submit"
                variant="danger"
                shape="pill"
                disabled={pending}
                aria-busy={pending}
              >
                {pending ? "Siliniyor" : "Geçmişi sil"}
              </Button>
            </>
          }
        >
          <DialogText>Baktığın ürünlerin listesi silinir. Bu işlem geri alınamaz.</DialogText>
          {failed ? <DialogError>Geçmişin silinemedi. Biraz sonra tekrar dene.</DialogError> : null}
        </ConfirmDialog>
      ) : null}
    </>
  );
}
