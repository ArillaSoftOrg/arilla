"use client";

import {
  type MouseEventHandler,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
} from "react";
import { MAX_CANDIDATES, selectBalance } from "./masonry-balance.ts";
import { chooseColumns, median } from "./masonry-columns.ts";
import { runFill } from "./masonry-fill.ts";
import styles from "./masonry-grid.module.css";
import { placeShortestFirst } from "./masonry-placement.ts";
import type { FrameOptions } from "./smart-image-frame.ts";
import { getCachedEntry } from "./smart-image-probe.ts";
import { evaluateInfo, isMediaSettled, MEDIA_SELECTOR, useSmartMedia } from "./use-smart-media.ts";

/** `grid-auto-rows` ile aynı olmalı (masonry-grid.module.css). */
const ROW_UNIT = 2;
const FRAME_OPTIONS: FrameOptions = {};
/** Karar 0306: sütun kararı en çok bu kadar görsele bakar ve bir kez verilir. */
const SHAPE_SAMPLE = 8;
const SHAPE_TIMEOUT_MS = 600;
/** Zaman aşımında şekle güvenmek için gereken asgari bilinen görsel. */
const SHAPE_MIN_KNOWN = 3;
/** Bundan dar kartta ürün adı iki satıra açılır (tek satırda adlar ayırt edilemiyor). */
const NARROW_CARD_PX = 130;
/** Kartın iki yanındaki aksiyon payı. */
const ACTION_INSETS = 16;
/** Karar 0371: uç dengelemede kabul edilen sütun farkı, en uzun sütunun aşılabileceği asgari pay ve geçiş başına üst sınır. */
const BALANCE_TOLERANCE = 40;
const BALANCE_MIN_SLACK = 32;
/** Dengelemede en uzun sütunun aşılabileceği pay: ortalama kart yüksekliğinin bu katı. */
const BALANCE_GROWTH = 1.6;
const BALANCE_MAX_ADD = 10;
/** Gösterilmiş sayfada ızgara sonu, ekran yüksekliğinin bu katından yakınsa dengelenir. */
const BALANCE_APPROACH = 2.5;
/** Yedek görselleri bu kadarlık gruplarla yüklenir; fark `BALANCE_GOOD` altına inmezse grup büyür (gereksiz indirme azalır). */
const BALANCE_BATCH = 4;
const BALANCE_GOOD = 60;
/** Keşfet sayfası (`kesfet-view-restore.tsx`) gösterilene kadar gizlidir: o aralıkta eklenen kart kayma sayılmaz. */
const HIDDEN_PAGE_SELECTOR = "[data-kesfet-page]:not([data-settled])";
/** Sekme değişiminde sütun sıçramasın: karar sonuç grubu başına saklanır (yalnız bellekte). */
const decidedShapes = new Map<string, number | null>();

/** Görseldeki ÜRÜNÜN genişlik/yükseklik oranı; analiz yoksa görselin doğal oranı. */
function productShape(img: HTMLImageElement): number | null {
  if (!(img.naturalWidth > 0 && img.naturalHeight > 0)) return null;
  const natural = img.naturalWidth / img.naturalHeight;
  const box = getCachedEntry(img.getAttribute("src") ?? img.currentSrc)?.box;
  return box && box[3] > 0 ? natural * (box[2] / box[3]) : natural;
}

/**
 * Kartın şekli artık değişmeyecek mi: görsel yüklenmiş VE analizi bitmiş (ya da görsel kırık).
 * Yalnız `complete` yetmez: analizden önce kare dosyadaki ince ürün "kare" görünür.
 */
function isShapeSettled(li: HTMLElement): boolean {
  const media = li.querySelector<HTMLElement>(MEDIA_SELECTOR);
  const img = media?.querySelector("img");
  if (!media || !img) return true;
  if (!img.complete) return false;
  if (img.naturalWidth === 0) return true;
  return media.dataset.smart !== undefined && media.dataset.pending !== "1";
}

