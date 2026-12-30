"use client";

import { Button } from "@arilla/ui";
import { unstable_rethrow, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import styles from "../account-list-page.module.css";
import { clearHistoryAction } from "./actions.ts";

/** Silme geri alınamaz: önce onay adımı; hata olursa panel açık kalır ve nedenini söyler. */
export function ClearHistoryButtonClient() {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const triggerRef = useRef<HTMLSpanElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (confirming) panelRef.current?.focus();
  }, [confirming]);

  function cancel() {
    setConfirming(false);
    setFailed(false);
    // `Button` ref almıyor; odak sarmalayıcıdaki düğmeye döner.
    triggerRef.current?.querySelector("button")?.focus();
  }

  async function confirm() {
    setPending(true);
    setFailed(false);
    try {
      await clearHistoryAction();
      setConfirming(false);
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
      <span ref={triggerRef}>
        <Button
          type="button"
          variant="secondary"
          aria-expanded={confirming}
          disabled={pending}
          onClick={() => setConfirming(true)}
        >
          Geçmişi sil
        </Button>
      </span>
      {confirming ? (
        <div
          ref={panelRef}
          className={styles.confirmPanel}
          role="alertdialog"
          aria-labelledby="gecmis-sil-baslik"
          aria-describedby="gecmis-sil-aciklama"
          tabIndex={-1}
          onKeyDown={(event) => {
            if (event.key === "Escape" && !pending) cancel();
          }}
        >
          <h2 id="gecmis-sil-baslik" className={styles.confirmTitle}>
            Gezinme geçmişini silmek istiyor musun?
          </h2>
          <p id="gecmis-sil-aciklama" className={styles.confirmText}>
            Bu işlem geri alınamaz.
          </p>
          {failed ? (
            <p className={styles.confirmText} role="alert">
              Geçmişin silinemedi. Biraz sonra tekrar dene.
            </p>
          ) : null}
          <div className={styles.confirmActions}>
            <Button
              type="button"
              variant="secondary"
              shape="pill"
              disabled={pending}
              onClick={confirm}
            >
              Evet, geçmişi sil
            </Button>
            <Button
              type="button"
              variant="secondary"
              shape="pill"
              disabled={pending}
              onClick={cancel}
            >
              Vazgeç
            </Button>
          </div>
        </div>
      ) : null}
    </>
  );
}
