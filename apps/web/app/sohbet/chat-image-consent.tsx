"use client";

import Link from "next/link";
import {
  type MutableRefObject,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { setChatImageConsentAction } from "./actions.ts";
import styles from "./chat-image-consent.module.css";
import { CHAT_IMAGE_CONSENT_COPY as COPY } from "./chat-image-consent-copy.ts";

/**
 * Ozet metni okunabilir gruplara boler; metin DEGISMEZ (gruplar tek boslukla birlestirilince
 * `text`in kendisidir). Gruplar cumle sinirindan ayrilir: once islem ve aktarim (ilk iki cumle),
 * sonra her biri ayri paragraf (saklama, uyari). Karar 0307: yalnizca sunum.
 */
export function consentSummaryGroups(text: string): string[] {
  const sentences = text.split(/(?<=\.)\s+/).filter((sentence) => sentence.length > 0);
  if (sentences.length <= 2) return [text];
  return [sentences.slice(0, 2).join(" "), ...sentences.slice(2)];
}

/** Bekleyen fotografin kutudaki onizlemesini (balonun isaret ettigi oge) verir. */
export type ConsentAnchor = () => Element | null;

/** Balon yerlesimi: ust kenardan bosluk, kenar payi, ok ucunun yari genisligi (px). */
const BUBBLE_GAP = 14;
const VIEWPORT_MARGIN = 16;
const BUBBLE_MAX_WIDTH = 420;
/** Bu genisligin altinda (telefon) balon yerine alt panel. */
const SHEET_BELOW_WIDTH = 640;
/**
 * Gezinme metninin satir kutusu ile balon arasinda izin verilen en fazla ust uste binme (px):
 * satir kutusunun alt payi bostur, harfler ortulmez (1440 x 900'deki onayli yerlesim).
 */
const NAV_TEXT_TOLERANCE = 2;

/** Ustteki gezinme cubugunda ortulmemesi gereken bir metin alani (gorunum koordinatlari). */
export interface ConsentObstacle {
  left: number;
  right: number;
  bottom: number;
}

export type ConsentPlacement =
  | { mode: "measure" }
  | { mode: "sheet" }
  | { mode: "bubble"; top: number; left: number; width: number; arrowLeft: number };

/**
 * Saf yerlesim karari (testlenebilir): balon, isaret ettigi fotografin USTUNDE acilir ve ok ucu
 * fotografin ortasini gosterir. Balonun TAMAMI (metin ve gizlilik baglantilari, kaydirmasiz)
 * fotografin ustune ve gezinme cubugundaki metinlerin altina sigmalidir: balonla yatayda cakisan
 * gezinme metinleri (baglantilar, marka) ortulmez. Sigmiyorsa, telefon genisliginde ya da capa
 * yoksa kompakt alt panel kullanilir.
 */
export function placeConsentBubble(input: {
  anchor: { top: number; left: number; width: number; height: number } | null;
  viewport: { width: number; height: number };
  bubbleHeight: number;
  obstacles?: readonly ConsentObstacle[];
}): ConsentPlacement {
  const { anchor, viewport, bubbleHeight, obstacles = [] } = input;
  if (!anchor || anchor.width === 0 || viewport.width < SHEET_BELOW_WIDTH) return { mode: "sheet" };
  const width = Math.min(BUBBLE_MAX_WIDTH, viewport.width - 2 * VIEWPORT_MARGIN);
  const anchorCenter = anchor.left + anchor.width / 2;
  const left = Math.min(
    Math.max(anchorCenter - 40, VIEWPORT_MARGIN),
    viewport.width - width - VIEWPORT_MARGIN,
  );
  const minTop = obstacles
    .filter((item) => item.right > left && item.left < left + width)
    .reduce((limit, item) => Math.max(limit, item.bottom - NAV_TEXT_TOLERANCE), VIEWPORT_MARGIN);
  const top = anchor.top - BUBBLE_GAP - bubbleHeight;
  if (top < minTop) return { mode: "sheet" };
  const arrowLeft = Math.min(Math.max(anchorCenter - left, 24), width - 24);
  return { mode: "bubble", top, left, width, arrowLeft };
}

/** Ust gezinme cubugundaki gorunur baglanti/dugme METINLERININ alanlari (cubugun disindakiler degil). */
function headerTextObstacles(): ConsentObstacle[] {
  const header = document.querySelector("header");
  if (!header) return [];
  const bar = header.getBoundingClientRect();
  const out: ConsentObstacle[] = [];
  for (const el of header.querySelectorAll("a, button")) {
    const box = el.getBoundingClientRect();
    if (box.width === 0 || box.left < 0 || box.bottom > bar.bottom || box.bottom <= 0) continue;
    if (getComputedStyle(el).visibility === "hidden") continue;
    const range = document.createRange();
    range.selectNodeContents(el);
    const text = range.getBoundingClientRect();
    const source = text.height > 0 ? text : box;
    out.push({ left: source.left, right: source.right, bottom: source.bottom });
  }
  return out;
}

/**
 * Fotograf eklerken kisa bilgilendirme + ACIK riza (karar 0101, 0105, 0307). Secilen fotografin
 * kutudaki kucuk onizlemesine bagli bir konusma balonu: fotografin ustunde acilir, ok ucu
 * fotografi gosterir; arka plan karartilmaz, sayfa yerlesimi kaymaz (sabit konumlu, govdeye
 * tasinir). Telefonda ya da balon sigmazsa kompakt alt panel. Acilista odak basliga gider
 * (hicbir dugme onceden secili degil); kapaninca odak onceki ogeye doner. Kabul ve ret esit
 * agirlikli iki ayri dugmedir, onay kutusu yoktur. Esc ya da Vazgec KABUL SAYILMAZ (ret gibi
 * kapanir, kayit yazilmaz). Kayit yazilirken (`pending`) kapatilamaz.
 */
export function ChatImageConsentPrompt({
  open,
  previewUrl,
  pending,
  error,
  onAccept,
  onDecline,
  anchor,
  focusRef,
}: {
  open: boolean;
  previewUrl?: string | null;
  pending: boolean;
  error: boolean;
  onAccept: () => void;
  onDecline: () => void;
  /** Verilirse balon bu ogeyi (kutudaki onizleme) isaret eder; yoksa alt panel. */
  anchor?: ConsentAnchor;
  /** Cagiran tarafin balona odak tasiyabilmesi icin (orn. bekleyen fotografla Gonder'e basinca). */
  focusRef?: MutableRefObject<(() => void) | null>;
}) {
  if (!open) return null;
  return (
    <ConsentPopover
      previewUrl={previewUrl}
      pending={pending}
      error={error}
      onAccept={onAccept}
      onDecline={onDecline}
      anchor={anchor}
      focusRef={focusRef}
    />
  );
}

function ShieldIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width={18}
      height={18}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M12 3 5 6v5.5c0 4.2 2.9 7.9 7 9.5 4.1-1.6 7-5.3 7-9.5V6l-7-3Z" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  );
}

