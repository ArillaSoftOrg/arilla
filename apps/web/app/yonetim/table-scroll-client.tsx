"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import styles from "./admin.module.css";

/**
 * Yana kayabilen tablo kabı. Yalnız gerçekten taşıyorken klavyeyle odaklanır (ok tuşlarıyla kayar)
 * ve tablonun `<caption>` adını taşıyan bir bölge olur; sığan tabloya fazladan Tab durağı eklemez.
 * Sunucu çıktısı odaklanabilirdir: betik çalışmazsa taşan tablo yine klavyeyle kaydırılır.
 */
export function TableScroll({
  children,
  className = styles.tableWrap,
  busy,
}: {
  children: ReactNode;
  className?: string | undefined;
  busy?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [scrollable, setScrollable] = useState(true);
  const [name, setName] = useState<string>();

  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    const measure = () => {
      setScrollable(box.scrollWidth > box.clientWidth + 1);
      setName(box.querySelector("caption")?.textContent?.trim() || undefined);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    const table = box.querySelector("table");
    if (table) observer.observe(table);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      className={className}
      aria-busy={busy}
      tabIndex={scrollable ? 0 : undefined}
      role={scrollable && name ? "region" : undefined}
      {...(scrollable && name ? { "aria-label": name } : {})}
    >
      {children}
    </div>
  );
}