/** Fiyatın satır kırmadan kapladığı genişlik ve aksiyonların genişliği. */
function contentWidthOf(list: HTMLElement): number {
  let widest = 0;
  for (const price of list.querySelectorAll<HTMLElement>("[data-card-price]")) {
    const range = document.createRange();
    range.selectNodeContents(price);
    const rects = typeof range.getClientRects === "function" ? [...range.getClientRects()] : [];
    widest = Math.max(
      widest,
      rects.reduce((sum, rect) => sum + rect.width, 0),
    );
  }
  for (const action of list.querySelectorAll<HTMLElement>("[data-card-action]")) {
    widest = Math.max(widest, action.offsetWidth + ACTION_INSETS);
  }
  return Math.ceil(widest);
}

/**
 * Sohbet ızgarasının sütun sayısını uygular. Karar verilene kadar kartlar yer tutar ama boyanmaz
 * (`data-deciding`): sütun değişimi görünür kayma üretmez. En geç `SHAPE_TIMEOUT_MS` sonra karar
 * kesinleşir, sonradan yüklenen görsel sütun sayısını değiştirmez.
 */
function applyColumns(list: HTMLElement, key: string | undefined, timedOut: boolean) {
  const width = list.clientWidth;
  if (width === 0) return;
  const items = ([...list.children] as HTMLElement[]).filter(
    (li) => !li.hidden && li.querySelector(MEDIA_SELECTOR),
  );
  let shape = key ? decidedShapes.get(key) : undefined;
  if (shape === undefined && list.dataset.shape !== undefined) {
    shape = list.dataset.shape === "" ? null : Number(list.dataset.shape);
  }
  if (shape === undefined) {
    if (items.length === 0) return;
    const sample = items.slice(0, SHAPE_SAMPLE);
    // Görünüm dışındaki ızgarada da karar verilebilsin diye ilk görseller hemen istenir.
    for (const li of sample) {
      const img = li.querySelector("img");
      if (img && img.loading === "lazy") img.loading = "eager";
    }
    const settled = sample.filter(isShapeSettled);
    const known = settled.flatMap((li) => {
      const img = li.querySelector("img");
      const value = img ? productShape(img) : null;
      return value === null ? [] : [value];
    });
    const complete = settled.length === sample.length;
    if (!complete && !timedOut) {
      list.dataset.deciding = "";
      return;
    }
    shape = complete || known.length >= SHAPE_MIN_KNOWN ? median(known) : null;
    if (key) decidedShapes.set(key, shape);
  }
  delete list.dataset.deciding;
  list.dataset.shape = shape === null ? "" : String(shape);
  const columns = chooseColumns({
    width,
    gap: Number.parseFloat(getComputedStyle(list).columnGap) || 0,
    count: items.length,
    shape,
    contentWidth: contentWidthOf(list),
  });
  const template = `repeat(${columns}, minmax(0, 1fr))`;
  if (list.style.gridTemplateColumns !== template) list.style.gridTemplateColumns = template;
  const gap = Number.parseFloat(getComputedStyle(list).columnGap) || 0;
  list.toggleAttribute("data-narrow", (width - gap * (columns - 1)) / columns < NARROW_CARD_PX);
}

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
  balance = false,
  onClick,
  columnsKey,
}: {
  children: ReactNode;
  labelledBy: string;
  /** Düğmelerin `aria-controls` hedefi için. */
  id?: string;
  /**
   * `page`: sayfa genişliğine göre 2/3/4/5 sütun; `fluid`: kapsayıcı genişliğine göre;
   * `chat`: sohbet sütunu; sütun sayısı ürün şekline ve genişliğe göre seçilir (karar 0306),
   * karar verilene kadar 2 sütun, 53rem ve üstünde 3.
   */
  variant?: "page" | "fluid" | "chat";
  /**
   * Karar 0264: `data-pool` işaretli gizli kartlar havuzdur; sütunlar `target` yüksekliğe
   * ulaşana ve uçları dengelenene kadar sırayla açılır (`masonry-fill.ts`).
   */
  fill?: boolean;
  /**
   * Karar 0371: `data-pool` işaretli gizli YEDEK kartlar yalnız en kısa ve en uzun sütun arasındaki farkı
   * azaltmak için açılır (ızgara büyümez; `masonry-balance.ts`). Yalnız görünür kartların görselleri
   * oturduktan sonra ve ızgaranın sonu ekranın dışındayken (ya da sayfa henüz gösterilmemişken) çalışır;
   * ekrandaki içerik kaymaz.
   */
  balance?: boolean;
  onClick?: MouseEventHandler<HTMLUListElement>;
  /** `chat`: sonuç grubunun kimliği; sütun kararı yeniden çizimde korunur. */
  columnsKey?: string;
}) {
  const adaptive = variant === "chat";
  const timedOut = useRef(false);
  const listRef = useRef<HTMLUListElement>(null);

  const place = useCallback((): { heights: number[]; columns: number } | null => {
    const list = listRef.current;
    if (!list) return null;
    if (adaptive) applyColumns(list, columnsKey, timedOut.current);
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
  }, [adaptive, columnsKey]);

  const fillRef = useRef(fill);
  fillRef.current = fill;
  const balanceRef = useRef(balance);
  balanceRef.current = balance;
  const filling = useRef(false);

  const growPool = useCallback(
    (list: HTMLElement, first: { heights: number[]; columns: number }) => {
      const pool = ([...list.children] as HTMLElement[]).filter(
        (li) => li.hidden && li.dataset.pool === "",
      );
      if (pool.length === 0) return;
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
    },
    [place],
  );

  /**
   * Karar 0371: yedeklerden yalnız sütun uçlarını eşitleyen küçük bir altküme açılır. Kart yüksekliği
   * görselin oranına bağlı olduğundan (veride boyut yok), karar öncesinde en çok `MAX_CANDIDATES`
   * yedeğin görseli gizliyken (düşük öncelikle) yüklenir ve çerçevelenir; seçim gerçek yüksekliklerle
   * yapılır, açılan kart sonradan boyut değiştirmez. Yüklenemeyen görselli yedek hiç gösterilmez.
   *
   * Zamanlama (ekrandaki içerik asla kaymaz): sayfa gösterilmeden önce yalnız sonu ilk ekrana sığan
   * ızgaralar; sayfa gösterildikten sonra yalnız sonu ekranın dışında ve `BALANCE_APPROACH` ekran
   * yüksekliği içinde olanlar. Durumlar (`data-balance`): `idle` (sırası gelmedi), `pending` (görseller
   * bekleniyor), `done` (bu yerleşim için yapılacak bir şey yok).
   */
  const balancePool = useCallback(
    function self(list: HTMLElement, first: { heights: number[]; columns: number }): void {
      // Yalnız en son açılan karttan SONRAKİ yedekler aday olur: açılanlar böylece hep sütun uçlarına
      // eklenir (yerleşim "en kısa sütun önce" benzetimiyle birebir tutar, mevcut kartlar kaymaz).
      const children = [...list.children] as HTMLElement[];
      let lastShown = -1;
      children.forEach((li, index) => {
        if (!li.hidden) lastShown = index;
      });
      const reserve = children.filter(
        (li, index) => index > lastShown && li.hidden && li.dataset.pool === "",
      );
      if (reserve.length === 0 || first.columns < 2) {
        list.dataset.balance = "done";
        return;
      }
      if (Math.max(...first.heights) - Math.min(...first.heights) <= BALANCE_TOLERANCE) {
        list.dataset.balance = "done";
        return;
      }
      // Yedek görselleri kullanılmayabilir: veri tasarrufu ya da yavaş bağlantıda indirilmez.
      const connection = (
        navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }
      ).connection;
      if (connection?.saveData || /(^|-)2g$/.test(connection?.effectiveType ?? "")) {
        list.dataset.balance = "done";
        return;
      }
      const bottom = list.getBoundingClientRect().bottom;
      const viewport = window.innerHeight;
      const hiddenPage = list.closest(HIDDEN_PAGE_SELECTOR) !== null;
      const endOnScreen = bottom <= viewport + 24;
      // Gösterilmemiş sayfada yalnız ilk ekrana sığan ızgara (sonra eklemek altını kaydırırdı); gösterilmiş
      // sayfada yalnız sonu henüz ekranın dışında ve yakın olan ızgara.
      const allowed = hiddenPage
        ? endOnScreen
        : !endOnScreen && bottom < viewport * BALANCE_APPROACH;
      if (!allowed) {
        list.dataset.balance = "idle";
        return;
      }
      // Yükseklikler görseller oturunca kesinleşir; öncesinde yapılan seçim sonradan uyumsuz kalabilir.
      const visible = ([...list.children] as HTMLElement[]).filter((li) => !li.hidden);
      if (!visible.every(isMediaSettled)) {
        list.dataset.balance = "pending";
        return;
      }
      // Yedek görselleri yükle; kırık olanları ele.
      const windowed: HTMLElement[] = [];
      let waiting = false;
      const limit = Math.min(MAX_CANDIDATES, Number(list.dataset.balanceWindow) || BALANCE_BATCH);
      for (const li of reserve) {
        if (windowed.length >= limit) break;
        const img = li.querySelector("img");
        if (img?.loading === "lazy") {
          img.setAttribute("fetchpriority", "low");
          img.loading = "eager";
        }
        if (img?.complete && img.naturalWidth === 0) {
          li.dataset.pool = "rejected";
          continue;
        }
        if (img && !(img.complete && isShapeSettled(li))) waiting = true;
        windowed.push(li);
      }
      if (waiting) {
        list.dataset.balance = "pending";
        return;
      }
      if (windowed.length === 0) {
        list.dataset.balance = "done";
        return;
      }
      const gap =
        Number.parseFloat(getComputedStyle(windowed[0] as HTMLElement).paddingBlockEnd) || 0;
      for (const li of windowed) li.hidden = false;
      const heights = windowed.map((li) => {
        const media = li.querySelector<HTMLElement>(MEDIA_SELECTOR);
        if (media) evaluateInfo(media);
        return (li.firstElementChild?.getBoundingClientRect().height ?? 0) + gap;
      });
      for (const li of windowed) li.hidden = true;
      const average = heights.reduce((sum, h) => sum + h, 0) / heights.length;
      const result = selectBalance({
        columnHeights: first.heights,
        candidateHeights: heights,
        tolerance: BALANCE_TOLERANCE,
        slack: Math.max(BALANCE_MIN_SLACK, average * BALANCE_GROWTH),
        maxAdd: BALANCE_MAX_ADD,
      });
      if (
        (result.indices.length === 0 || result.spreadAfter > BALANCE_GOOD) &&
        limit < MAX_CANDIDATES &&
        reserve.length > windowed.length
      ) {
        // Bu grupla yeterince iyi bir sonuç yok: sonraki grubun görselleri de yüklenip yeniden denenir.
        list.dataset.balanceWindow = String(limit + BALANCE_BATCH);
        list.dataset.balance = "pending";
        self(list, first);
        return;
      }
      list.dataset.balance = "done";
      if (result.indices.length === 0) return;
      for (const index of result.indices) {
        const li = windowed[index] as HTMLElement;
        li.hidden = false;
        li.dataset.pool = "open";
      }
      place();
    },
    [place],
  );

  const layout = useCallback(() => {
    const first = place();
    const list = listRef.current;
    if (!first || !list || filling.current) return;
    filling.current = true;
    try {
      if (fillRef.current) growPool(list, first);
      else if (balanceRef.current) balancePool(list, first);
    } finally {
      filling.current = false;
    }
  }, [place, growPool, balancePool]);

  const onLoadCapture = useSmartMedia(listRef, FRAME_OPTIONS, layout);

  useEffect(() => {
    if (!adaptive) return;
    const timer = window.setTimeout(() => {
      timedOut.current = true;
      layout();
    }, SHAPE_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [adaptive, layout]);

  // Karar 0371: ızgara sonuna yaklaşılınca (görsel yüklemesi olmasa da) dengeleme sırası gelir.
  useEffect(() => {
    if (!balance) return;
    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        const list = listRef.current;
        if (list && list.dataset.balance !== "done") layout();
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    // Sayfa gösterildiği an (`data-settled`) kaydırma beklemeden sıra gelen ızgaralar değerlendirilir.
    const page = listRef.current?.closest("[data-kesfet-page]");
    const settled =
      page && typeof MutationObserver !== "undefined" ? new MutationObserver(onScroll) : null;
    if (page) settled?.observe(page, { attributes: true, attributeFilter: ["data-settled"] });
    return () => {
      settled?.disconnect();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [balance, layout]);

  // İlk yerleşim boyamadan önce: varsayılan sütun sayısı bir an görünüp değişmesin.
  useLayoutEffect(() => {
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
