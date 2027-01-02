"use client";

import { Button, ProductImage } from "@arilla/ui";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import {
  clampIndex,
  indexFromScroll,
  mainImageAlt,
  nextIndex,
  thumbLabel,
} from "./product-gallery-state.ts";
import styles from "./product-page.module.css";

/**
 * Ana görselin ve küçük resmin ekrandaki genişliği (`sizes`, karar 0167). Değerler
 * `product-page.module.css` düzeninin (`.hero`, `.mediaFrame` iç boşluğu, küçük resim 4,5rem)
 * yaklaşık genişlikleridir: 390→340, 768→326, 1024→364, ≥1344→680 px; küçük resim 62 px (768 px
 * altında şerit yoktur). Düzen değişirse güncellenir.
 */
const GALLERY_MAIN_SIZES =
  "(min-width: 1344px) 680px, (min-width: 1024px) calc(100vw - 660px), (min-width: 768px) calc(50vw - 58px), calc(100vw - 50px)";
const GALLERY_THUMB_SIZES = "62px";
/** Tam ekranda görsel ekranı kaplar; yakınlaştırılınca daha büyük türev istenir. */
const VIEWER_SIZES = "100vw";
const VIEWER_ZOOM_SIZES = "250vw";

export interface GalleryImageView {
  url: string;
  width: number | null;
  height: number | null;
}

export interface ProductGalleryClientProps {
  title: string;
  /** En fazla MAX_DISPLAY_IMAGES; sunucu `r2 ?? source ?? legacy` zaten secti. */
  images: readonly GalleryImageView[];
  /**
   * AliExpress CDN varyantları (karar 0167). Bayrak sunucuda okunur ve prop olarak gelir:
   * istemci bileşeninde ortam değişkeni okunamaz, SSR ile hidrasyon aynı değeri görmeli.
   */
  aliexpressVariants?: boolean;
}

/** Yatay `scroll-snap` seridinde secili kareye gider; kaydirma secimi kendisi bildirir. */
function scrollToSlide(track: HTMLElement | null, index: number): void {
  track?.scrollTo?.({ left: index * track.clientWidth, behavior: "auto" });
}

/**
 * Urun detay galerisi (karar 0073, 0372): parmakla kaydirilan ana gorsel, kucuk resimler ve
 * dokununca acilan tam ekran gorunum.
 * - 0 gorsel: yer tutucu. 1 gorsel: kucuk resim YOK, tam ekran yine acilir.
 * - Cercevenin yuksekligi sabit: gorsel degisince yerlesim kaymaz.
 * - Klavye: kucuk resimler Tab ile girilen tek duraktir (roving tabindex); tam ekranda ok
 *   tuslari gorsel degistirir, Esc kapatir (yerel <dialog>).
 */
