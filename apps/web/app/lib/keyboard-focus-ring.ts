"use client";

import { type RefObject, useEffect, useRef } from "react";

/**
 * Kapsayıcıdaki metin kutusuna Tab ile gelindiyse formuna `data-keyboard-focus` koyar; fare,
 * dokunma ve yazınca-ara odağında koymaz. Formun boş iç boşluğuna basınca da kutu odaklanır
 * (kutunun görünen alanı metin satırından büyüktür).
 */
export function useKeyboardFocusRing<T extends HTMLElement>(): RefObject<T | null> {
  const ref = useRef<T>(null);
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    let tabbed = false;
    const onKeyDown = (event: KeyboardEvent) => {
      tabbed = event.key === "Tab";
    };
    const onPointerDown = (event: PointerEvent) => {
      tabbed = false;
      const target = event.target as HTMLElement;
      const form = target.closest("form");
      if (!form || !root.contains(form)) return;
      delete form.dataset.keyboardFocus;
      const input = form.querySelector("textarea");
      if (input && target === form) {
        event.preventDefault();
        input.focus();
      }
    };
    const onFocusIn = (event: FocusEvent) => {
      if (!(event.target instanceof HTMLTextAreaElement) || !tabbed) return;
      const form = event.target.form;
      if (form) form.dataset.keyboardFocus = "";
    };
    const onFocusOut = (event: FocusEvent) => {
      if (!(event.target instanceof HTMLTextAreaElement)) return;
      delete event.target.form?.dataset.keyboardFocus;
    };
    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("pointerdown", onPointerDown, true);
    root.addEventListener("focusin", onFocusIn);
    root.addEventListener("focusout", onFocusOut);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("pointerdown", onPointerDown, true);
      root.removeEventListener("focusin", onFocusIn);
      root.removeEventListener("focusout", onFocusOut);
    };
  }, []);
  return ref;
}
