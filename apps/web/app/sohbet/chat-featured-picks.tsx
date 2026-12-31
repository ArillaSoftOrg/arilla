"use client";

import type { AdvisorView } from "@arilla/core";
import { formatTRY, ProductCard } from "@arilla/ui";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { CHAT_COPY } from "./chat-copy.ts";
import { ChatCardMenu, ChatCardSave } from "./chat-product-cards.tsx";
import type { ChatToolProduct } from "./chat-product-model.ts";
import styles from "./sohbet.module.css";

/** Sunucuda, sonuç ızgarasıyla AYNI kayıttan üretilen seri kart verisi. */
export interface FeaturedProduct {
  productId: number;
  slug: string;
  title: string;
  displayTitle: string | null;
  brand: string | null;
  imageUrl: string | null;
  /** Kuruş. */
  minPrice: number | null;
  priceFrom: boolean;
  priceLabel: string | null;
  seller: string | null;
  aliexpressVariants: boolean;
  tool: ChatToolProduct;
}

type AdvisorPick = AdvisorView["picks"][number];

const IMAGE_SIZES = "(min-width: 640px) 224px, calc(50vw - 30px)";

const priceText = (value: number, approx: boolean) =>
  `${approx ? "≈ " : ""}${value.toLocaleString("tr-TR")} TL`;

/**
 * Kart fiyatı, gerekçenin yazıldığı fiyattan farklıysa o fiyat ayrıca söylenir: model metni
 * değiştirilmez, iki değer de gerçek veridir.
 */
export function analyzedPriceNote(
  pick: Pick<AdvisorPick, "priceTry" | "priceApprox">,
  minPrice: number | null,
): string | null {
  if (pick.priceTry === null || minPrice === null) return null;
  return Math.round(minPrice / 100) === pick.priceTry
    ? null
    : CHAT_COPY.priceAtAnalysis(priceText(pick.priceTry, pick.priceApprox));
}

function Reason({ text }: { text: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [clipped, setClipped] = useState(false);
  const [open, setOpen] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: metin değişince yeniden ölçülür.
  useEffect(() => {
    const element = ref.current;
    if (!element || open) return;
    const measure = () => setClipped(element.scrollHeight > element.clientHeight + 1);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [text, open]);
  return (
    <>
      <p ref={ref} className={open ? styles.featuredReason : styles.featuredReasonClamped}>
        {text}
      </p>
      {clipped || open ? (
        <button
          type="button"
          className={styles.featuredMore}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? CHAT_COPY.reasonLess : CHAT_COPY.reasonMore}
        </button>
      ) : null}
    </>
  );
}

/**
 * Danışmanın seçtiği ürünler, görselli kartlar (karar 0306). Eşleştirme yalnız `productId` iledir;
 * rozet metni `pick.label`, gerekçe ve uyarı modelin doğrulanmış metnidir. Karşılığı olmayan seçim
 * görselsiz, metin olarak gösterilir.
 */
export function FeaturedPicks({
  picks,
  products,
}: {
  picks: readonly AdvisorPick[];
  products: ReadonlyMap<number, FeaturedProduct>;
}) {
  return (
    <ul
      className={styles.featuredList}
      aria-label={CHAT_COPY.advisorPicksLabel}
      data-copy-source=""
    >
      {picks.map((pick) => {
        const product = pick.productId === null ? undefined : products.get(pick.productId);
        const note = product ? analyzedPriceNote(pick, product.minPrice) : null;
        return (
          <li
            key={pick.item}
            className={styles.featuredItem}
            data-featured-card={pick.productId ?? undefined}
          >
            {product ? (
              <ProductCard
                href={`/urun/${product.slug}`}
                title={product.title}
                {...(product.displayTitle ? { displayTitle: product.displayTitle } : {})}
                brand={product.brand}
                imageUrl={product.imageUrl}
                imageSizes={IMAGE_SIZES}
                aliexpressVariants={product.aliexpressVariants}
                quiet
                badge={pick.label}
                minPrice={product.minPrice}
                priceFrom={product.priceFrom}
                {...(product.priceLabel ? { priceLabel: product.priceLabel } : {})}
                {...(product.seller ? { sourceLabel: product.seller } : {})}
                action={<ChatCardSave product={product.tool} />}
                menu={<ChatCardMenu product={product.tool} />}
              />
            ) : (
              <div className={styles.featuredFallback}>
                <span className={styles.featuredLabel}>{pick.label}</span>
                <Link href={`/urun/${pick.slug}`}>{pick.title}</Link>
                <span>
                  {[
                    pick.priceTry === null
                      ? null
                      : pick.priceApprox
                        ? priceText(pick.priceTry, true)
                        : formatTRY(pick.priceTry * 100),
                    pick.store,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </div>
            )}
            {note ? <p className={styles.featuredNote}>{note}</p> : null}
            <Reason text={pick.reason} />
            {pick.caveat ? <p className={styles.featuredCaveat}>{pick.caveat}</p> : null}
          </li>
        );
      })}
    </ul>
  );
}
