"use client";

import { ArrowRightIcon } from "@arilla/ui";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import styles from "./home.module.css";
import { type DiscoverFadePlan, planDiscoverFade } from "./home-discover-fade.ts";

/**
 * Ana sayfa Keşfet bölümünün sonu (karar 0287): masonry ızgarası (`DiscoverGrid fill`) olduğu gibi
 * kalır; en kısa sütunun bittiği yerden sayfa zeminine solan bir geçiş başlar, daha uzun sütunların
 * kart üstleri geçişin altında kısmen görünür ve ortada kapsül "Daha fazla keşfet" bağlantısı
 * `/kesfet`e gider. Yükseklik gerçek kart ölçülerinden hesaplanır; geçişin altında kalan kartlar
 * `inert`tir (klavye ve ekran okuyucu ulaşmaz). Yeterli kart yoksa geçiş ve boş alan yoktur; JS
 * yokken ya da ölçüm hazır olmadan bağlantı ızgaranın altında düz görünür.
 */
export function HomeDiscoverPreview({
  children,
  label,
  href,
}: {
  children: ReactNode;
  label: string;
  href: string;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLAnchorElement>(null);
  const [plan, setPlan] = useState<DiscoverFadePlan | null>(null);

  const measure = useCallback(() => {
    const list = rootRef.current?.querySelector("ul");
    if (!list) return;
    if (list.dataset.masonry !== "ready") return;
    const columns = Number(list.dataset.cols) || 0;
    const items = ([...list.children] as HTMLElement[]).filter((li) => !li.hidden);
    const base = list.getBoundingClientRect().top;
    const boxes = items.map((li) => {
      const rect = li.getBoundingClientRect();
      return {
        column: (Number.parseInt(li.style.gridColumn, 10) || 1) - 1,
        top: rect.top - base,
        bottom: rect.bottom - base,
      };
    });
    const next = planDiscoverFade(boxes, columns, {
      buttonHeight: buttonRef.current?.offsetHeight ?? 44,
    });
    items.forEach((li, index) => {
      li.inert = next ? next.interactive[index] === false : false;
    });
    setPlan((previous) =>
      previous?.clip === next?.clip && previous?.cut === next?.cut && previous?.fade === next?.fade
        ? previous
        : next,
    );
  }, []);

  useEffect(() => {
    const list = rootRef.current?.querySelector("ul");
    if (!list) return;
    let frame = 0;
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
    const observed = new WeakSet<Element>();
    const scan = () => {
      resize?.observe(list);
      for (const li of list.children) {
        if (!observed.has(li)) {
          observed.add(li);
          resize?.observe(li);
        }
      }
      schedule();
    };
    scan();
    const mutations = typeof MutationObserver === "undefined" ? null : new MutationObserver(scan);
    mutations?.observe(list, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["hidden", "data-masonry", "data-cols"],
    });
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      resize?.disconnect();
      mutations?.disconnect();
      window.removeEventListener("resize", schedule);
    };
  }, [measure]);

  const link = (
    <a ref={buttonRef} href={href} className={styles.discoverMore}>
      <span>{label}</span>
      <ArrowRightIcon size={16} className={styles.discoverMoreArrow} />
    </a>
  );

  return (
    <>
      <div
        ref={rootRef}
        className={plan ? styles.discoverClip : undefined}
        style={plan ? { maxBlockSize: `${plan.clip}px` } : undefined}
      >
        {children}
        {plan ? (
          <div className={styles.discoverFade} style={{ blockSize: `${plan.fade}px` }}>
            {link}
          </div>
        ) : null}
      </div>
      {plan ? null : <div className={styles.discoverMorePlain}>{link}</div>}
    </>
  );
}
