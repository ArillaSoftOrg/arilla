"use client";

import { useEffect, useRef, useState } from "react";
import { joinClassNames } from "./layout.ts";
import styles from "./ProductImage.module.css";

export interface FallbackImageProps {
  /** Denenecek adaylar, oncelik sirasinda. Ilk yuklenen gosterilir; hepsi kirik olursa yer tutucu. */
  srcs: readonly string[];
  alt: string;
  className?: string;
  /** Hicbir aday yuklenmediginde cizilen notr kutunun sinifi (oran/boyut cagirandan gelir). */
  placeholderClassName?: string;
  loading?: "lazy" | "eager";
  fit?: "cover" | "contain";
  fetchPriority?: "high" | "low" | "auto";
  /**
   * Yalniz ILK aday icin (ozel kapak): duyarli turevler. Ilk aday (ya da turevi) yuklenmezse
   * sonraki adaylar duz `src` ile denenir; kirik turev kapagi dusurmez.
   */
  srcSet?: string | undefined;
  sizes?: string | undefined;
}

/**
 * Kirik gorsel yedegi (karar 0077): adaylari TARAYICIDA sirayla dener. Sunucuda
 * HEAD istegi YOK; katalogda gorsel canlilik sinyali (`offer_image.status`
 * 'broken') henuz dolmuyor, bu yuzden en ucuz genel cozum `onError` zinciri.
 *
 * Gorsel hidrasyondan ONCE hata verdiyse `onError` kacar; bu yuzden baglanti
 * sonrasi `complete && naturalWidth === 0` ayrica denetlenir. JS yoksa ilk aday
 * gosterilir, kirikse `ProductImage`daki gibi notr `--surface` kutusu kalir.
 * Yalnizca trend kapagi kullanir; `ProductImage` ve urun sayfalari degismedi.
 */
export function FallbackImage({
  srcs,
  alt,
  className,
  placeholderClassName,
  loading = "lazy",
  fit = "cover",
  fetchPriority,
  srcSet,
  sizes,
}: FallbackImageProps) {
  const [index, setIndex] = useState(0);
  // Turev (srcset) yuklenmezse once ayni kapagin master `src`i denenir; sonra siradaki aday.
  const [responsive, setResponsive] = useState(true);
  const ref = useRef<HTMLImageElement>(null);
  // `srcset` kalkinca ayni eleman yeniden yuklenir; o anki (onceki turevin) kirik durumu yeni hata sayilmaz.
  const reloading = useRef(false);
  const src = srcs[index];

  // biome-ignore lint/correctness/useExhaustiveDependencies: `index` degisince yeni gorsel denetlenir.
  useEffect(() => {
    const img = ref.current;
    if (reloading.current) {
      reloading.current = false;
      return;
    }
    if (img?.complete && img.naturalWidth === 0) fail();
  }, [index, responsive]);

  function fail() {
    if (index === 0 && srcSet && responsive) {
      reloading.current = true;
      setResponsive(false);
    } else setIndex((i) => i + 1);
  }

  if (src === undefined) {
    return <div className={placeholderClassName} aria-hidden="true" />;
  }
  return (
    <img
      key={src}
      ref={ref}
      src={src}
      srcSet={index === 0 && srcSet && responsive ? srcSet : undefined}
      sizes={index === 0 && srcSet && responsive ? sizes : undefined}
      alt={alt}
      loading={loading}
      decoding="async"
      fetchPriority={fetchPriority}
      className={joinClassNames(styles.image, fit === "contain" && styles.contain, className)}
      onError={fail}
    />
  );
}
