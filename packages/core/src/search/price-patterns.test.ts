import { describe, expect, it } from "vitest";
import { extractPricePatterns } from "./price-patterns.ts";

describe("extractPricePatterns", () => {
  it("parses 'X tl altı' as an upper bound in kurus", () => {
    const [match] = extractPricePatterns("3000 tl altı siyah ayakkabı");
    expect(match).toMatchObject({ priceMax: 300000 });
    expect(match?.priceMin).toBeUndefined();
  });

  it("parses 'X altında' without the tl unit", () => {
    const [match] = extractPricePatterns("3000 altında bir şey");
    expect(match).toMatchObject({ priceMax: 300000 });
  });

  it("parses the '-X₺' shorthand", () => {
    const [match] = extractPricePatterns("-3000₺ ayakkabı");
    expect(match).toMatchObject({ priceMax: 300000 });
  });

  it("parses 'X-Y arası' as a range", () => {
    const [match] = extractPricePatterns("2000-3000 arası ayakkabı");
    expect(match).toMatchObject({ priceMin: 200000, priceMax: 300000 });
  });

  it("returns nothing when there is no price pattern", () => {
    expect(extractPricePatterns("siyah spor ayakkabı")).toHaveLength(0);
  });

  // Üretim regresyonu (2026-12-29 canlı test): "altında" sözcüğünün "nda" kısmı ürün adında kalıyor, SerpApi'ye
  // "nda termos" gidiyordu. Eşleşme bağlaç sözcüğünü eklerinin tamamıyla tüketmelidir.
  it.each([
    ["600 tl altında termos", "600 tl altında"],
    ["600 altında termos", "600 altında"],
    ["600 tl altındaki termos", "600 tl altındaki"],
    ["termos 600 tl altına", "600 tl altına"],
    ["termos 600 tl'nin altında", "600 tl'nin altında"],
    ["termos 600₺ altı", "600₺ altı"],
  ])("'altı/altında/altındaki/altına' ekleriyle birlikte tüketilir: %s", (text, consumed) => {
    const [match] = extractPricePatterns(text);
    expect(match).toMatchObject({ priceMax: 60000 });
    expect(text.slice(match?.start, match?.end)).toBe(consumed);
  });

  it.each([
    ["3000 tl üstü ayakkabı", 300000],
    ["3000 tl üstünde ayakkabı", 300000],
    ["3000 tl üzeri ayakkabı", 300000],
    ["3000 tl üzerinde ayakkabı", 300000],
    ["3000 tl ve üzeri ayakkabı", 300000],
    ["3000 üstü ayakkabı", 300000],
  ])("'üstü/üzeri' alt sınırdır: %s", (text, kurus) => {
    const [match] = extractPricePatterns(text);
    expect(match).toMatchObject({ priceMin: kurus });
    expect(match?.priceMax).toBeUndefined();
  });

  it("'arasında' ekiyle birlikte tüketilir", () => {
    const text = "2000-3000 tl arasında ayakkabı";
    const [match] = extractPricePatterns(text);
    expect(match).toMatchObject({ priceMin: 200000, priceMax: 300000 });
    expect(text.slice(match?.start, match?.end)).toBe("2000-3000 tl arasında");
  });

  it("binlik noktalı tutarlar okunur", () => {
    expect(extractPricePatterns("1.500 tl altında")[0]).toMatchObject({ priceMax: 150000 });
    expect(extractPricePatterns("25.000 altında laptop")[0]).toMatchObject({ priceMax: 2500000 });
  });

  // Ürün adındaki sayılar fiyat değildir: altın, altılı, altlık, model numarası, ondalık, küçük birimsiz sayı.
  it.each([
    "22 altın bilezik",
    "14 altın kolye",
    "3 altılı set",
    "24 altlık",
    "4 altı köşeli masa",
    "6 altı kişilik sofra",
    "s24 altı",
    "iphone15 altı",
    "3,5 altı",
    "termos 50 altında",
    "termos 99 altı",
    "3 üstü açık araba",
    "256 gb üstü",
  ])("fiyat sayılmaz: %s", (text) => {
    expect(extractPricePatterns(text)).toHaveLength(0);
  });

  it("para birimi varsa küçük tutar da fiyattır; birimsiz tutar için alt sınır 100 TL", () => {
    expect(extractPricePatterns("termos 50 tl altında")[0]).toMatchObject({ priceMax: 5000 });
    expect(extractPricePatterns("termos 100 altında")[0]).toMatchObject({ priceMax: 10000 });
  });

  // Ürünün kendi takip önerisi metni ("31.000 TL altını göster", chat/follow-ups.ts) ve ekli biçimler okunmalı.
  it.each([
    ["31.000 tl altını göster", 3100000, "31.000 tl altını"],
    ["3000 tl altındakileri göster", 300000, "3000 tl altındakileri"],
    ["3000 tl altındakiler", 300000, "3000 tl altındakiler"],
  ])("takip cümlesi ekleri tüketilir: %s", (text, kurus, consumed) => {
    const [match] = extractPricePatterns(text);
    expect(match).toMatchObject({ priceMax: kurus });
    expect(text.slice(match?.start, match?.end)).toBe(consumed);
  });

  it("'üstündekiler/üzerindekileri' alt sınırdır", () => {
    expect(extractPricePatterns("3000 tl üstündekileri göster")[0]).toMatchObject({
      priceMin: 300000,
    });
    expect(extractPricePatterns("3000 tl üzerindekiler")[0]).toMatchObject({ priceMin: 300000 });
  });

  it("'altını' birimsiz fiyat değildir (altın olabilir)", () => {
    expect(extractPricePatterns("100 altını")).toHaveLength(0);
    expect(extractPricePatterns("22 altını")).toHaveLength(0);
  });
});
