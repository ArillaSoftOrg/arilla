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
  it("sabit baslik ve sade yer tutucuyla baslar; kategori gorseli ve secicisi yok", () => {
    const html = render();
    expect(html).toMatch(/<h1[^>]*id="anasayfa-baslik"[^>]*>Bugün ne arıyorsun\?<\/h1>/);
    expect(html).toContain('placeholder="Ne aradığını anlat veya bağlantı yapıştır…"');
    expect(html).not.toContain("data-home-category");
    expect(html).not.toContain("/görsel/");
    expect(html).not.toContain("<picture");
    expect(html).not.toContain('aria-haspopup="listbox"');
  });

  it("kutuda hazir oneri etiketi ve ayirici fieldset yok; baslik formdan once", () => {
    const html = render();
    expect(html).not.toContain("örnek aramalar");
    expect(html).not.toContain("<fieldset");
    for (const label of ["Kalıcı odunsu parfüm", "Günlük ferah koku", "Sonbahar parfümü"]) {
      expect(html).not.toContain(label);
    }
    expect(html.indexOf('id="anasayfa-baslik"')).toBeLessThan(html.indexOf("<form"));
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
    // Tek liste yetenek göstergeleridir; son bakılan ürün şeridi (ürün kartı listesi) yok.
    expect(html.match(/<ul\b/g)).toHaveLength(1);
    expect(html).toMatch(/<ul[^>]*aria-label="ManiCepte ile yapabileceklerin"/);
    expect(html).not.toContain('href="/urun/');
    expect(html).not.toContain("/ara?q=");
  });

  it("eski sabit örnek kartlar yok", () => {
    const html = render();
    for (const demo of ["Beyaz sneaker", "Çalışma koltuğu", "Popüler arama", "Trend fikir"]) {
      expect(html).not.toContain(demo);
    }
  });
});

describe("ana sayfa deger onerisi ve yetenek gostergeleri", () => {
  it("basligin altinda aciklama, kutunun altinda uc bilgi amacli gosterge vardir", () => {
    const html = render();
    expect(html).toContain("Yapay zekâ destekli alışveriş asistanın.");
    expect(html.indexOf('id="anasayfa-baslik"')).toBeLessThan(
      html.indexOf("Yapay zekâ destekli alışveriş asistanın."),
    );
    const list = html.slice(
      html.indexOf('aria-label="ManiCepte ile yapabileceklerin"'),
      html.indexOf("</ul>"),
    );
    expect(html.indexOf("</form>")).toBeLessThan(
      html.indexOf('aria-label="ManiCepte ile yapabileceklerin"'),
    );
    for (const label of ["Ürün keşfet", "Karşılaştır", "Alternatiflerini bul"]) {
      expect(list).toContain(label);
    }
    expect(list.match(/<li\b/g)).toHaveLength(3);
    // Yalnizca bilgi: dugme, baglanti ya da odak alan oge yok; ikonlar dekoratif.
    expect(list).not.toMatch(/<(button|a)\b|tabindex/);
    expect(list.match(/aria-hidden="true"/g)?.length).toBeGreaterThanOrEqual(3);
  });
});

describe("ana sayfa baglanti aksiyonu", () => {
  it("baglanti dugmesi gorsel ve gonder dugmesinden once, erisilebilir adiyla cizilir", () => {
    const html = renderToStaticMarkup(
      createElement(HomeSearchComposer, { imageEntryAvailable: true, imageChat: true }),
    );
    const link = html.indexOf('aria-label="Ürün bağlantısı ekle"');
    expect(link).toBeGreaterThan(html.indexOf("<textarea"));
    expect(link).toBeLessThan(html.indexOf('aria-label="Görselle ara"'));
    expect(link).toBeLessThan(html.indexOf('type="submit"'));
    expect(link).toBeLessThan(html.indexOf("</form>"));
  });

  it("gorsel ozelligi kapaliyken de baglanti dugmesi kalir (link cozumleme bagimsiz)", () => {
    const html = render();
    expect(html).toContain('aria-label="Ürün bağlantısı ekle"');
    expect(html).not.toContain('type="file"');
  });
});

describe("ana sayfa fotograf aksiyonu", () => {
  it("misafire ikon dugmesi sunar (erisilebilir adiyla), giris kapisini korur, ikinci kutu cizmez", () => {
    const html = renderToStaticMarkup(
      createElement(HomeSearchComposer, { imageEntryAvailable: true }),
    );
    expect(html).toContain('aria-label="Görselle ara"');
    expect(html).not.toContain("data-photo-label");
    expect(html).not.toContain('type="file"');
    expect(html).not.toContain('aria-label="Fotoğraf eklemek için ana arama kutusuna git"');
  });

  it("fotograf acikken ikon dugmesi ve mevcut dosya secimi birlikte kalir", () => {
    const html = renderToStaticMarkup(
      createElement(HomeSearchComposer, { imageEntryAvailable: true, imageChat: true }),
    );
    expect(html).toContain('aria-label="Görselle ara"');
    expect(html).toContain('type="file"');
    // Gorsel eylemi gonder dugmesinden once, ayni satirda (sagda gorsel, sonra gonder).
    expect(html.indexOf('aria-label="Görselle ara"')).toBeLessThan(html.indexOf('type="submit"'));
  });

  it("ozellik kapaliyken fotograf akisini kendiliginden acmaz", () => {
    const html = render();
    expect(html).not.toContain('aria-label="Görselle ara"');
    expect(html).not.toContain('type="file"');
  });
});
