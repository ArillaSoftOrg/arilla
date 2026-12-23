"use client";

import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import styles from "./home-trends-rail.module.css";

/** Masaüstünde bir sayfada görünen kart sayısı (CSS `flex-basis` ile aynı olmalı). */
const PAGE_SIZE = 3;

/**
 * Ana sayfa trend şeridi (karar 0263): masaüstünde üç eşit kart; altta sayfa noktaları ve
 * sağda tek "sonraki" oku (tıklayınca sonraki üçlüye geçer). Dar ekranda ok ve nokta yoktur:
 * sonraki kartın bir kısmı görünen yatay şerit (scroll-snap + swipe). Kartlar sunucu bileşeni kalır.
 */
export function HomeTrendsRail({
  children,
  labelledBy,
  nextLabel,
  pageLabel,
}: {
  children: ReactNode;
  labelledBy: string;
  nextLabel: string;
  pageLabel: string;
}) {
  const trackRef = useRef<HTMLUListElement>(null);
  const [state, setState] = useState({ page: 0, pages: 1 });

  const measure = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    const step = pageStep(track);
    const pages = Math.max(1, Math.ceil(track.children.length / PAGE_SIZE));
    const atEnd = track.scrollLeft >= track.scrollWidth - track.clientWidth - 1;
    const page = atEnd ? pages - 1 : Math.min(pages - 1, Math.round(track.scrollLeft / step));
    setState((prev) => (prev.page === page && prev.pages === pages ? prev : { page, pages }));
  }, []);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(track);
    return () => observer?.disconnect();
  }, [measure]);

  const goTo = (target: number) => {
    const track = trackRef.current;
    if (!track) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    track.scrollTo({ left: target * pageStep(track), behavior: reduce ? "auto" : "smooth" });
  };

  const { page, pages } = state;
  return (
    <div className={styles.rail}>
      <ul
        ref={trackRef}
        // biome-ignore lint/a11y/noRedundantRoles: list-style: none WebKit/VoiceOver'da liste rolünü düşürür.
        role="list"
        className={styles.track}
        aria-labelledby={labelledBy}
        onScroll={measure}
      >
        {children}
      </ul>
      {pages > 1 ? (
        <div className={styles.controls}>
          <div className={styles.dots}>
            {Array.from({ length: pages }, (_, index) => (
              <button
                // biome-ignore lint/suspicious/noArrayIndexKey: sabit uzunlukta sayfa noktaları.
                key={index}
                type="button"
                className={styles.dot}
                aria-label={`${pageLabel} ${index + 1}`}
                aria-current={index === page ? "true" : undefined}
                onClick={() => goTo(index)}
              />
            ))}
          </div>
          <button
            type="button"
            className={styles.next}
            aria-label={nextLabel}
            disabled={page >= pages - 1}
            onClick={() => goTo(page + 1)}
          >
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
              <path
                d="M6 3.5 10.5 8 6 12.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** Bir sayfanın kaydırma adımı: görünür genişlik + kartlar arası boşluk. */
function pageStep(track: HTMLElement): number {
  const gap = Number.parseFloat(getComputedStyle(track).columnGap) || 0;
  return Math.max(1, track.clientWidth + gap);
}
