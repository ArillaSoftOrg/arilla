"use client";

import { classifyError, type PublicError } from "@arilla/core/errors";
import { Button, formatTRY, Input } from "@arilla/ui";
import { useRef, useState } from "react";
import { ErrorView } from "../../error-view.tsx";
import { trackEvent } from "../../lib/track-event.ts";
import { LoginGateModal } from "../../login-gate-modal-client.tsx";
import { createAlertAction, saveItemAction } from "./actions.ts";
import styles from "./product-page.module.css";

export interface ProductActionsClientProps {
  productId: number;
  /** Karar 0216: yalnızca `save_item` ölçümü için. */
  itemName?: string;
  itemCategory?: string | null;
  storeName?: string | null;
  isInStock: boolean;
  /** Teklif var ama hiçbiri stokta değil: alarm düğmesi stok alarmını adıyla söyler. */
  soldOut?: boolean;
  /** Sunucudaki gerçek durum (karar 0366); misafirde hepsi boştur. */
  initialSaved?: boolean;
  initialPriceDropTargetKurus?: number | null;
  initialRestockAlert?: boolean;
  /** Girdi alanının ön dolgusu için, TL cinsinden (tam sayı). */
  currentPriceTRY: number | null;
  /** Eylem satırının sonuna eklenen düğme (Paylaş); kaydet/alarm ile aynı satırda durur. */
  children?: React.ReactNode;
}

type SaveState = "idle" | "pending" | "saved";
type AlertState = "idle" | "pending" | "created";

/**
 * docs/copy.md `action.save`/`action.saved`/`action.create_alert`, docs/
 * pages.md bölüm 8. Girişi olmayan ziyaretçi için `/giris`'e düz link yerine
 * ortak giriş modalı açılır (decision 0002, trigger=save/alert).
 *
 * "Fiyat alarmı kur" ürünün stok durumuna göre farklı `kind` üretir: stokta
 * ise hedef fiyat sorup `price_drop`, değilse doğrudan `restock` - tek buton,
 * copy.md'nin tek `action.create_alert` anahtarına karşılık gelir.
 */
