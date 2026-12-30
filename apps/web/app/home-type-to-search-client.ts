"use client";

import { useEffect } from "react";
import { isIdleFocus, isRectVisible, isTypingKey } from "./home-type-to-search.ts";

/** Acik modal/dialog var mi (giris, tercih paneli, menu cekmecesi...). */
const OPEN_MODAL = 'dialog[open], [aria-modal="true"]';

/**
 * Karar 0374: masaustunde ana sayfada hicbir alan odakta degilken yazilan ilk karakter ve
 * yapistirilan metin, `inputId` kutusuna gider. Kutu YALNIZ odaklanir (`preventScroll`);
 * tus basisi iptal edilmez, tarayici karakteri yeni odaktaki kutuya kendisi yazar, boylece
 * ilk karakter ne kaybolur ne ikilenir ve IME/olu tus birlestirmesi kutuda surer.
 *
 * Yakalanmaz: dokunmatik/kaba imlec (mobilde klavye kendiliginden acilmaz), odakta baska bir
 * oge (alan, dugme, baglanti), acik modal, kutu pasif/salt okunur ya da gorunum disinda.
 */
export function useHomeTypeToSearch(inputId: string): void {
  useEffect(() => {
    // matchMedia yoksa (eski/gomulu tarayici, test DOM'u) ozellik hic baglanmaz.
    if (typeof window.matchMedia !== "function") return;
    const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)");
    const isMac = /Mac/.test(navigator.userAgent);

    function claimInput(): HTMLTextAreaElement | null {
      if (!finePointer.matches) return null;
      if (!isIdleFocus(document.activeElement, document.body)) return null;
      if (document.querySelector(OPEN_MODAL)) return null;
      const input = document.getElementById(inputId);
      if (!(input instanceof HTMLTextAreaElement)) return null;
      if (input.disabled || input.readOnly) return null;
      if (!isRectVisible(input.getBoundingClientRect(), window.innerHeight)) return null;
      return input;
    }

    function focusAtEnd(input: HTMLTextAreaElement) {
      input.focus({ preventScroll: true });
      // Taslak (tekrar deneme) varken imlec basta kalmasin; kullanicinin sectigi aralik korunur.
      if (input.selectionStart === input.selectionEnd) {
        const end = input.value.length;
        input.setSelectionRange(end, end);
      }
    }

    function onKeyDown(event: KeyboardEvent) {
      if (!isTypingKey(event, isMac)) return;
      const input = claimInput();
      if (input) focusAtEnd(input);
    }

    function onPaste(event: ClipboardEvent) {
      if (event.defaultPrevented) return;
      const text = event.clipboardData?.getData("text/plain") ?? "";
      if (text === "") return;
      const input = claimInput();
      if (!input) return;
      event.preventDefault();
      focusAtEnd(input);
      // execCommand geri alma yigini ve `input` olayini korur (kutu satir sonlarini orada duzler).
      if (!document.execCommand("insertText", false, text)) {
        input.setRangeText(text, input.selectionStart, input.selectionEnd, "end");
        input.dispatchEvent(new Event("input", { bubbles: true }));
      }
    }

    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("paste", onPaste);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("paste", onPaste);
    };
  }, [inputId]);
}
