"use client";

import { type RefObject, useEffect, useRef } from "react";

/** Odağı alacak ilk öğe: hatalı alan, yoksa sonuç/uyarı kutusu. */
export function formResultTarget(root: HTMLElement): HTMLElement | null {
  return (
    root.querySelector<HTMLElement>("[aria-invalid='true']") ??
    (root.matches("[data-form-result]")
      ? root
      : root.querySelector<HTMLElement>("[data-form-result]"))
  );
}

/**
 * Sunucu eylemi sonuç döndürünce odağı hatalı alana (yoksa uyarıya) taşır; alanın etiketi ve
 * hata metni (`aria-describedby`) ekran okuyucuda böylece okunur. İletişim formundaki örüntü.
 * `state` her eylem sonucunda yeni nesnedir, aynı hata ikinci kez dönse de çalışır.
 */
export function useFormResultFocus<T extends HTMLElement>(state: {
  status: string;
}): RefObject<T | null> {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (state.status === "idle" || !ref.current) return;
    formResultTarget(ref.current)?.focus();
  }, [state]);
  return ref;
}
