"use client";

import { ChevronDownIcon } from "@arilla/ui";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { MasonryGrid } from "../lib/masonry/masonry-grid.tsx";
import { CHAT_COPY } from "./chat-copy.ts";
import { type PreviewPlan, planPreview, previewVisibleCount } from "./chat-result-preview.ts";
import styles from "./sohbet.module.css";

/**
 * Kompakt sonuç önizlemesi (karar 0282, 0306): TÜM kartlar aynı masonry ızgarasında durur; ilk kartlar tamamen
 * görünür, sonrakilerin üst bölümü şeffaftan sayfa zeminine solan bir geçişin altında kısmen görünür ve
 * ortada kapsül biçimli "Tüm N sonucu gör" düğmesi durur. Kutu yüksekliği gerçek kart ölçülerinden
 * hesaplanır (`planPreview`); düğme açılınca kartlar yeniden sıralanmaz, yalnızca kırpma kalkar.
 * Kırpılan kartlar `inert`tir: klavye ve ekran okuyucu görünmeyen kartlara ulaşmaz. Toplam sayı DOM'daki
 * gerçek kart sayısıdır (internet kartları sonradan eklense de doğru kalır). JS yokken tümü görünür.
 */
export function ChatResultPreview({
  children,
  labelledBy,
  columnsKey,
}: {
  children: ReactNode;
  labelledBy: string;
  /** Sütun kararını sekme değişiminde korumak için (karar 0306). */
  columnsKey?: string | undefined;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [expanded, setExpanded] = useState(false);
  const expandedRef = useRef(false);
  const [state, setState] = useState<{
    measured: boolean;
    total: number;
    clip: number | null;
    cut: number;
  }>({ measured: false, total: 0, clip: null, cut: 0 });
  const listId = useId();

  const measure = useCallback(() => {
    const list = rootRef.current?.querySelector("ul");
    if (!list) return;
    const items = ([...list.children] as HTMLElement[]).filter((li) => !li.hidden);
    const base = list.getBoundingClientRect().top;
    const boxes = items.map((li) => {
      const rect = li.getBoundingClientRect();
      return { top: rect.top - base, bottom: rect.bottom - base };
    });
    const tracks = getComputedStyle(list).gridTemplateColumns;
    const columns = tracks && tracks !== "none" ? tracks.trim().split(/\s+/).length : 2;
    const plan: PreviewPlan = planPreview(boxes, {
      buttonHeight: buttonRef.current?.offsetHeight ?? 44,
      visible: previewVisibleCount(boxes, columns, window.innerHeight),
    });
    const open = expandedRef.current || plan.clip === null;
    items.forEach((li, index) => {
      li.inert = !open && plan.interactive[index] === false;
    });
    // Sayı gerçek kartlardır; internet notu ve öneri satırları sayılmaz.
    const total = items.filter((li) => li.hasAttribute("data-result-card")).length;
    setState((previous) =>
      previous.measured &&
      previous.total === total &&
      previous.clip === plan.clip &&
      previous.cut === plan.cut
        ? previous
        : { measured: true, total, clip: plan.clip, cut: plan.cut },
    );
  }, []);

  // İlk ölçüm boyamadan önce: açık liste bir an görünüp kırpılmaz.
  useLayoutEffect(() => {
    measure();
  }, [measure]);

  useEffect(() => {
    const list = rootRef.current?.querySelector("ul");
    if (!list) return;
    measure();
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    resize?.observe(list);
    const mutations =
      typeof MutationObserver === "undefined" ? null : new MutationObserver(measure);
    mutations?.observe(list, { childList: true });
    return () => {
      resize?.disconnect();
      mutations?.disconnect();
    };
  }, [measure]);

  const collapsed = state.clip !== null && !expanded;

  const expand = () => {
    const list = rootRef.current?.querySelector("ul");
    const items = list ? ([...list.children] as HTMLElement[]) : [];
    const firstHidden = items.find((li) => li.inert);
    expandedRef.current = true;
    setExpanded(true);
    for (const li of items) li.inert = false;
    // Odak, düğme kalkarken kaybolmasın: ilk yeni kartın bağlantısına geçer (kaydırma yok).
    firstHidden?.querySelector<HTMLElement>("a, button")?.focus({ preventScroll: true });
  };

  return (
    <div
      ref={rootRef}
      className={collapsed ? styles.previewClip : styles.previewOpen}
      {...(state.measured ? {} : { "data-unmeasured": "" })}
      style={collapsed ? { maxBlockSize: `${state.clip}px` } : undefined}
    >
      <MasonryGrid
        variant="chat"
        labelledBy={labelledBy}
        id={listId}
        {...(columnsKey ? { columnsKey } : {})}
      >
        {children}
      </MasonryGrid>
      {collapsed ? (
        <div
          className={styles.previewFade}
          style={{ blockSize: `${(state.clip ?? 0) - state.cut}px` }}
        >
          <button
            ref={buttonRef}
            type="button"
            className={styles.previewButton}
            aria-controls={listId}
            aria-expanded={false}
            onClick={expand}
          >
            {CHAT_COPY.revealMore(state.total)}
            <ChevronDownIcon />
          </button>
        </div>
      ) : null}
    </div>
  );
}