function ConsentPopover({
  previewUrl,
  pending,
  error,
  onAccept,
  onDecline,
  anchor,
  focusRef,
}: {
  previewUrl?: string | null;
  pending: boolean;
  error: boolean;
  onAccept: () => void;
  onDecline: () => void;
  anchor?: ConsentAnchor;
  focusRef?: MutableRefObject<(() => void) | null>;
}) {
  const titleId = useId();
  const bodyId = useId();
  const panelRef = useRef<HTMLElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [placement, setPlacement] = useState<ConsentPlacement>({ mode: "measure" });
  // Her olcum istegi sayaci artirir: ayni turda birden fazla istek olsa da olcum MUTLAKA yeniden kosar.
  const [measureTick, setMeasureTick] = useState(0);
  const requestMeasure = useCallback(() => {
    setPlacement({ mode: "measure" });
    setMeasureTick((tick) => tick + 1);
  }, []);
  const declineRef = useRef(onDecline);
  const pendingRef = useRef(pending);
  declineRef.current = onDecline;
  pendingRef.current = pending;

  // Olcum gecisi: balon gizli cizilir, yuksekligi olculur, sonra yerlesim secilir (boyamadan once).
  // biome-ignore lint/correctness/useExhaustiveDependencies: `measureTick` her olcum isteginde yeniden kosturur.
  useLayoutEffect(() => {
    if (placement.mode !== "measure") return;
    const panel = panelRef.current;
    if (!panel) return;
    const rect = anchor?.()?.getBoundingClientRect() ?? null;
    setPlacement(
      placeConsentBubble({
        anchor: rect
          ? { top: rect.top, left: rect.left, width: rect.width, height: rect.height }
          : null,
        viewport: { width: window.innerWidth, height: window.innerHeight },
        bubbleHeight: panel.offsetHeight,
        obstacles: headerTextObstacles(),
      }),
    );
  }, [placement.mode, measureTick, anchor]);

  // Onizleme URL'si sonradan gelir (kutudaki capa ayni turda cizilir): gelince yeniden olc.
  // biome-ignore lint/correctness/useExhaustiveDependencies: tetikleyici yalnizca onizlemenin degismesidir.
  useLayoutEffect(() => {
    requestMeasure();
  }, [previewUrl, requestMeasure]);

  // Ekran boyutu / kaydirma degisince yeniden olc (capa sayfayla birlikte hareket eder).
  useEffect(() => {
    window.addEventListener("resize", requestMeasure);
    window.addEventListener("scroll", requestMeasure, true);
    return () => {
      window.removeEventListener("resize", requestMeasure);
      window.removeEventListener("scroll", requestMeasure, true);
    };
  }, [requestMeasure]);

  // Odak: acilista basliga; kapaninca onceki ogeye. Esc = ret (kayit yazilirken degil).
  useLayoutEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    titleRef.current?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || pendingRef.current) return;
      event.preventDefault();
      declineRef.current();
    };
    document.addEventListener("keydown", onKeyDown);
    if (focusRef) focusRef.current = () => titleRef.current?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      if (focusRef) focusRef.current = null;
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, [focusRef]);

  const sheet = placement.mode === "sheet";
  const style =
    placement.mode === "bubble"
      ? {
          top: `${placement.top}px`,
          left: `${placement.left}px`,
          width: `${placement.width}px`,
          ["--consent-arrow-left" as string]: `${placement.arrowLeft}px`,
        }
      : undefined;

  const panel = (
    <section
      ref={panelRef}
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
      aria-describedby={bodyId}
      className={styles.popover}
      data-placement={placement.mode}
      style={style}
    >
      <div className={styles.header}>
        <span className={styles.badge} aria-hidden="true">
          <ShieldIcon />
        </span>
        <h2 id={titleId} ref={titleRef} tabIndex={-1} className={styles.title}>
          {COPY.title}
        </h2>
        {sheet && previewUrl ? (
          // biome-ignore lint/performance/noImgElement: yerel blob onizlemesi, optimize edilecek bir kaynak degil.
          <img className={styles.sheetThumb} src={previewUrl} alt={COPY.previewAlt} />
        ) : null}
      </div>
      <div className={styles.divider} aria-hidden="true" />
      <div id={bodyId} className={styles.body}>
        {consentSummaryGroups(COPY.summary).map((group) => (
          <p key={group} className={styles.text}>
            {group}
          </p>
        ))}
        <p className={`${styles.text} ${styles.rights}`}>
          {COPY.withdraw}{" "}
          <Link className={styles.link} href={COPY.privacyHref} target="_blank">
            {COPY.privacyLabel}
          </Link>
          {" · "}
          <Link className={styles.link} href={COPY.detailsHref} target="_blank">
            {COPY.detailsLabel}
          </Link>
        </p>
      </div>
      {error ? (
        <p role="alert" className={styles.error}>
          {COPY.saveError}
        </p>
      ) : null}
      <div className={styles.actions}>
        <button type="button" className={styles.choice} disabled={pending} onClick={onDecline}>
          {COPY.decline}
        </button>
        <button type="button" className={styles.choice} disabled={pending} onClick={onAccept}>
          {COPY.accept}
        </button>
      </div>
    </section>
  );

  return typeof document === "undefined" ? panel : createPortal(panel, document.body);
}

