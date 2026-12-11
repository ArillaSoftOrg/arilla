import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LIBRARY_COPY } from "./kutuphane/library-copy.ts";

const base = {
  brandLabel: "Arilla",
  navItems: [],
  navAriaLabel: "Ana gezinme",
  accountHref: "/hesap",
  accountLabel: "Hesabım",
  loginHref: "/giris",
  loginLabel: "Giriş yap",
  variant: "chat" as const,
};

async function header(extra: Record<string, unknown> = {}) {
  const { HomeHeader, LibraryMenu, HeaderPillButton, ShareIcon } = await import("@arilla/ui");
  return renderToStaticMarkup(
    createElement(HomeHeader, {
      ...base,
      chatHeaderAction: createElement(HeaderPillButton, {
        "aria-label": "Paylaş",
        label: "Paylaş",
        icon: createElement(ShareIcon),
      }),
      libraryControl: createElement(LibraryMenu, {
        copy: LIBRARY_COPY,
        consentHref: "/hesap",
        onRemove: async () => {},
        onClear: async () => {},
        triggerStyle: "text",
      }),
      ...extra,
    }),
  );
}

describe("sohbet başlığı eylemleri", () => {
  it("sıra: paylaş, yeni arama, Kütüphane, profil", async () => {
    const html = await header();
    const share = html.indexOf('aria-label="Paylaş"');
    const search = html.indexOf("Yeni arama");
    const library = html.indexOf(">Kütüphane<");
    const avatar = html.lastIndexOf('aria-label="Hesabım"');
    expect(share).toBeGreaterThan(-1);
    expect(search).toBeGreaterThan(share);
    expect(library).toBeGreaterThan(search);
    expect(avatar).toBeGreaterThan(library);
  });

  it("Kütüphane tetikleyicisi ikonsuz metin ve aşağı ok taşır; kütüphane yuvası site yuvasına çizilmez", async () => {
    const html = await header();
    expect(html).not.toContain("lucide");
    const trigger = html.slice(html.indexOf("<button", html.indexOf("chatActions")));
    expect(html).toContain('aria-haspopup="dialog"');
    expect(trigger).toContain("m6 9 6 6 6-6"); // ChevronDown
    expect(html).not.toContain("librarySlot");
  });

  it("paylaş eylemi verilmezse hiçbir şey çizilmez", async () => {
    const html = await header({ chatHeaderAction: undefined });
    expect(html).not.toContain('aria-label="Paylaş"');
  });

  it("site varyantı sohbet eylemlerini çizmez", async () => {
    const html = await header({ variant: "site" });
    expect(html).not.toContain("chatActions");
    expect(html).toContain("librarySlot");
  });
});

describe("Kütüphane sayfalama yığını", () => {
  it("ilk sayfada önceki yok; sonraki imleç yığına eklenir ve geri alınır", async () => {
    const { initialPager, pagerCursor, pagerLabel, pagerNext, pagerPage, pagerPrev } = await import(
      "@arilla/ui"
    );
    const first = initialPager();
    expect(pagerPage(first)).toBe(1);
    expect(pagerCursor(first)).toBeNull();
    expect(pagerPrev(first)).toBeNull();
    expect(pagerNext(first, null)).toBeNull();
    const second = pagerNext(first, "c2");
    expect(second).not.toBeNull();
    if (!second) return;
    expect(pagerPage(second)).toBe(2);
    expect(pagerCursor(second)).toBe("c2");
    expect(pagerLabel(second, true)).toBe("2+");
    expect(pagerLabel(second, false)).toBe("2");
    expect(pagerPrev(second)).toEqual(first);
  });
});
