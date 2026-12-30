"use client";

import { Children, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { ChevronRightIcon } from "./icons.tsx";
import styles from "./ScrollRow.module.css";

export interface ScrollRowProps {
  /** Accessible name of the list. */
  label: string;
  previousLabel: string;
  nextLabel: string;
  children: ReactNode;
}

/** Horizontal card row: native touch/trackpad scrolling with snap; arrows are a mouse aid. */
export function ScrollRow({ label, previousLabel, nextLabel, children }: ScrollRowProps) {
  const list = useRef<HTMLUListElement>(null);
  const [edges, setEdges] = useState({ start: true, end: true });

  const measure = useCallback(() => {
    const node = list.current;
    if (!node) return;
    const start = node.scrollLeft <= 1;
    const end = node.scrollLeft + node.clientWidth >= node.scrollWidth - 1;
    setEdges((current) =>
      current.start === start && current.end === end ? current : { start, end },
    );
  }, []);

  useEffect(() => {
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [measure]);

  const move = (direction: 1 | -1) => {
    const node = list.current;
    if (!node) return;
    node.scrollBy({ left: direction * node.clientWidth * 0.85, behavior: "smooth" });
  };

  return (
    <div className={styles.row} data-more={edges.end ? undefined : "true"}>
      <ul ref={list} className={styles.list} aria-label={label} onScroll={measure}>
        {Children.map(children, (child) => (
          <li className={styles.item}>{child}</li>
        ))}
      </ul>
      {edges.start ? null : (
        <button
          type="button"
          className={`${styles.arrow} ${styles.previous}`}
          aria-label={previousLabel}
          onClick={() => move(-1)}
        >
          <ChevronRightIcon />
        </button>
      )}
      {edges.end ? null : (
        <button
          type="button"
          className={`${styles.arrow} ${styles.next}`}
          aria-label={nextLabel}
          onClick={() => move(1)}
        >
          <ChevronRightIcon />
        </button>
      )}
    </div>
  );
}
