"use client";

import { type MouseEventHandler, type ReactNode, useCallback, useEffect, useRef } from "react";
import styles from "./masonry-grid.module.css";
import { type Frame, fallbackFrame, frameImageStyle, planFrame } from "./smart-image-frame.ts";
import { analyzeImage, getCachedEntry } from "./smart-image-probe.ts";

/** `grid-auto-rows` ile aynı olmalı (masonry-grid.module.css). */
const ROW_UNIT = 2;
const MEDIA_SELECTOR = "[data-smart-media]";
const IMG_PROPS = ["position", "width", "height", "left", "top", "maxWidth", "objectFit"] as const;

function applyFrame(media: HTMLElement, img: HTMLImageElement, frame: Frame) {
  media.style.aspectRatio = String(frame.ratio);
  media.dataset.fit = frame.fit;
  if (frame.box) {
    const s = frameImageStyle(frame.box);
    img.style.position = "absolute";
    img.style.maxWidth = "none";
    img.style.objectFit = "fill"; // kutu oranı = çerçeve oranı: esneme yok
    img.style.width = s.width;
    img.style.height = s.height;
    img.style.left = s.left;
    img.style.top = s.top;
    media.dataset.smart = "crop";
  } else {
    for (const prop of IMG_PROPS) img.style[prop] = "";
    media.dataset.smart = "natural";
  }
}

function cacheKeyOf(img: HTMLImageElement): string {
  return img.getAttribute("src") ?? img.currentSrc;
}

/**
 * Ortak masonry (Keşfet + sohbet): `<li>` çocukları CSS grid'de soldan sağa akar,
 * ölçülen kart yüksekliğine göre `grid-row-end: span N` alır; DOM sırası mantıksal
 * sıradır (Tab/ekran okuyucu = okuma sırası). Kartlar sunucu bileşeni kalabilir.
 *
 * Akıllı ürün görseli: `data-smart-media` işaretli kutudaki `<img>` yüklenince doğal
 * oranı uygulanır; ardından (yalnız CORS izin verirse) ürün sınırı analiz edilip
 * ürünü kesmeden kontrollü kırpma uygulanır. Analiz olmazsa orijinal görsel kalır.
 * Önbellekli görseller ilk boyamadan önce çerçevelenir (CLS yok).
 */
export function MasonryGrid({
  children,
  labelledBy,
  id,
  variant = "page",
  reserveBottom = 0,
  onClick,
}: {
  children: ReactNode;
  labelledBy: string;
  /** Düğmelerin `aria-controls` hedefi için. */
  id?: string;
  /** `page`: sayfa genişliğine göre 2/3/4/5 sütun; `fluid`: kapsayıcı genişliğine göre. */
  variant?: "page" | "fluid";
  /** Görsel üstü bilgi paneli için alt pay (ürün yüksekliğinin oranı). */
  reserveBottom?: number;
  onClick?: MouseEventHandler<HTMLUListElement>;
}) {
  const listRef = useRef<HTMLUListElement>(null);

  const layout = useCallback(() => {
    const list = listRef.current;
    if (!list) return;
    for (const item of list.children) {
      const li = item as HTMLElement;
      const card = li.firstElementChild as HTMLElement | null;
      if (!card) continue;
      const gap = Number.parseFloat(getComputedStyle(li).paddingBlockEnd) || 0;
      li.style.gridRowEnd = `span ${Math.ceil((card.getBoundingClientRect().height + gap) / ROW_UNIT)}`;
    }
    list.dataset.masonry = "ready";
  }, []);

  const process = useCallback(
    (img: HTMLImageElement) => {
      const media = img.closest<HTMLElement>(MEDIA_SELECTOR);
      if (!media) return;
      const opts = { reserveBottom };
      const key = cacheKeyOf(img);
      const cached = key ? getCachedEntry(key) : undefined;
      const naturalRatio =
        img.naturalWidth > 0 && img.naturalHeight > 0
          ? img.naturalWidth / img.naturalHeight
          : cached?.ratio;
      if (!naturalRatio) return;
      const planFor = (entry: NonNullable<typeof cached>) =>
        planFrame(
          entry.box
            ? {
                kind: "crop",
                box: { x: entry.box[0], y: entry.box[1], w: entry.box[2], h: entry.box[3] },
                foregroundShare: 1,
              }
            : null,
          naturalRatio,
          opts,
        );
      applyFrame(media, img, cached ? planFor(cached) : fallbackFrame(naturalRatio, opts));
      layout();
      if (cached || !img.complete || img.naturalWidth === 0) return;
      void analyzeImage(key, img.currentSrc || img.src).then((entry) => {
        if (!entry || !img.isConnected) return;
        applyFrame(media, img, planFor(entry));
        layout();
      });
    },
    [layout, reserveBottom],
  );

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const observed = new WeakSet<Element>();
    const resizeObserver =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(layout);

    const scan = () => {
      for (const li of list.children) {
        const card = li.firstElementChild;
        if (card && !observed.has(card)) {
          observed.add(card);
          resizeObserver?.observe(card);
        }
      }
      // Hidrasyondan önce yüklenmiş görseller `load` olayını kaçırmış olabilir; önbellekli olanlar hemen çerçevelenir.
      for (const img of list.querySelectorAll<HTMLImageElement>(`${MEDIA_SELECTOR} img`)) {
        if (img.dataset.smartSeen === "1") continue;
        if (img.complete && img.naturalWidth > 0) {
          img.dataset.smartSeen = "1";
          process(img);
        } else if (getCachedEntry(cacheKeyOf(img))) {
          process(img);
        }
      }
      layout();
    };

    scan();
    // "Tümünü gör" gibi sonradan eklenen kartlar.
    const mutations = typeof MutationObserver === "undefined" ? null : new MutationObserver(scan);
    mutations?.observe(list, { childList: true });
    return () => {
      resizeObserver?.disconnect();
      mutations?.disconnect();
    };
  }, [layout, process]);

  return (
    <div className={variant === "fluid" ? styles.wrap : undefined}>
      <ul
        ref={listRef}
        {...(id ? { id } : {})}
        // biome-ignore lint/a11y/noRedundantRoles: list-style: none WebKit/VoiceOver'da liste rolünü düşürür.
        role="list"
        className={`${styles.grid} ${variant === "fluid" ? styles.fluid : styles.page}`}
        aria-labelledby={labelledBy}
        {...(onClick ? { onClick } : {})}
        onLoadCapture={(event) => {
          const img = event.target;
          if (img instanceof HTMLImageElement && img.closest(MEDIA_SELECTOR)) {
            img.dataset.smartSeen = "1";
            process(img);
          }
        }}
      >
        {children}
      </ul>
    </div>
  );
}
