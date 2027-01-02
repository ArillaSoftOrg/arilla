"use client";

import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import styles from "./admin.module.css";

/**
 * Telefonda ikincil içerik kapalı başlar (karar 0419); geniş ekranda her zaman açıktır ve
 * düğme görünmez. Sayfa içi bağlantı kapalı bir hedefe gidiyorsa bölüm kendiliğinden açılır.
 */
export function MobileFold({
  label,
  defaultOpen = false,
  children,
}: {
  label: string;
  /** Süzgeç ya da sayfalama sonrası yüklemede bölüm açık kalsın. */
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  const body = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const reveal = () => {
      const target = document.getElementById(window.location.hash.slice(1));
      if (!target || !body.current?.contains(target)) return;
      setOpen(true);
      requestAnimationFrame(() => target.scrollIntoView());
    };
    reveal();
    window.addEventListener("hashchange", reveal);
    return () => window.removeEventListener("hashchange", reveal);
  }, []);

  return (
    <div className={styles.fold} data-open={open}>
      <button
        type="button"
        className={styles.foldToggle}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        <span>{label}</span>
        <span aria-hidden="true">{open ? "−" : "+"}</span>
      </button>
      <div id={id} ref={body} className={styles.foldBody}>
        {children}
      </div>
    </div>
  );
}
