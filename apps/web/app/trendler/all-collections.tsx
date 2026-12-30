"use client";

import { type ReactNode, useEffect, useRef } from "react";
import { patchViewState, readViewState } from "./trend-view-state.ts";

/**
 * "Tüm koleksiyonlar" acilir bolumu (karar 0316). Sunucu ciktisinda tum baglantilar vardir (JS
 * yokken `<details>` elle acilir). Adres `#trend-all` oldugunda (sekme satirindaki baglanti ya da
 * eski `#trend-all` capasi) bolum kendiliginden acilir. Acik/kapali durumu gecmis kaydinda tutulur:
 * detaydan geri donuldugunde kullanicinin biraktigi gibi gelir (`trend-view-state.ts`).
 */
export function AllCollections({
  className,
  summary,
  children,
}: {
  className?: string;
  summary: ReactNode;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    function openOnHash() {
      if (window.location.hash === "#trend-all" && ref.current) ref.current.open = true;
    }
    if (readViewState().open && ref.current) ref.current.open = true;
    openOnHash();
    window.addEventListener("hashchange", openOnHash);
    return () => window.removeEventListener("hashchange", openOnHash);
  }, []);

  return (
    <details
      ref={ref}
      className={className}
      onToggle={(event) => patchViewState({ open: event.currentTarget.open })}
    >
      {summary}
      {children}
    </details>
  );
}
