"use client";

import { useEffect, useState } from "react";
import { KEYBOARD_MIN_PX, keyboardInsetPx } from "./chat-scroll.ts";

/**
 * `visualViewport`ı izler: `--kb-inset` (yapışkan alanın alt boşluğu) ve `--vvh` (görünür
 * yükseklik; soru panelinin sınırı). Dönüş: ekran klavyesi açık mı. Desteklenmiyorsa hiçbir şey.
 */
export function useKeyboardViewport(): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const root = document.documentElement;
    let frame = 0;
    function update() {
      frame = 0;
      if (!viewport) return;
      const inset = keyboardInsetPx(window.innerHeight, viewport);
      root.style.setProperty("--kb-inset", `${inset}px`);
      root.style.setProperty("--vvh", `${Math.round(viewport.height * (viewport.scale ?? 1))}px`);
      setOpen(inset > KEYBOARD_MIN_PX);
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(update);
    }
    update();
    viewport.addEventListener("resize", schedule);
    viewport.addEventListener("scroll", schedule);
    return () => {
      cancelAnimationFrame(frame);
      viewport.removeEventListener("resize", schedule);
      viewport.removeEventListener("scroll", schedule);
      root.style.removeProperty("--kb-inset");
      root.style.removeProperty("--vvh");
    };
  }, []);
  return open;
}