/**
 * Secilen dosyayi rizaya kadar BEKLETIR (yalniz bellekte; sunucuya hicbir sey gitmez).
 * Riza varsa dosya dogrudan gecer (onizleme / gonder). Kabul -> kayit -> dosya gecer;
 * ret/Esc/kaldir -> dosya atilir. Sunucu eylemleri rizayi ayrica denetler; burasi yalnizca
 * bilgilendirme ve karar anidir. Bekleyen fotografin yerel onizlemesi (`waitingPreviewUrl`)
 * kutuda gosterilebilir; o sirada gonderim cagiran tarafta engellenir (karar 0307).
 */
export function useChatImageConsentGate(
  initiallyGranted: boolean,
  options: { anchor?: ConsentAnchor } = {},
) {
  const [granted, setGranted] = useState(initiallyGranted);
  const [waiting, setWaiting] = useState<{ file: File; proceed: (file: File) => void } | null>(
    null,
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  const [declined, setDeclined] = useState(false);
  // Onizleme yalniz bellekteki dosyadan uretilir (sunucuya/depoya yazilmaz); kapaninca serbest birakilir.
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const focusRef = useRef<(() => void) | null>(null);
  const waitingFile = waiting?.file ?? null;

  useEffect(() => {
    if (!waitingFile) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(waitingFile);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [waitingFile]);

  function gate(file: File, proceed: (file: File) => void): void {
    setDeclined(false);
    if (granted) {
      proceed(file);
      return;
    }
    setError(false);
    setWaiting({ file, proceed });
  }

  async function accept(): Promise<void> {
    if (!waiting || pending) return;
    setPending(true);
    setError(false);
    try {
      const { status } = await setChatImageConsentAction(true);
      if (status !== "saved") {
        setError(true);
        return;
      }
      setGranted(true);
      const { file, proceed } = waiting;
      setWaiting(null);
      proceed(file);
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }

  function decline(): void {
    if (pending) return;
    setWaiting(null);
    setDeclined(true);
  }

  const focusPrompt = useCallback(() => focusRef.current?.(), []);

  return {
    gate,
    /** Ret sonrasi kullaniciya gosterilecek kisa bilgi; yeni secimde silinir. */
    declinedNotice: declined ? COPY.declined : null,
    /** Riza bekleyen fotografin yerel onizlemesi (yalniz bellekte); yoksa null. */
    waitingPreviewUrl: waiting ? previewUrl : null,
    /** Bekleyen fotografi ve izin balonunu kaldirir (Vazgec ile ayni: kayit yazilmaz). */
    cancel: decline,
    /** Izin balonuna odak tasir (bekleyen fotografla gonderilmeye calisilirsa). */
    focusPrompt,
    prompt: (
      <ChatImageConsentPrompt
        open={waiting !== null}
        previewUrl={previewUrl}
        pending={pending}
        error={error}
        onAccept={() => void accept()}
        onDecline={decline}
        anchor={options.anchor}
        focusRef={focusRef}
      />
    ),
  };
}
