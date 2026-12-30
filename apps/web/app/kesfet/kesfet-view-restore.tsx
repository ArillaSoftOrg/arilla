"use client";

import { useEffect, useLayoutEffect } from "react";
import { readScrollY, writeScrollY } from "./kesfet-view-state.ts";

/** Izgaraların ölçülmesini (`data-masonry="ready"`) en çok bu kadar bekler. */
const GRID_WAIT_MS = 1500;
/** Geri yüklemeden sonra, kullanıcı girdisi gelene kadar konumun korunduğu süre. */
const GUARD_MS = 1500;

/** İlk ekrandaki görsellerin yüklenmesini (kart oranları oturur) en çok bu kadar bekler. */
const IMAGE_WAIT_MS = 900;

/**
 * Beklenen görseller: ilk ekran (LCP burada) ve konum geri veriliyorsa onun bir ekran üstü (üstteki kart
 * yüksekliği değişirse görünür alan kayar). Daha aşağıdakiler yüklenirken kayma görünür alanın dışındadır;
 * beklenseydi ilk boyama (LCP) gereksiz gecikirdi.
 */
function pendingNearImages(restoring: boolean): HTMLImageElement[] {
  const height = window.innerHeight;
  const above = restoring ? height : 0;
  return [
    ...document.querySelectorAll<HTMLImageElement>("[data-kesfet-page] ul[role='list'] img"),
  ].filter((img) => {
    if (img.complete) return false;
    const rect = img.getBoundingClientRect();
    return rect.bottom > -above && rect.top < height;
  });
}

function waitForNearImages(restoring: boolean): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, IMAGE_WAIT_MS);
    const check = () => {
      const pending = pendingNearImages(restoring);
      if (pending.length === 0) {
        clearTimeout(timer);
        resolve();
        return;
      }
      // Her yükleme/hata sonrası yeniden bakılır (yeni yakın görseller yerleşimle gelebilir).
      let left = pending.length;
      const done = () => {
        left -= 1;
        if (left === 0) check();
      };
      for (const img of pending) {
        img.addEventListener("load", done, { once: true });
        img.addEventListener("error", done, { once: true });
      }
    };
    check();
  });
}

/** Karar 0371: yedek kartlarla uç dengelemesi bekleyen (görselleri oturan) ızgarayı bekler; en çok bu kadar. */
const BALANCE_WAIT_MS = 500;

/**
 * Sonu ekranda (ya da geri yüklenen konumda ekranın bir ekran üstüne kadar) biten ve dengelemesi sürenler:
 * sayfa gösterildikten sonra bu ızgaraya kart eklemek altındaki içeriği kaydırırdı, bu yüzden gösterimden
 * ÖNCE tamamlanması beklenir. Sonu ekranın altında kalan ızgaralar sonradan, kayma üretmeden dengelenir.
 */
function balancePending(restoring: boolean): boolean {
  const height = window.innerHeight;
  const above = restoring ? height : 0;
  return [
    ...document.querySelectorAll<HTMLElement>(
      "[data-kesfet-page] ul[role='list'][data-balance='pending']",
    ),
  ].some((list) => {
    const rect = list.getBoundingClientRect();
    return rect.bottom > -above && rect.bottom <= height + 24;
  });
}

function gridsReady(): boolean {
  const grids = [...document.querySelectorAll<HTMLElement>('ul[role="list"]')].filter((list) =>
    list.querySelector("img"),
  );
  return grids.every((grid) => grid.dataset.masonry === "ready");
}

/**
 * Detaydan geri dönüldüğünde kaydırma konumunu geri getirir (karar 0360 ile aynı mekanizma, `/kesfet`e
 * özel durumla). Konum, sayfadan çıkmadan önce (bağlantıya tıklama, sayfa gizlenme) ve kaydırma durunca
 * geçmiş kaydına yazılır (olay başına değil: Safari `replaceState` hız sınırı). Geri yükleme, ızgaralar
 * ölçüldükten ve yazı tipi yüklendikten sonra yapılır; çünkü ızgara ölçülünce sayfa yüksekliği değişir.
 * Görsel çıktısı yoktur.
 */
export function KesfetViewRestore() {
  // Izgaralar ölçüldükten (kendi yerleşim efektleri bu bileşenden ÖNCE çalışır: bileşen en sonda) ve
  // ilk boyamadan önce konuma gidilir: ızgara görünür olurken yanlış (sıkıştırılmış) konumda kayma
  // üretmez. Yazı tipi/görsel oturunca aşağıdaki geri yükleme konumu yeniden doğrular.
  useLayoutEffect(() => {
    const target = readScrollY() ?? 0;
    if (target > 0 && gridsReady()) window.scrollTo(0, target);
  }, []);

  useEffect(() => {
    const target = readScrollY() ?? 0;
    let restoring = target > 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const flush = () => {
      clearTimeout(timer);
      // Geri yükleme bitmeden yazmak, tarayıcının ara konumunu gerçek konum yerine saklardı.
      if (!restoring) writeScrollY(Math.round(window.scrollY));
    };
    const onScroll = () => {
      clearTimeout(timer);
      timer = setTimeout(flush, 250);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("click", flush, true);
    window.addEventListener("pagehide", flush);

    let cancelled = false;
    let guard: (() => void) | undefined;
    const stopGuard = () => {
      guard?.();
      guard = undefined;
      restoring = false;
    };
    const settle = () => {
      if (cancelled) return;
      window.scrollTo(0, target);
      // Görseller yüklenip kartlar yeniden yerleşirken konum kullanıcıdan gelmeyen kaymalarda
      // geri verilir; kullanıcı girdisi gelince (ya da süre dolunca) bırakılır.
      const reassert = () => {
        if (Math.abs(window.scrollY - target) > 2) window.scrollTo(0, target);
      };
      const inputs = ["wheel", "touchstart", "keydown", "pointerdown"] as const;
      window.addEventListener("scroll", reassert, { passive: true });
      for (const name of inputs) window.addEventListener(name, stopGuard, { passive: true });
      const timeout = setTimeout(stopGuard, GUARD_MS);
      guard = () => {
        clearTimeout(timeout);
        window.removeEventListener("scroll", reassert);
        for (const name of inputs) window.removeEventListener(name, stopGuard);
      };
    };
    const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const waitForGrids = async () => {
      const started = performance.now();
      while (!gridsReady() && performance.now() - started < GRID_WAIT_MS) await frame();
    };
    // Sayfa, ızgaralar ölçülüp konum ve çevredeki görseller oturana kadar boyanmaz (`kesfet.module.css`):
    // sıçrama ve görsel oranı değişimi görünür kayma üretmez. JS yoksa CSS 2 sn sonra gösterir.
    const run = async () => {
      await (document.fonts?.ready ?? Promise.resolve()).catch(() => undefined);
      await waitForGrids();
      if (cancelled) return;
      if (restoring) window.scrollTo(0, target);
      await waitForNearImages(restoring);
      const balanceStarted = performance.now();
      while (balancePending(restoring) && performance.now() - balanceStarted < BALANCE_WAIT_MS) {
        await frame();
      }
      await frame();
      if (cancelled) return;
      if (restoring) settle();
      document.querySelector("[data-kesfet-page]")?.setAttribute("data-settled", "");
    };
    void run();

    return () => {
      cancelled = true;
      guard?.();
      clearTimeout(timer);
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("click", flush, true);
      window.removeEventListener("pagehide", flush);
    };
  }, []);

  return null;
}
