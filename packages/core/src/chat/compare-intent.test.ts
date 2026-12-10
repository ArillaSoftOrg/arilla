import { describe, expect, it } from "vitest";
import { resolveComparison } from "./compare-context.ts";
import { askedCondition, parseComparison } from "./compare-intent.ts";

const resolve = (message: string, query = "", earlier: string[] = []) =>
  resolveComparison(message, { query, earlier });

describe("aynı anlamdaki ifadeler aynı karşılaştırmaya dönüşür", () => {
  it.each([
    "Samsung S24 mü S25 mi?",
    "Samsung S24 ve S25 farkı ne?",
    "Samsung S24 ile S25 arasındaki farklar",
    "Samsung S24 vs S25",
    "Samsung S24 ve S25'i karşılaştır",
    "Samsung S24 yerine S25 alınır mı?",
    "Samsung S24'ten S25'e geçmeye değer mi?",
    "Samsung S24 mi yoksa S25 mi",
    "Samsung S24 ile S25 arasında fark var mı?",
    "Samsung S24 S25 kıyasla",
    "Samsung S24 ve S25 kamera farkı nedir",
    "peki sence Samsung S24 mü S25 mi daha iyi",
  ])("%s", (message) => {
    expect(resolve(message)).toEqual(["samsung s24", "samsung s25"]);
  });

  it.each([
    "S24 vs S25",
    "S24 ve S25'i karşılaştır",
    "S24 yerine S25 alınır mı?",
    "S24'ten S25'e geçmeye değer mi?",
  ])("marka yazılmadan: %s", (message) => {
    expect(resolve(message)).toEqual(["s24", "s25"]);
    expect(resolve(message, "Samsung S24 S25")).toEqual(["samsung s24", "samsung s25"]);
  });

  it.each([
    ["MacBook Air M4 ve M5 arasındaki fark nedir?", ["macbook air m4", "macbook air m5"]],
    ["iPhone 15 mi 16 mı?", ["iphone 15", "iphone 16"]],
    ["iphone 15 16 farkı", ["iphone 15", "iphone 16"]],
    ["MacBook Air M4 mü Pro M4 mü?", ["macbook air m4", "macbook pro m4"]],
    ["S24 ve S25 kılıfı farkı", ["s24 kılıfı", "s25 kılıfı"]],
    ["QCY ve Lecoo farkı ne", ["qcy", "lecoo"]],
    ["Stanley 1,18 L ile 0,89 L arasındaki fark nedir?", ["stanley 1,18 l", "stanley 0,89 l"]],
    ["Philips mi Cosori mi air fryer?", ["philips air fryer", "cosori air fryer"]],
  ])("%s", (message, expected) => {
    expect(resolve(message as string)).toEqual(expected);
  });
});

describe("açık koşullar korunur", () => {
  it.each([
    ["Samsung S24 ve S25 256 GB farkı", ["samsung s24 256 gb", "samsung s25 256 gb"]],
    ["256 GB S24 mü S25 mi", ["s24 256 gb", "s25 256 gb"]],
    ["iPhone 15 128 GB mi 256 GB mi", ["iphone 15 128 gb", "iphone 15 256 gb"]],
    ["S24 ve S25 farkı ne, 30 bin altı", ["s24", "s25"]],
    ["S24 ve S25 farkı ne 40.000 TL altında", ["s24", "s25"]],
    ["sıfır S24 ile S25 farkı", ["s24", "s25"]],
    ["ikinci el iPhone 15 mi 16 mı", ["iphone 15", "iphone 16"]],
    ["iPhone 15 mi S25 mi", ["iphone 15", "s25"]],
  ])("%s", (message, expected) => {
    expect(resolve(message as string)).toEqual(expected);
  });

  it("istenen ürün durumu okunur", () => {
    expect(askedCondition("sıfır S24 ile S25 farkı")).toBe("new");
    expect(askedCondition("yenilenmiş S24 mü S25 mi")).toBe("used");
    expect(askedCondition("2. el iPhone 15 mi 16 mı")).toBe("used");
    expect(askedCondition("S24 mü S25 mi")).toBeNull();
  });
});

