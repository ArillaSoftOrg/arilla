"use client";

import { classifyError, type PublicError } from "@arilla/core/errors";
import { formatHistoryDate, type LastSighting } from "@arilla/core/price-history-view";
import { parseTargetPrice, targetPriceProblem } from "@arilla/core/target-price";
import { BellIcon, BookmarkIcon, Button, CheckIcon, formatTRY, Input } from "@arilla/ui";
import { useEffect, useRef, useState } from "react";
import { ErrorView } from "../../error-view.tsx";
import { trackEvent } from "../../lib/track-event.ts";
import { LoginGateModal } from "../../login-gate-modal-client.tsx";
import { createAlertAction, saveItemAction } from "./actions.ts";
import styles from "./product-page.module.css";

export interface ProductActionsClientProps {
  productId: number;
  /** Kanonik ürün yolu (seçili `?boyut=` dahil): girişten sonra dönülecek adres. */
  returnPath: string;
  /** Karar 0216: yalnızca `save_item` ölçümü için. */
  itemName?: string;
  itemCategory?: string | null;
  storeName?: string | null;
  /** Teklif var ama hiçbiri stokta değil: alarm düğmesi stok alarmını adıyla söyler. */
  soldOut?: boolean;
  /** Sunucudaki gerçek durum (karar 0366); misafirde hepsi boştur. */
  initialSaved?: boolean;
  initialPriceDropTargetKurus?: number | null;
  initialRestockAlert?: boolean;
  /** Hedefin altında olması gereken güncel fiyat (karar 0369); bilinmiyorsa null. */
  currentPriceKurus: number | null;
  /** Fiyat güncel olarak doğrulanamıyorsa: "son görülen fiyat" ve gözlem günü (karar 0372). */
  sighting?: LastSighting | null;
  /** Fiyat seçeneğe göre değişiyor: güncel fiyat tüm seçeneklerin en düşüğüdür. */
  variantPriced?: boolean;
  /** Misafirken girilip girişten sonra geri gelen hedef; onaysız alarm kurulmaz. */
  pendingTargetKurus?: number | null;
  /** Eylem satırının sonuna eklenen düğme (Paylaş); kaydet/alarm ile aynı satırda durur. */
  children?: React.ReactNode;
}

type SaveState = "idle" | "pending" | "saved";
type AlertState = "idle" | "pending" | "created";

/** docs/copy.md `auth.modal_*`: giriş penceresi yapılmak istenen işlemi söyler (karar 0369). */
interface LoginPrompt {
  title: string;
  description: string;
  next: string;
}

/** Girdi alanına yazılan biçim: "1299" ya da "1299,90". */
function toInputValue(kurus: number): string {
  const remainder = kurus % 100;
  const whole = Math.floor(kurus / 100);
  return remainder === 0 ? String(whole) : `${whole},${String(remainder).padStart(2, "0")}`;
}

const PRICE_UNKNOWN_TEXT =
  "Bu ürünün güncel fiyatını doğrulayamıyoruz, bu yüzden hedef fiyat alarmı şu an kurulamıyor.";

/** URL'deki bekleyen hedefi siler: yenileme onayı yeniden açmasın. */
function dropPendingTargetFromUrl(): void {
  const url = new URL(window.location.href);
  if (!url.searchParams.has("alarm")) return;
  url.searchParams.delete("alarm");
  window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
}

/**
 * docs/copy.md `action.save`/`action.saved`/`action.create_alert`, docs/
 * pages.md bölüm 8. Girişi olmayan ziyaretçi için `/giris`'e düz link yerine
 * ortak giriş modalı açılır (decision 0002, trigger=save/alert).
 *
 * "Fiyat alarmı kur" stok durumuna göre farklı `kind` üretir: satılıyorsa hedef
 * fiyat sorup `price_drop`, stokta yoksa doğrudan `restock`. Güncel fiyat
 * bilinmiyorsa alarm yerine boş durum gösterilir (karar 0369).
 */
