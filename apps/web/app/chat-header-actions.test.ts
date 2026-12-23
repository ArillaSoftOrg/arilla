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

describe("Kütüphane paneli (karar 0285)", () => {
  it("kapalıyken yalnız düğme çizilir; sekme, temizle ve çarpı kalmadı", async () => {
    const html = await header();
    expect(html).toContain("Kütüphane");
    for (const gone of ["Sohbetler", "Ürünler", "Tümünü temizle", "Kütüphaneyi kapat"]) {
      expect(html).not.toContain(gone);
    }
  });

  it("kategori etiketleri istenen sırada ve Türkçe", async () => {
    const { LIBRARY_CATEGORY_KEYS } = await import("@arilla/ui");
    expect(LIBRARY_CATEGORY_KEYS.map((key) => LIBRARY_COPY.categories[key])).toEqual([
      "Tümü",
      "Moda",
      "Elektronik",
      "Mobilya",
      "Parfüm",
      "Ev ve Yaşam",
      "Diğer",
    ]);
  });
});