describe("normal aramalar karşılaştırma değildir", () => {
  it.each([
    "Samsung S24 ve S25 uyumlu telefon kılıfı",
    "iPhone 15 ve 16 için şarj aleti",
    "S24 veya S25 kılıfı arıyorum",
    "S24 ile S25 için ortak ekran koruyucu",
    "renk fark etmez S24 veya S25",
    "farklı renklerde S24 ve S25 kılıfı",
    "iphone yerine samsung öner",
    "Samsung S25",
    "S25 almaya değer mi?",
    "kablosuz mu kulaklık",
    "stokta var mı yok mu?",
    "su geçirir mi? ses kesiyor mu?",
    "bunlardan ilki mi ikincisi mi",
    "Bu ürünlerin farkları neler, hangisi daha uygun?",
    "Farkları açıkla",
    "fiyatları karşılaştır",
    "ilk ikisini karşılaştır",
    "30.000 TL altı laptop",
    "çanta ile cüzdan",
  ])("%s", (message) => {
    expect(resolve(message, "Samsung S24", ["Samsung S24"])).toBeNull();
  });
});

describe("takip mesajı: eş model sohbetten", () => {
  it.each([
    ["Peki S25 ile farkı ne?", "Samsung S24", ["samsung s24", "samsung s25"]],
    ["Peki S25 ile farkı ne?", "Samsung S24 256 GB fiyatı", ["samsung s24 256 gb", "samsung s25"]],
    ["Peki S25 ile farkı ne?", "Samsung S24 mü S25 mi?", ["samsung s24", "samsung s25"]],
    ["S25'e geçmeye değer mi?", "Samsung S24", ["samsung s24", "samsung s25"]],
    ["16 ile farkı ne", "iPhone 15", ["iphone 15", "iphone 16"]],
  ])("%s (önce: %s)", (message, previous, expected) => {
    expect(resolve(message as string, "", [previous as string])).toEqual(expected);
  });

  it("model taşımayan ara mesaj atlanır", () => {
    expect(resolve("S25 ile farkı ne", "", ["siyah olsun", "Samsung S24"])).toEqual([
      "samsung s24",
      "samsung s25",
    ]);
  });

  it("eş belirsizse tahmin edilmez: yalnız söylenen model döner", () => {
    expect(resolve("S26 ile farkı ne", "", ["Samsung S24 mü S25 mi?"])).toEqual(["samsung s26"]);
    expect(resolve("S25 ile farkı ne", "Samsung S25", [])).toEqual(["samsung s25"]);
  });

  it.each([
    ["Peki S25 ile farkı ne?", ["30 bin altı telefon"]],
    ["Peki S25 ile farkı ne?", ["5G destekli telefon"]],
    ["Peki S25 ile farkı ne?", ["2 kişilik yatak"]],
    ["Peki S25 ile farkı ne?", ["iPhone 15"]],
    ["Peki S25 ile farkı ne?", ["Samsung S24 kılıfı"]],
    ["16 ile farkı ne", ["4 kapılı dolap"]],
    ["Peki S26 ile farkı ne?", ["Peki S25 ile farkı ne?", "Samsung S24"]],
  ])("uygun eş yoksa sorulur: %s (önce: %j)", (message, earlier) => {
    expect(resolve(message as string, "", earlier as string[])).toHaveLength(1);
  });

  it("aynı takip sorusu tekrarlanınca eş değişmez", () => {
    expect(resolve("S25 ile farkı ne", "", ["Peki S25 ile farkı ne?", "Samsung S24"])).toEqual([
      "samsung s24",
      "samsung s25",
    ]);
  });

  it("mesaj düzeyinde ayrıştırma bağlama bakmaz", () => {
    expect(parseComparison("Peki S25 ile farkı ne?")).toEqual(["s25"]);
  });
});