export function ProductActionsClient({
  productId,
  returnPath,
  itemName,
  itemCategory,
  storeName,
  soldOut = false,
  initialSaved = false,
  initialPriceDropTargetKurus = null,
  initialRestockAlert = false,
  currentPriceKurus,
  sighting = null,
  variantPriced = false,
  pendingTargetKurus = null,
  children,
}: ProductActionsClientProps) {
  // Stokta olmayan üründe düğme stok alarmını, diğerlerinde fiyat alarmını temsil eder.
  const serverAlert = soldOut ? initialRestockAlert : initialPriceDropTargetKurus !== null;
  const [saveState, setSaveState] = useState<SaveState>(initialSaved ? "saved" : "idle");
  const [alertState, setAlertState] = useState<AlertState>(serverAlert ? "created" : "idle");
  // Girişten dönen hedef: onay paneli açık gelir; alarm yalnızca düğmeye basılınca kurulur.
  const [confirming, setConfirming] = useState(
    pendingTargetKurus !== null && !serverAlert && !soldOut && currentPriceKurus !== null,
  );
  const [showPanel, setShowPanel] = useState(
    pendingTargetKurus !== null && !serverAlert && !soldOut,
  );
  const [targetText, setTargetText] = useState(
    pendingTargetKurus !== null ? toInputValue(pendingTargetKurus) : "",
  );
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [createdTarget, setCreatedTarget] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(() => {
    if (pendingTargetKurus === null) return null;
    if (soldOut) return "Ürün şu an stokta görünmüyor; fiyat alarmı kurulmadı.";
    if (initialPriceDropTargetKurus !== null) {
      return `Bu üründe zaten bir fiyat alarmın var; girdiğin ${formatTRY(pendingTargetKurus)} uygulanmadı.`;
    }
    return null;
  });
  const [loginPrompt, setLoginPrompt] = useState<LoginPrompt | null>(null);
  // Sunucu eylemi firlatirsa dugme "pending"de takili kalmaz; hata satir ici gorunur (karar 0104).
  const [failure, setFailure] = useState<{ error: PublicError; retry: () => void } | null>(null);
  // Istek sirasinda dugme `disabled` olur ve tarayici odagi <body>'ye tasir;
  // modal kapaninca odagin donecegi dugme burada tutulur.
  const modalTriggerRef = useRef<HTMLElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  // Sunucu yeni durum gönderdiğinde (yeniden doğrulama, geri dönüş, silme) istemci ona uyar.
  const serverState = `${initialSaved}:${serverAlert}:${initialPriceDropTargetKurus}`;
  const [seenServerState, setSeenServerState] = useState(serverState);
  if (seenServerState !== serverState) {
    setSeenServerState(serverState);
    setSaveState(initialSaved ? "saved" : "idle");
    setAlertState(serverAlert ? "created" : "idle");
    if (serverAlert) setShowPanel(false);
  }

  // Panel açılınca odak hedef fiyat alanına, alan yoksa panelin kendisine.
  useEffect(() => {
    if (showPanel) (inputRef.current ?? panelRef.current)?.focus();
  }, [showPanel]);

  // Bekleyen hedef bir kez okunur; onay gerekmiyorsa adresten hemen silinir.
  useEffect(() => {
    if (pendingTargetKurus !== null && !confirming) dropPendingTargetFromUrl();
  }, [pendingTargetKurus, confirming]);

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
      setLoginPrompt({
        title: "Ürünü kaydetmek için giriş yap",
        description: "Girişten sonra bu sayfaya dönersin; Kaydet'e yeniden basman yeterli.",
        next: returnPath,
      });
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

  function closePanel() {
    setShowPanel(false);
    setConfirming(false);
    setFieldError(null);
    dropPendingTargetFromUrl();
    modalTriggerRef.current?.focus();
  }

  async function handleAlertButtonClick(event: React.MouseEvent<HTMLButtonElement>) {
    // Form gonderiminde "Kur" dugmesi kaldirilir; odak alarm dugmesine doner.
    modalTriggerRef.current = event.currentTarget;
    if (alertState !== "idle") return;
    setNotice(null);
    if (!soldOut) {
      setShowPanel(true);
      // Panel zaten açıksa etki yeniden çalışmaz.
      inputRef.current?.focus();
      return;
    }
    await submitAlert({ productId, kind: "restock" });
  }

  // Doğrulanamayan fiyat "güncel" diye anılmaz; etiket ve hata metinleri aynı adı kullanır.
  const ofPrice = sighting ? "son görülen fiyatın" : "güncel fiyatın";

  function problemText(problem: "invalid" | "price_unknown" | "not_below_current"): string {
    if (problem === "price_unknown") return PRICE_UNKNOWN_TEXT;
    if (problem === "not_below_current" && currentPriceKurus !== null) {
      return `Hedef fiyat ${ofPrice} (${formatTRY(currentPriceKurus)}) altında olmalı.`;
    }
    return "Geçerli bir tutar yaz. Örneğin 1250 ya da 1.249,90.";
  }

  async function handlePriceFormSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const kurus = parseTargetPrice(targetText);
    const problem = targetPriceProblem(kurus, currentPriceKurus);
    if (kurus === null || problem) {
      setFieldError(problemText(problem ?? "invalid"));
      inputRef.current?.focus();
      return;
    }
    await submitAlert({ productId, kind: "price_drop", targetPrice: kurus });
  }

  async function submitAlert(input: Parameters<typeof createAlertAction>[0]) {
    setAlertState("pending");
    setFailure(null);
    setFieldError(null);
    setNotice(null);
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
      if (input.kind === "price_drop" && input.targetPrice) {
        const separator = returnPath.includes("?") ? "&" : "?";
        setLoginPrompt({
          title: "Fiyat alarmı için giriş yap",
          description: `${formatTRY(input.targetPrice)} hedefin korunacak. Girişten sonra onayınla alarmı kurarız.`,
          next: `${returnPath}${separator}alarm=${input.targetPrice}`,
        });
      } else {
        setLoginPrompt({
          title: "Stok bildirimi için giriş yap",
          description:
            "Girişten sonra bu sayfaya dönersin; bildirim düğmesine yeniden basman yeterli.",
          next: returnPath,
        });
      }
      return;
    }
    if (status === "invalid" || status === "not_below_current" || status === "price_unknown") {
      setAlertState("idle");
      if (input.kind === "price_drop") {
        setFieldError(
          status === "not_below_current"
            ? `Fiyat değişti. Hedef fiyat ${ofPrice} altında olmalı.`
            : problemText(status),
        );
        inputRef.current?.focus();
      } else {
        setNotice("Alarm kurulamadı. Biraz sonra yeniden dene.");
      }
      return;
    }
    setShowPanel(false);
    setConfirming(false);
    dropPendingTargetFromUrl();
    setAlertState("created");
    if (input.kind !== "price_drop") return;
    if (status === "already_exists") {
      // Mevcut alarmın hedefi değiştirilmedi; sunucu yanıtı onu aşağıda gösterir.
      setNotice("Bu üründe zaten bir fiyat alarmın vardı; yeni tutar uygulanmadı.");
    } else {
      setCreatedTarget(input.targetPrice ?? null);
    }
  }

  const activeTarget = createdTarget ?? initialPriceDropTargetKurus;
  const alarmsLink = (
    <a className={styles.alarmsLink} href="/alarmlar">
      Alarmlarım
    </a>
  );

  return (
    <div className={styles.actions}>
      <div className={styles.actionButtons}>
        <Button
          type="button"
          variant="secondary"
          disabled={saveState !== "idle"}
          onClick={handleSave}
          className={styles.actionButton}
          data-done={saveState === "saved" ? "true" : undefined}
        >
          {saveState === "saved" ? (
            <CheckIcon className={styles.doneIcon} size={18} />
          ) : (
            <BookmarkIcon size={18} />
          )}
          {saveState === "saved" ? "Kaydedildi" : "Kaydet"}
        </Button>
        <Button
          type="button"
          variant={soldOut ? "accent" : "secondary"}
          disabled={alertState !== "idle"}
          onClick={handleAlertButtonClick}
          className={styles.actionButton}
          data-done={alertState === "created" && !soldOut ? "true" : undefined}
        >
          {/* Stok alarminda dugme siyah/beyazdir; isaret durum satirinda durur. */}
          {alertState === "created" && !soldOut ? (
            <CheckIcon className={styles.doneIcon} size={18} />
          ) : (
            <BellIcon size={18} />
          )}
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
        {notice ? <>{notice} </> : null}
        {alertState === "created" ? (
          <>
            {soldOut ? <CheckIcon className={styles.doneIcon} size={16} /> : null}
            {soldOut
              ? "Stoğa girince haber vereceğiz."
              : activeTarget !== null
                ? `Fiyat ${formatTRY(activeTarget)} ya da altına düşünce haber vereceğiz.`
                : "Fiyat alarmın kurulu."}{" "}
            {alarmsLink}
          </>
        ) : null}
      </p>

      {failure ? <ErrorView error={failure.error} onRetry={failure.retry} /> : null}

      {showPanel ? (
        // biome-ignore lint/a11y/noStaticElementInteractions: Escape, içindeki odaklı alanlardan yükselir.
        <div
          ref={panelRef}
          tabIndex={-1}
          className={styles.alertPanel}
          onKeyDown={(event) => {
            if (event.key === "Escape") closePanel();
          }}
        >
          {currentPriceKurus === null ? (
            <>
              <p className={styles.alertEmptyTitle}>Güncel fiyat bilinmiyor</p>
              <p className={styles.statusText}>{PRICE_UNKNOWN_TEXT}</p>
              <Button type="button" variant="secondary" onClick={closePanel}>
                Kapat
              </Button>
            </>
          ) : (
            <form noValidate onSubmit={handlePriceFormSubmit} className={styles.alertForm}>
              <p className={styles.alertLead}>
                {confirming
                  ? "Giriş yapmadan önce girdiğin hedef aşağıda. Kurmak için onayla. "
                  : null}
                {sighting
                  ? variantPriced
                    ? "Son görülen en düşük fiyat (tüm seçenekler): "
                    : "Son görülen fiyat: "
                  : variantPriced
                    ? "Güncel en düşük fiyat (tüm seçenekler): "
                    : "Güncel fiyat: "}
                <strong className="tabular-nums">{formatTRY(currentPriceKurus)}</strong>
                {sighting?.observedOn
                  ? ` · ${formatHistoryDate(sighting.observedOn)} tarihinde gözlendi`
                  : null}
              </p>
              <div className={styles.alertField}>
                <Input
                  ref={inputRef}
                  label="Hedef fiyat (TL)"
                  hint={`${sighting ? "Son görülen" : "Güncel"} fiyatın altında bir tutar yaz.`}
                  error={fieldError ?? undefined}
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  value={targetText}
                  onChange={(event) => {
                    setTargetText(event.target.value);
                    setFieldError(null);
                  }}
                  className="tabular-nums"
                />
              </div>
              <Button
                type="submit"
                variant="accent"
                disabled={alertState === "pending"}
                className={styles.alertSubmit}
              >
                {alertState === "pending" ? "Kuruluyor…" : confirming ? "Alarmı kur" : "Kur"}
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={closePanel}
                className={styles.alertSubmit}
              >
                Vazgeç
              </Button>
            </form>
          )}
        </div>
      ) : null}

      <LoginGateModal
        open={loginPrompt !== null}
        onClose={() => setLoginPrompt(null)}
        returnFocusRef={modalTriggerRef}
        {...(loginPrompt ?? {})}
      />
    </div>
  );
}
