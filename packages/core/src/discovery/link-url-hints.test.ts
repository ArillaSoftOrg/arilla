import { describe, expect, it } from "vitest";
import { linkUrlHints } from "./link-url-hints.ts";
import { splitVariants } from "./link-variants.ts";

describe("linkUrlHints", () => {
  it("Trendyol: ilan kimliği ve marka + ad", () => {
    expect(linkUrlHints("https://www.trendyol.com/doga/kuru-dut-1-kg-p-100241391")).toEqual({
      listing: { domain: "trendyol.com", listingId: "100241391" },
      title: "doga kuru dut 1 kg",
    });
  });
  it("Hepsiburada: -pm- ve -p- kodu", () => {
    const hints = linkUrlHints("https://www.hepsiburada.com/sudocrem-bebek-kremi-pm-ailecev4007");
    expect(hints.listing).toEqual({ domain: "hepsiburada.com", listingId: "ailecev4007" });
    expect(hints.title).toBe("sudocrem bebek kremi");
    expect(
      linkUrlHints("https://www.hepsiburada.com/bir-urun-adi-p-HBV00000ABC").listing?.listingId,
    ).toBe("HBV00000ABC");
  });
  it("Amazon: ASIN ve dp öncesindeki ad; adsız dp yalnız kimlik verir", () => {
    const hints = linkUrlHints(
      "https://www.amazon.com.tr/Logitech-M185-Kablosuz-Mouse/dp/B0118K7K4O",
    );
    expect(hints.listing?.listingId).toBe("B0118K7K4O");
    expect(hints.title).toBe("Logitech M185 Kablosuz Mouse");
    expect(linkUrlHints("https://www.amazon.com.tr/dp/B0118K7K4O").title).toBeNull();
  });
  it("adı olmayan ya da bozuk adres ipucu üretmez", () => {
    expect(linkUrlHints("https://ty.gl/abc123")).toEqual({ listing: null, title: null });
    expect(linkUrlHints("bozuk")).toEqual({ listing: null, title: null });
  });
});

describe("splitVariants", () => {
  const split = (source: string, title: string) =>
    splitVariants(source, [{ title }]).variants.length === 1;

  it("aynı modelin farklı kapasitesi ya da rengi seçenektir", () => {
    expect(split("Apple iPhone 15 128 GB Siyah", "Apple iPhone 15 256 GB Siyah")).toBe(true);
    expect(split("Logitech M185 Kablosuz Mouse Mavi", "Logitech M185 Kablosuz Mouse Gri")).toBe(
      true,
    );
  });
  it("farklı gramaj seçenektir; ortak gramajlı set değildir", () => {
    const source = "Sudocrem Bebek Bakım Kremi 125 gr Hassas Ciltler";
    expect(split(source, "Sudocrem Bebek Bakım Kremi 250 gr Hassas Ciltler")).toBe(true);
    expect(split(source, "Sudocrem Bebek Bakım Kremi 400 gr ve 125 gr Hassas")).toBe(false);
  });
  it("farklı model, seri ya da aynı seçenek seçenek sayılmaz", () => {
    expect(split("Apple iPhone 15 128 GB", "Apple iPhone 15 Pro 256 GB")).toBe(false);
    expect(split("Apple iPhone 15 128 GB", "Apple iPhone 14 256 GB")).toBe(false);
    expect(split("Apple iPhone 15 128 GB Siyah", "Apple iPhone 15 128 GB Siyah")).toBe(false);
    expect(split("Apple iPhone 15 128 GB", "Apple iPhone 15 Kılıf Mavi")).toBe(false);
  });
});
