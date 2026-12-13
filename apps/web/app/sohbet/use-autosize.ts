"use client";

import { type RefObject, useLayoutEffect } from "react";

/**
 * `field-sizing: content` olmayan tarayıcılarda (yaygın iOS Safari sürümleri) textarea metinle
 * büyür; üst sınır CSS `max-height`tır, sonrası iç kaydırma.
 */
export function useAutosize(ref: RefObject<HTMLTextAreaElement | null>, value: string): void {
  // biome-ignore lint/correctness/useExhaustiveDependencies: yükseklik metinle değişir.
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || window.CSS?.supports?.("field-sizing", "content")) return;
    element.style.height = "auto";
    if (element.value !== "") element.style.height = `${element.scrollHeight}px`;
  }, [ref, value]);
}
