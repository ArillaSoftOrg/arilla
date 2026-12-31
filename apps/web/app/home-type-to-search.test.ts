import { describe, expect, it } from "vitest";
import {
  isIdleFocus,
  isRectVisible,
  isTypingKey,
  type TypingKeyEvent,
} from "./home-type-to-search.ts";

function press(key: string, extra: Partial<TypingKeyEvent> = {}): TypingKeyEvent {
  return {
    key,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    isComposing: false,
    defaultPrevented: false,
    ...extra,
  };
}

describe("isTypingKey", () => {
  it.each(["a", "A", "ç", "Ç", "ğ", "Ğ", "ı", "İ", "ö", "ş", "ü", "1", ".", "?", "/", "😀"])(
    "%s yazilabilir karakterdir",
    (key) => {
      expect(isTypingKey(press(key), false)).toBe(true);
    },
  );

  it.each([
    "Enter",
    "Tab",
    "Escape",
    "Backspace",
    "Delete",
    "ArrowDown",
    "PageDown",
    "Home",
    "F5",
    "Shift",
    "Control",
    "Meta",
    "Alt",
    "CapsLock",
    "ContextMenu",
    "Unidentified",
  ])("%s yakalanmaz", (key) => {
    expect(isTypingKey(press(key), false)).toBe(false);
  });

  it("bosluk yakalanmaz (sayfa kaydirma tusu)", () => {
    expect(isTypingKey(press(" "), false)).toBe(false);
  });

  it("Ctrl ve Cmd kisayollari yakalanmaz", () => {
    for (const key of ["v", "c", "a", "f", "l", "k", "r", "t", "w"]) {
      expect(isTypingKey(press(key, { ctrlKey: true }), false)).toBe(false);
      expect(isTypingKey(press(key, { metaKey: true }), true)).toBe(false);
    }
  });

  it("Windows/Linux'ta tek basina Alt kisayoldur (Alt+D, Alt+Sol)", () => {
    expect(isTypingKey(press("d", { altKey: true }), false)).toBe(false);
    expect(isTypingKey(press("ArrowLeft", { altKey: true }), false)).toBe(false);
  });

  it("AltGr (Ctrl+Alt) ile yazilan karakterler yakalanir (Turkce Q: @ € ~)", () => {
    for (const key of ["@", "€", "~", "{", "["]) {
      expect(isTypingKey(press(key, { ctrlKey: true, altKey: true }), false)).toBe(true);
    }
  });

  it("macOS'ta Option karakter katmanidir (Turkce Q: Option+Q = @) ama Cmd+Option degildir", () => {
    expect(isTypingKey(press("@", { altKey: true }), true)).toBe(true);
    expect(isTypingKey(press("å", { altKey: true }), true)).toBe(true);
    expect(isTypingKey(press("@", { altKey: true, metaKey: true }), true)).toBe(false);
    expect(isTypingKey(press("ArrowLeft", { altKey: true }), true)).toBe(false);
  });

  it("olu tus ve IME baslangici odak tasir; kompozisyon surerken yakalanmaz", () => {
    expect(isTypingKey(press("Dead"), false)).toBe(true);
    expect(isTypingKey(press("Process"), false)).toBe(true);
    expect(isTypingKey(press("Process", { ctrlKey: true }), false)).toBe(false);
    expect(isTypingKey(press("a", { isComposing: true }), false)).toBe(false);
    expect(isTypingKey(press("Process", { isComposing: true }), false)).toBe(false);
  });

  it("baska bir dinleyici tusu islediyse (defaultPrevented) yakalanmaz", () => {
    expect(isTypingKey(press("/", { defaultPrevented: true }), false)).toBe(false);
  });
});

describe("isIdleFocus", () => {
  const body = { tagName: "BODY" };
  it("govde ya da odak yoksa bostur", () => {
    expect(isIdleFocus(null, body)).toBe(true);
    expect(isIdleFocus(body, body)).toBe(true);
    expect(isIdleFocus({ tagName: "HTML" }, body)).toBe(true);
  });
  it("ana icerik (bos alana tiklayinca odagi alan main) bostur", () => {
    expect(isIdleFocus({ tagName: "MAIN" }, body)).toBe(true);
  });
  it("alan, dugme, baglanti ya da dialog odaktaysa bos degildir", () => {
    for (const tagName of ["INPUT", "TEXTAREA", "SELECT", "BUTTON", "A", "DIV", "DIALOG"]) {
      expect(isIdleFocus({ tagName }, body)).toBe(false);
    }
  });
});

describe("isRectVisible", () => {
  it("gorunum icindeki kutu gorunurdur", () => {
    expect(isRectVisible({ top: 300, bottom: 360, height: 60 }, 800)).toBe(true);
    expect(isRectVisible({ top: -30, bottom: 30, height: 60 }, 800)).toBe(true);
  });
  it("gorunum disindaki ya da yuksekligi olmayan kutu gorunmez", () => {
    expect(isRectVisible({ top: 900, bottom: 960, height: 60 }, 800)).toBe(false);
    expect(isRectVisible({ top: -200, bottom: -140, height: 60 }, 800)).toBe(false);
    expect(isRectVisible({ top: 0, bottom: 0, height: 0 }, 800)).toBe(false);
  });
});
