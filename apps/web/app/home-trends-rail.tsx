"use client";

import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import styles from "./home-trends-rail.module.css";

/**
 * Ana sayfa trend şeridi (karar 0263): masaüstünde üç eşit kart, dar ekranda sonraki
 * kartın bir kısmı görünen yatay şerit (scroll-snap + swipe). Taşma varsa (3'ten fazla
 * kart) masaüstünde önceki/sonraki okları çıkar. Kartlar sunucu bileşeni kalır.
 */
export function HomeTrendsRail({
  children,
  labelledBy,
  prevLabel,
  nextLabel,
}: {
  children: ReactNode;
  labelledBy: string;
  prevLabel: string;
  nextLabel: string;
}) {
  const trackRef = useRef<HTMLUListElement>(null);
  const [edge, setEdge] = useState({ start: true, end: true });

  const measure = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    const start = track.scrollLeft <= 1;
    const end = track.scrollLeft >= track.scrollWidth - track.clientWidth - 1;
    setEdge((prev) => (prev.start === start && prev.end === end ? prev : { start, end }));
  }, []);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(track);
    return () => observer?.disconnect();
  }, [measure]);

  const scrollByPage = (direction: 1 | -1) => {
    const track = trackRef.current;
    if (!track) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    track.scrollBy({ left: direction * track.clientWidth, behavior: reduce ? "auto" : "smooth" });
  };

  const scrollable = !(edge.start && edge.end);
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
      {scrollable ? (
        <>
          <button
            type="button"
            className={`${styles.nav} ${styles.prev}`}
            aria-label={prevLabel}
            disabled={edge.start}
            onClick={() => scrollByPage(-1)}
          >
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
              <path
                d="M10 3.5 5.5 8l4.5 4.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
          <button
            type="button"
            className={`${styles.nav} ${styles.next}`}
            aria-label={nextLabel}
            disabled={edge.end}
            onClick={() => scrollByPage(1)}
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
        </>
      ) : null}
    </div>
  );
}
