"use client";

import { type MouseEventHandler, type ReactNode, useCallback, useEffect, useRef } from "react";
import { runFill } from "./masonry-fill.ts";
import styles from "./masonry-grid.module.css";
import { placeShortestFirst } from "./masonry-placement.ts";
import type { FrameOptions } from "./smart-image-frame.ts";
import { evaluateInfo, isMediaSettled, MEDIA_SELECTOR, useSmartMedia } from "./use-smart-media.ts";

/** `grid-auto-rows` ile aynı olmalı (masonry-grid.module.css). */
const ROW_UNIT = 2;
const FRAME_OPTIONS: FrameOptions = {};

function columnCountOf(list: HTMLElement): number {
  const tracks = getComputedStyle(list).gridTemplateColumns;
  const count = tracks && tracks !== "none" ? tracks.trim().split(/\s+/).length : 1;
  return Math.max(1, count);
}

/**
 * Ortak masonry (Keşfet + sohbet): "en kısa sütun önce" yerleşimi (karar 0262). `<li>`
 * çocukları DOM sırasıyla işlenir (öneri sırası korunur; Tab/ekran okuyucu = okuma
 * sırası), her biri o anki en kısa sütuna `grid-column` + `grid-row` ile konur.
 * Kararlılık: görseli yüklenip çerçevelenmiş kartlar (baştan itibaren kesintisiz önek)
 * sütununa kilitlenir; sonradan eklenen kartlar mevcut kartları kaydırmaz. Sütun sayısı
 * değişirse kilitler açılır. JS yokken CSS grid kartları doğal yükseklikte akıtır.
 *
 * Akıllı ürün görseli ve bilgi katmanı kipi: `use-smart-media.ts`.
 */
