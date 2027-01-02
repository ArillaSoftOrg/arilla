import { describe, expect, it } from "vitest";
import {
  countryLabel,
  deviceLabel,
  formatForeignPrices,
  formatKurus,
  formatMinor,
  pageName,
} from "./format.ts";

describe("formatMinor (karar 0113/0127)", () => {
  it("TRY kuruş TL olarak yazılır", () => {
    expect(formatMinor(129990, "TRY")).toBe(formatKurus(129990));
  });

  it("USD cent TL'ye çevrilmez ve TL gibi yazılmaz", () => {
    expect(formatMinor(1999, "USD")).toBe("19,99 USD");
    expect(formatMinor(123456700, "USD")).toBe("1.234.567,00 USD");
    expect(formatMinor(1999, "USD")).not.toContain("TL");
  });

  it("fiyat yoksa tire", () => {
    expect(formatMinor(null, "USD")).toBe("—");
  });

  it("para birimi başına en düşük yurt dışı fiyatlar", () => {
    expect(
      formatForeignPrices([
        { currency: "EUR", minPrice: 999 },
        { currency: "USD", minPrice: 1999 },
      ]),
    ).toBe("9,99 EUR · 19,99 USD");
    expect(formatForeignPrices([])).toBe("—");
  });
});

describe("okunur sayfa ve ülke adları (karar 0421)", () => {
  it("Umami ve GA4 cihaz kodları Türkçeleşir", () => {
    expect(deviceLabel("laptop")).toBe("Dizüstü");
    expect(deviceLabel("mobile")).toBe("Mobil");
  });

  it("bilinen yol adlandırılır, bilinmeyen yol olduğu gibi kalır", () => {
    expect(pageName("/kesfet")).toBe("Keşfet");
    expect(pageName("/urun/ornek-urun-adi")).toBe("Ürün sayfası");
    expect(pageName("/indirim-radari")).toBeNull();
  });

  it("ISO kodu ve İngilizce ülke adı Türkçeleşir, tanınmayan değer aynen kalır", () => {
    expect(countryLabel("TR")).toBe("Türkiye");
    expect(countryLabel("Germany")).toBe("Almanya");
    expect(countryLabel("Turkey")).toBe("Türkiye");
    expect(countryLabel("Diğer")).toBe("Diğer");
    expect(countryLabel("(belirsiz)")).toBe("(belirsiz)");
  });
});
