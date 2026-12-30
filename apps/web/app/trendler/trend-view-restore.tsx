"use client";

import { useEffect } from "react";
import { patchViewState, readViewState } from "./trend-view-state.ts";

/**
 * Detaydan geri donuldugunde kaydirma konumunu geri getirir (secili sekme adres capasindan, "Tüm
 * koleksiyonlar" acik durumu `AllCollections`'tan gelir; ikisi uygulandiktan sonra kaydirilir).
 * Konum, sayfadan cikmadan once (baglantiya tiklama, sayfa gizlenme) ve kaydirma durunca gecmis
 * kaydina yazilir. Kaydirma olayi basina degil, durulunca yazilir (Safari `replaceState` hiz siniri).
 * Gorsel bir cikti yoktur.
 */
export function TrendViewRestore() {
  useEffect(() => {
    const target = readViewState().y ?? 0;
    let restoring = target > 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const flush = () => {
      clearTimeout(timer);
      // Geri yukleme bitmeden yazmak, tarayicinin ara konumunu gercek konum yerine saklardi.
      if (!restoring) patchViewState({ y: Math.round(window.scrollY) });
    };
    const onScroll = () => {
      clearTimeout(timer);
      timer = setTimeout(flush, 250);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("click", flush, true);
    window.addEventListener("pagehide", flush);

    let cancelled = false;
    if (restoring) {
      // Sekme (adres capasi) ve acik bolum bu etki sirasinda uygulanir; yerlesim oturunca kaydir.
      const settle = () => {
        if (cancelled) return;
        window.scrollTo(0, target);
        restoring = false;
      };
      const frames = () => requestAnimationFrame(() => requestAnimationFrame(settle));
      if (document.fonts?.ready) void document.fonts.ready.then(frames, frames);
      else frames();
    }

    return () => {
      cancelled = true;
      clearTimeout(timer);
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("click", flush, true);
      window.removeEventListener("pagehide", flush);
    };
  }, []);

  return null;
}