export function MasonryGrid({
  children,
  labelledBy,
  id,
  variant = "page",
  fill = false,
  onClick,
}: {
  children: ReactNode;
  labelledBy: string;
  /** Düğmelerin `aria-controls` hedefi için. */
  id?: string;
  /**
   * `page`: sayfa genişliğine göre 2/3/4/5 sütun; `fluid`: kapsayıcı genişliğine göre;
   * `chat`: sohbet sütunu (karar 0280): 2 sütun, 53rem ve üstünde 3.
   */
  variant?: "page" | "fluid" | "chat";
  /**
   * Karar 0264: `data-pool` işaretli gizli kartlar havuzdur; sütunlar `target` yüksekliğe
   * ulaşana ve uçları dengelenene kadar sırayla açılır (`masonry-fill.ts`).
   */
  fill?: boolean;
  onClick?: MouseEventHandler<HTMLUListElement>;
}) {
  const listRef = useRef<HTMLUListElement>(null);

  const place = useCallback((): { heights: number[]; columns: number } | null => {
    const list = listRef.current;
    if (!list) return null;
    const columns = columnCountOf(list);
    if (list.dataset.cols !== String(columns)) {
      for (const li of list.children) {
        delete (li as HTMLElement).dataset.col;
        // Sütun sayısı değişince reddedilen havuz kartları yeniden değerlendirilir.
        if ((li as HTMLElement).dataset.pool === "rejected") (li as HTMLElement).dataset.pool = "";
      }
      list.dataset.cols = String(columns);
    }
    const items = ([...list.children] as HTMLElement[]).filter((li) => !li.hidden);
    const cards = items.map((li) => li.firstElementChild as HTMLElement | null);
    for (const card of cards) {
      const media = card?.querySelector<HTMLElement>(MEDIA_SELECTOR);
      if (media) evaluateInfo(media);
    }
    const sized = items.map((li, i) => {
      const gap = Number.parseFloat(getComputedStyle(li).paddingBlockEnd) || 0;
      const height = (cards[i]?.getBoundingClientRect().height ?? 0) + gap;
      return {
        li,
        height,
        locked: li.dataset.col === undefined ? undefined : Number(li.dataset.col),
      };
    });
    const placed = placeShortestFirst(
      sized.map(({ height, locked }) => ({ height, lockedColumn: locked })),
      columns,
    );
    const heights = new Array<number>(columns).fill(0);
    let prefixSettled = true;
    sized.forEach(({ li, height }, i) => {
      const place = placed[i];
      if (!place) return;
      li.style.gridColumn = String(place.column + 1);
      li.style.gridRow = `${Math.ceil(place.top / ROW_UNIT) + 1} / span ${Math.max(1, Math.ceil(height / ROW_UNIT))}`;
      heights[place.column] = Math.max(heights[place.column] ?? 0, place.top + height);
      prefixSettled = prefixSettled && isMediaSettled(li);
      if (prefixSettled) li.dataset.col = String(place.column);
      else delete li.dataset.col;
    });
    list.dataset.masonry = "ready";
    return { heights, columns };
  }, []);

  const fillRef = useRef(fill);
  fillRef.current = fill;
  const filling = useRef(false);

  const layout = useCallback(() => {
    const first = place();
    const list = listRef.current;
    if (!first || !list || !fillRef.current || filling.current) return;
    const pool = ([...list.children] as HTMLElement[]).filter(
      (li) => li.hidden && li.dataset.pool === "",
    );
    if (pool.length === 0) return;
    filling.current = true;
    try {
      const visible = [...list.children].filter((li) => !(li as HTMLElement).hidden).length;
      const avg =
        visible > 0 ? Math.max(...first.heights) / Math.max(1, visible / first.columns) : 300;
      const gap = Number.parseFloat(getComputedStyle(pool[0] as HTMLElement).paddingBlockEnd) || 0;
      const result = runFill({
        columnHeights: first.heights,
        // Yaklaşık iki ekran yüksekliği; sınırlı (havuz zaten en çok 60 kart).
        target: Math.min(2600, Math.max(1400, window.innerHeight * 2)),
        tolerance: Math.max(80, avg * 0.3),
        slack: Math.max(40, avg * 0.12),
        candidateCount: pool.length,
        measure: (index) => {
          const li = pool[index] as HTMLElement;
          li.hidden = false;
          return (li.firstElementChild?.getBoundingClientRect().height ?? 0) + gap;
        },
        reject: (index) => {
          const li = pool[index] as HTMLElement;
          li.hidden = true;
          li.dataset.pool = "rejected";
        },
      });
      for (const index of result.accepted) (pool[index] as HTMLElement).dataset.pool = "open";
      if (result.accepted.length > 0) place();
    } finally {
      filling.current = false;
    }
  }, [place]);

  const onLoadCapture = useSmartMedia(listRef, FRAME_OPTIONS, layout);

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
      layout();
    };
    scan();
    // Sütun sayısı kapsayıcı genişliğiyle değişir; yalnız genişlik değişimi yeniden yerleştirir
    // (liste yüksekliği yerleşimle değişir, o tetik döngü kurmasın).
    let lastWidth = list.clientWidth;
    const widthObserver =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(() => {
            if (list.clientWidth === lastWidth) return;
            lastWidth = list.clientWidth;
            layout();
          });
    widthObserver?.observe(list);
    const mutations = typeof MutationObserver === "undefined" ? null : new MutationObserver(scan);
    mutations?.observe(list, { childList: true });
    return () => {
      resizeObserver?.disconnect();
      widthObserver?.disconnect();
      mutations?.disconnect();
    };
  }, [layout]);

  return (
    <div className={variant === "page" ? undefined : styles.wrap}>
      <ul
        ref={listRef}
        {...(id ? { id } : {})}
        // biome-ignore lint/a11y/noRedundantRoles: list-style: none WebKit/VoiceOver'da liste rolünü düşürür.
        role="list"
        className={`${styles.grid} ${styles[variant]}`}
        aria-labelledby={labelledBy}
        {...(onClick ? { onClick } : {})}
        onLoadCapture={onLoadCapture}
      >
        {children}
      </ul>
    </div>
  );
}
