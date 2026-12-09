import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
}));

import { toRecentProducts } from "./home-recent-products.ts";
import { HomeSearchComposer } from "./home-search-composer-client.tsx";

const TITLE = "Alışverişe devam et";
const at = new Date("2026-03-01T10:00:00.000Z");

const deck = {
  productId: 11,
  slug: "deck-erkek-antasit-sneaker",
  title: "Deck Erkek Antasit Sneaker",
  primaryImageUrl: "https://img.example/deck.jpg",
  minPrice: 299800,
  offerCount: 1,
  viewedAt: at,
};
const nike = {
  ...deck,
  productId: 12,
  slug: "nike-air-force",
  title: "Nike Air Force 1",
  viewedAt: at,
};

function render() {
  return renderToStaticMarkup(createElement(HomeSearchComposer, {}));
}

describe("toRecentProducts", () => {
  it("sırayı korur; /urun/{slug} ve ürün kimliği hesaptaki geçmişle aynı", () => {
    const out = toRecentProducts([nike, deck]);
    expect(out.map((p) => p.productId)).toEqual([12, 11]);
    expect(out[1]).toMatchObject({ href: "/urun/deck-erkek-antasit-sneaker", minPrice: 299800 });
  });
});

describe("ana sayfa arama sahnesi", () => {
  it("ortak sahne Parfum ile baslar ve kategoriye ait onerileri sunar", () => {
    const html = render();
    expect(html).toContain('data-home-category="parfum"');
    expect(html).toContain("/görsel/optimized/parfum-");
    for (const label of ["Kalıcı odunsu parfüm", "Günlük ferah koku", "Sonbahar parfümü"]) {
      expect(html).toContain(label);
    }
  });

  it("kategori onerileri basliksiz, kisa etiketlerle arama formuna baglanir", () => {
    const html = render();
    expect(html).not.toContain("Bir fikirle başla");
    expect(html).not.toContain("Nereden başlamalı");
    expect(html.indexOf('aria-label="Parfüm için örnek aramalar"')).toBeLessThan(
      html.indexOf("</form>"),
    );
  });

  it("yardim CTA'si arama formunun disinda kalir", () => {
    const html = renderToStaticMarkup(
      createElement(HomeSearchComposer, {
        afterSearch: createElement("a", { href: "/nasil-calisir" }, "Nasıl çalıştığını gör"),
      }),
    );
    expect(html.indexOf('href="/nasil-calisir"')).toBeGreaterThan(html.indexOf("</form>"));
  });

  it("son bakilan urun seridi ve 'Alışverişe devam et' basligi cizilmez; arama chip'i yok", () => {
    const html = render();
    expect(html).not.toContain(TITLE);
    expect(html).not.toContain("<ul");
    expect(html).not.toContain("/ara?q=");
  });

  it("eski sabit örnek kartlar yok", () => {
    const html = render();
    for (const demo of ["Beyaz sneaker", "Çalışma koltuğu", "Popüler arama", "Trend fikir"]) {
      expect(html).not.toContain(demo);
    }
  });
});

describe("ana sayfa fotograf aksiyonu", () => {
  it("misafire gorunur etiket sunar, giris kapisini korur ve ikinci fixed kutu cizmez", () => {
    const html = renderToStaticMarkup(
      createElement(HomeSearchComposer, { imageEntryAvailable: true }),
    );
    expect(html).toContain('data-photo-label="">Fotoğraf yükle</span>');
    expect(html).not.toContain('type="file"');
    expect(html).not.toContain('aria-label="Fotoğraf eklemek için ana arama kutusuna git"');
  });

  it("fotograf acikken gorunur etiket ve mevcut dosya secimi birlikte kalir", () => {
    const html = renderToStaticMarkup(
      createElement(HomeSearchComposer, { imageEntryAvailable: true, imageChat: true }),
    );
    expect(html).toContain('data-photo-label="">Fotoğraf yükle</span>');
    expect(html).toContain('type="file"');
  });

  it("ozellik kapaliyken fotograf akisini kendiliginden acmaz", () => {
    const html = render();
    expect(html).not.toContain('data-photo-label="">Fotoğraf yükle</span>');
    expect(html).not.toContain('type="file"');
  });
});