export function ProductActionsClient({
  productId,
  itemName,
  itemCategory,
  storeName,
  isInStock,
  currentPriceTRY,
  soldOut = false,
  initialSaved = false,
  initialPriceDropTargetKurus = null,
  initialRestockAlert = false,
  children,
}: ProductActionsClientProps) {
  // Stokta olan üründe düğme fiyat alarmını, olmayan üründe stok alarmını temsil eder.
  const serverAlert = isInStock ? initialPriceDropTargetKurus !== null : initialRestockAlert;
  const [saveState, setSaveState] = useState<SaveState>(initialSaved ? "saved" : "idle");
  const [alertState, setAlertState] = useState<AlertState>(serverAlert ? "created" : "idle");
  const [showPriceForm, setShowPriceForm] = useState(false);
  const [targetPrice, setTargetPrice] = useState(
    currentPriceTRY !== null ? String(currentPriceTRY) : "",
  );
  const [loginModalOpen, setLoginModalOpen] = useState(false);
  // Sunucu eylemi firlatirsa dugme "pending"de takili kalmaz; hata satir ici gorunur (karar 0104).
  const [failure, setFailure] = useState<{ error: PublicError; retry: () => void } | null>(null);
  // Istek sirasinda dugme `disabled` olur ve tarayici odagi <body>'ye tasir;
  // modal kapaninca odagin donecegi dugme burada tutulur.
  const modalTriggerRef = useRef<HTMLElement | null>(null);

  // Sunucu yeni durum gönderdiğinde (yeniden doğrulama, geri dönüş, silme) istemci ona uyar.
  const serverState = `${initialSaved}:${serverAlert}:${initialPriceDropTargetKurus}`;
  const [seenServerState, setSeenServerState] = useState(serverState);
  if (seenServerState !== serverState) {
    setSeenServerState(serverState);
    setSaveState(initialSaved ? "saved" : "idle");
    setAlertState(serverAlert ? "created" : "idle");
  }

  function reportFailure(thrown: unknown, retry: () => void) {
    const digest = (thrown as { digest?: unknown } | null)?.digest;
    setFailure({
      error: {
        code: classifyError(thrown, { client: true }),
        ...(typeof digest === "string" && digest ? { reference: digest } : {}),
      },
      retry,
    });
  }

  async function handleSave(event?: React.MouseEvent<HTMLButtonElement>) {
    if (event) modalTriggerRef.current = event.currentTarget;
    if (saveState === "pending" || saveState === "saved") return;
    setSaveState("pending");
    setFailure(null);
    let status: Awaited<ReturnType<typeof saveItemAction>>;
    try {
      status = await saveItemAction(productId);
    } catch (thrown) {
      setSaveState("idle");
      reportFailure(thrown, () => void handleSave());
      return;
    }
    if (status === "unauthenticated") {
      setSaveState("idle");
      setLoginModalOpen(true);
      return;
    }
    setSaveState("saved");
    trackEvent("save_item", {
      item_id: String(productId),
      ...(itemName ? { item_name: itemName } : {}),
      ...(itemCategory ? { item_category: itemCategory } : {}),
      ...(storeName ? { store_name: storeName } : {}),
    });
  }

  async function handleAlertButtonClick(event: React.MouseEvent<HTMLButtonElement>) {
    // Fiyat formu gonderiminde "Kur" dugmesi kaldirilir; odak alarm dugmesine doner.
    modalTriggerRef.current = event.currentTarget;
    if (alertState !== "idle") return;
    if (isInStock) {
      setShowPriceForm(true);
      return;
    }
    await submitAlert({ productId, kind: "restock" });
  }

  async function handlePriceFormSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const tl = Number(targetPrice);
    if (!Number.isFinite(tl) || tl <= 0) return;
    await submitAlert({ productId, kind: "price_drop", targetPrice: Math.round(tl * 100) });
  }

  async function submitAlert(input: Parameters<typeof createAlertAction>[0]) {
    setAlertState("pending");
    setShowPriceForm(false);
    setFailure(null);
    let status: Awaited<ReturnType<typeof createAlertAction>>;
    try {
      status = await createAlertAction(input);
    } catch (thrown) {
      setAlertState("idle");
      reportFailure(thrown, () => void submitAlert(input));
      return;
    }
    if (status === "unauthenticated") {
      setAlertState("idle");
      setLoginModalOpen(true);
      return;
    }
    setAlertState("created");
  }

  return (
    <div className={styles.actions}>
      <div className={styles.actionButtons}>
        <Button
          type="button"
          variant="secondary"
          disabled={saveState !== "idle"}
          onClick={handleSave}
          className={styles.actionButton}
        >
          {saveState === "saved" ? "Kaydedildi" : "Kaydet"}
        </Button>
        <Button
          type="button"
          variant={soldOut ? "accent" : "secondary"}
          disabled={alertState !== "idle"}
          onClick={handleAlertButtonClick}
          className={styles.actionButton}
        >
          {alertState === "created"
            ? "Alarm kuruldu"
            : soldOut
              ? "Stoğa gelince haber ver"
              : "Fiyat alarmı kur"}
        </Button>
        {children ? <div className={styles.actionShare}>{children}</div> : null}
      </div>

      {/* Canli bolge once bos olarak var olmali ki sonradan gelen metin okunsun. */}
      <p role="status" className={styles.statusText}>
        {alertState === "created"
          ? isInStock
            ? `${
                initialPriceDropTargetKurus !== null
                  ? formatTRY(initialPriceDropTargetKurus)
                  : `${targetPrice} TL`
              } altına düşünce haber vereceğiz.`
            : "Stoğa girince haber vereceğiz."
          : null}
      </p>

      {failure ? <ErrorView error={failure.error} onRetry={failure.retry} /> : null}

      {showPriceForm ? (
        <form onSubmit={handlePriceFormSubmit} className={styles.alertForm}>
          <div className={styles.alertField}>
            <Input
              label="Hedef fiyat (TL)"
              hint="TL altına düşünce haber ver"
              type="number"
              inputMode="numeric"
              min={1}
              step={1}
              value={targetPrice}
              onChange={(event) => setTargetPrice(event.target.value)}
              className="tabular-nums"
            />
          </div>
          <Button type="submit" variant="primary" className={styles.alertSubmit}>
            Kur
          </Button>
        </form>
      ) : null}

      <LoginGateModal
        open={loginModalOpen}
        onClose={() => setLoginModalOpen(false)}
        returnFocusRef={modalTriggerRef}
      />
    </div>
  );
}
