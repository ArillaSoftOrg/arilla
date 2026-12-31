"use client";

import { useEffect, useRef, useState } from "react";
import { ProductImage } from "./ProductImage.tsx";
import styles from "./TrendCollectionCard.module.css";
import { VisuallyHidden } from "./VisuallyHidden.tsx";

export interface TrendThumbnailProduct {
  id: string;
  title: string;
  brand?: string;
  imageUrl: string;
}

function Thumb({
  product,
  sizes,
  onBroken,
}: {
  product: TrendThumbnailProduct;
  sizes: string;
  onBroken: () => void;
}) {
  const wrapper = useRef<HTMLLIElement>(null);

  // Hidrasyondan ONCE hata veren gorselde `onError` kacar: baglanti sonrasi denetlenir.
  useEffect(() => {
    const img = wrapper.current?.querySelector("img");
    if (img?.complete && img.naturalWidth === 0 && img.getAttribute("src") === product.imageUrl) {
      onBroken();
    }
  }, [onBroken, product.imageUrl]);

  return (
    <li
      ref={wrapper}
      className={styles.productItem}
      // Kucuk varyant yuklenemezse `VariantImage` once orijinali dener; yalniz o da kirilirsa cikar.
      onErrorCapture={(event) => {
        if ((event.target as Element).getAttribute("src") === product.imageUrl) onBroken();
      }}
    >
      {/* Ad hemen yaninda (gizli metin) - gorsel dekoratif, alt="". */}
      <ProductImage
        src={product.imageUrl}
        alt=""
        className={styles.productImage}
        fit="contain"
        thumbnail
        sizes={sizes}
      />
      <VisuallyHidden>
        {product.brand ? `${product.brand} ${product.title}` : product.title}
      </VisuallyHidden>
    </li>
  );
}

/**
 * Trend kartinin kucuk urun onizlemeleri (karar 0077). `products` bir HAVUZDUR
 * (gorunenden fazla olabilir): gorseli kirik olan cikarilir, yerine havuzdaki
 * sonraki urun gelir; havuz tukenirse bos gri kutu birakilmaz, daha az onizleme
 * gosterilir. Kontrol tarayicidadir (`onError`), sunucuda HEAD istegi yoktur.
 * Yalnizca trend karti kullanir; `ProductCard` degismedi.
 */
export function TrendThumbnails({
  products,
  visibleCount,
  moreText,
  stacked = false,
}: {
  products: readonly TrendThumbnailProduct[];
  visibleCount: number;
  moreText?: string;
  /** Dairesel, hafif örtüşen önizlemeler (editoryal kart, karar 0263). */
  stacked?: boolean;
}) {
  const [broken, setBroken] = useState<ReadonlySet<string>>(() => new Set());
  const shown = products.filter((product) => !broken.has(product.id)).slice(0, visibleCount);
  if (shown.length === 0 && !moreText) return null;

  return (
    // biome-ignore lint/a11y/noRedundantRoles: list-style:none WebKit'te liste rolunu dusurur.
    <ul role="list" className={`${styles.productList} ${stacked ? styles.stacked : ""}`}>
      {shown.map((product) => (
        <Thumb
          key={product.id}
          product={product}
          // `TrendCollectionCard.module.css`: `.productImage` 44 px, `.stacked` 36 px.
          sizes={stacked ? "36px" : "44px"}
          onBroken={() => setBroken((current) => new Set(current).add(product.id))}
        />
      ))}
      {moreText ? (
        <li className={styles.more} aria-hidden="true">
          {moreText}
        </li>
      ) : null}
    </ul>
  );
}