export function ProductGalleryClient({
  title,
  images,
  aliexpressVariants = false,
}: ProductGalleryClientProps) {
  const [selected, setSelected] = useState(0);
  const [viewing, setViewing] = useState(false);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const thumbRefs = useRef<(HTMLButtonElement | null)[]>([]);

  if (images.length === 0) {
    return (
      <div className={styles.media}>
        <div className={styles.mediaFrame}>
          <div className={styles.mediaPlaceholder} aria-hidden="true" />
        </div>
      </div>
    );
  }

  const count = images.length;
  const index = clampIndex(selected, count);

  function select(target: number) {
    setSelected(target);
    scrollToSlide(trackRef.current, target);
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, from: number) {
    const target = nextIndex(from, event.key, count);
    if (target === null) return;
    event.preventDefault();
    select(target);
    thumbRefs.current[target]?.focus();
  }

  return (
    <div className={styles.media}>
      <div className={styles.mediaFrame}>
        <div
          ref={trackRef}
          className={styles.track}
          onScroll={(event) => {
            const { scrollLeft, clientWidth } = event.currentTarget;
            setSelected(indexFromScroll(scrollLeft, clientWidth, count));
          }}
        >
          {images.map((image, i) => (
            <button
              key={image.url}
              type="button"
              className={styles.slide}
              aria-label={`Tam ekranda aç: ${mainImageAlt(title, i, count)}`}
              tabIndex={i === index ? 0 : -1}
              onClick={() => setViewing(true)}
            >
              <ProductImage
                src={image.url}
                alt={mainImageAlt(title, i, count)}
                // LCP: ilk gorsel eager + yuksek oncelik; digerleri gorunene kadar beklenir.
                loading={i === 0 ? "eager" : "lazy"}
                fetchPriority={i === 0 ? "high" : "auto"}
                fit="contain"
                sizes={GALLERY_MAIN_SIZES}
                aliexpress={aliexpressVariants}
                className={styles.image}
                {...(image.width && image.height
                  ? { width: image.width, height: image.height }
                  : {})}
              />
            </button>
          ))}
        </div>
        {count > 1 ? (
          <span className={styles.counter} aria-hidden="true">
            {`${index + 1} / ${count}`}
          </span>
        ) : null}
        {count > 1 ? (
          <span className={styles.dots} aria-hidden="true">
            {images.map((image, i) => (
              <span key={image.url} className={i === index ? styles.dotActive : styles.dot} />
            ))}
          </span>
        ) : null}
      </div>
      {count > 1 ? (
        <ul className={styles.thumbs} aria-label="Ürün görselleri">
          {images.map((image, i) => (
            <li key={image.url} className={styles.thumbItem}>
              <button
                type="button"
                ref={(node) => {
                  thumbRefs.current[i] = node;
                }}
                className={i === index ? `${styles.thumb} ${styles.thumbActive}` : styles.thumb}
                aria-label={thumbLabel(title, i, count)}
                aria-pressed={i === index}
                tabIndex={i === index ? 0 : -1}
                onClick={() => select(i)}
                onKeyDown={(event) => onKeyDown(event, i)}
              >
                <ProductImage
                  src={image.url}
                  alt=""
                  loading={i === 0 ? "eager" : "lazy"}
                  fit="contain"
                  sizes={GALLERY_THUMB_SIZES}
                  aliexpress={aliexpressVariants}
                  className={styles.thumbImage}
                />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {viewing ? (
        <ImageViewer
          title={title}
          images={images}
          index={index}
          aliexpressVariants={aliexpressVariants}
          onSelect={select}
          onClose={() => setViewing(false)}
        />
      ) : null}
    </div>
  );
}

interface ImageViewerProps {
  title: string;
  images: readonly GalleryImageView[];
  index: number;
  aliexpressVariants: boolean;
  onSelect: (index: number) => void;
  onClose: () => void;
}

/**
 * Tam ekran gorunum: dokun/tikla ile yakinlastir, yakinken parmakla gez; iki parmakla
 * yakinlastirma tarayicinindir (viewport kisitlanmaz). Odak ve Esc yerel <dialog>'dadir.
 */
function ImageViewer({
  title,
  images,
  index,
  aliexpressVariants,
  onSelect,
  onClose,
}: ImageViewerProps) {
  const [zoomed, setZoomed] = useState(false);
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const count = images.length;
  const current = images[index] as GalleryImageView;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal?.();
    // Arkadaki sayfa kaymasin.
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      // Kapatma burada cagrilmaz: gelistirme modunun cift etkisi goruntuleyiciyi aninda kapatirdi.
      document.body.style.overflow = previous;
    };
  }, []);

  // Yakinlastirinca ortadan basla.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || !zoomed) return;
    stage.scrollLeft = (stage.scrollWidth - stage.clientWidth) / 2;
    stage.scrollTop = (stage.scrollHeight - stage.clientHeight) / 2;
  }, [zoomed]);

  // Yerel `close()` odagi acan ogeye geri verir; `onClose` olayi durumu temizler.
  function close() {
    const dialog = dialogRef.current;
    if (dialog?.close) dialog.close();
    else onClose();
  }

  function go(target: number) {
    setZoomed(false);
    onSelect((target + count) % count);
  }

  // Parmakla yatay kaydirma (yalniz uzakken; yakinken ayni hareket gorseli gezdirir).
  const touchStart = useRef<{ x: number; y: number } | null>(null);

  return (
    <dialog
      ref={dialogRef}
      className={styles.viewer}
      aria-label={`${title}: tam ekran görsel`}
      onClose={onClose}
      onKeyDown={(event) => {
        if (count > 1 && event.key === "ArrowRight") go(index + 1);
        if (count > 1 && event.key === "ArrowLeft") go(index - 1);
      }}
    >
      <div className={styles.viewerBar}>
        <span className="tabular-nums">{count > 1 ? `${index + 1} / ${count}` : null}</span>
        <Button type="button" variant="secondary" onClick={close}>
          Kapat
        </Button>
      </div>
      <div
        ref={stageRef}
        className={zoomed ? `${styles.stage} ${styles.stageZoomed}` : styles.stage}
        onTouchStart={(event) => {
          const touch = event.touches.length === 1 ? event.touches[0] : undefined;
          touchStart.current = touch ? { x: touch.clientX, y: touch.clientY } : null;
        }}
        onTouchEnd={(event) => {
          const start = touchStart.current;
          const end = event.changedTouches[0];
          touchStart.current = null;
          if (zoomed || count < 2 || !start || !end) return;
          const dx = end.clientX - start.x;
          if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(end.clientY - start.y) * 1.5) {
            go(dx < 0 ? index + 1 : index - 1);
          }
        }}
      >
        <button
          type="button"
          className={styles.zoomTarget}
          aria-label={zoomed ? "Uzaklaştır" : "Yakınlaştır"}
          aria-pressed={zoomed}
          onClick={() => setZoomed((value) => !value)}
        >
          <ProductImage
            key={current.url}
            src={current.url}
            alt={mainImageAlt(title, index, count)}
            loading="eager"
            fit="contain"
            sizes={zoomed ? VIEWER_ZOOM_SIZES : VIEWER_SIZES}
            aliexpress={aliexpressVariants}
            className={styles.viewerImage}
          />
        </button>
      </div>
      {count > 1 ? (
        <div className={styles.viewerBar}>
          <Button type="button" variant="secondary" onClick={() => go(index - 1)}>
            Önceki
          </Button>
          <Button type="button" variant="secondary" onClick={() => go(index + 1)}>
            Sonraki
          </Button>
        </div>
      ) : null}
    </dialog>
  );
}
