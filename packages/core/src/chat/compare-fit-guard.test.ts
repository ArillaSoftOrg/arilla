import { describe, expect, it } from "vitest";
import { fitGuard } from "./compare-fit-guard.ts";

const g = (q: string, title: string) => fitGuard(q, { title });
const REJECT: [string, string][] = [
  ["laptop", "Classone M40 Gaming Laptop Soğutucu Notebook Standı, Mavi LED, 14-15.6"],
  ["laptop", "Laptop Cooling Stand Ergonomic Aluminum Adjustable"],
  ["laptop", "Laptop Silicone Suction Feet 4Pcs Scratch Resistant Soft Cooling Pad"],
  ["iphone 15", "Case 4U Apple iPhone 12 / 13 / 14 / 15 Serisi Deri Kılıf"],
  ["iphone 15", "Only Glass Position Mold for iPhone 15 Pro Max Mobile Phone Cover"],
  ["dyson v15", "Dyson V15 Detect Kablosuz Süpürge Için Hepa Filtre"],
  ["sony wh-1000xm5", "1200mAh Battery For Sony WH-1000XM5 Bluetooth Headphone"],
  ["sony wh-1000xm5", "Soft Sponge Earcups Designed Specifically For SONY WH-1000XM5"],
  ["macbook air m3", "Apple MacBook Air M4 16GB 256GB SSD macOS 13"],
  ["iphone 15 için 35w hızlı şarj aleti", "Apple 20 Watt Hızlı Şarj Aleti iPhone 15 Pro Max USB-C"],
  ["16 gb ram laptop", "Lenovo IdeaPad Slim 3 Intel Core i7 24 GB RAM 1TB SSD"],
  ["airpods pro 2. nesil", "Air-Pro Airpods Pro ANC TWS Kulakiçi Bluetooth Kulaklık"],
  ["lenovo ideapad slim 3 8gb 512gb", "Lenovo Ideapad Slim 3 Intel Core I7 16GB 1tb SSD 15.6"],
];
const ACCEPT: [string, string][] = [
  ["laptop", 'Lenovo Ideapad Slim 3 Ryzen 5 8GB 512GB SSD 15.6" Dizüstü Bilgisayar'],
  ["iphone 15", "Apple iPhone 15 128 GB Siyah"],
  ["laptop soğutucu", "Classone M40 Gaming Laptop Soğutucu Notebook Standı"],
  ["laptop çantası", "Simple With Handle Portable Laptop Bags Lightweight Ultra Thin"],
  ["iphone 15 kılıf", "Fibaks iPhone 13/14/15 Kılıf 360° Metal Standlı Magsafe"],
  ["airpods kılıfı", "Transparent Earphone Case for Airpods4 Airpods Pro3"],
  ["dyson v15 hepa filtre", "Dyson V15 Detect Kablosuz Süpürge Için Hepa Filtre"],
  ["macbook air m3 mü m4 mü hangisini almalıyım", "Apple MacBook Air M4 16GB 256GB SSD macOS 13"],
  [
    "macbook air m3 mü m4 mü hangisini almalıyım",
    "Apple MacBook Air M3 Çip 16GB 512GB SSD macOS 13",
  ],
  [
    "30 bin tl altı öğrenci için laptop",
    "Dell Pro 15 Essential R5-7520U 8Gb Ram 512Gb Ssd 15.6 FullHD",
  ],
  ["10000 tl altı tablet", "SAMSUNG Galaxy Tab A11 8GB/ 128GB Tablet Silver"],
  [
    "iphone 15 için 35w hızlı şarj aleti",
    "Blue Rain 35W Apple İphone 15 - 16 Pro Type-C Hızlı Şarj",
  ],
  ["16 gb ram laptop", "LENOVO IdeaPad Slim 3/Intel Core i7/16 GB RAM/512 GB SSD/15.3"],
  [
    "stanley quencher 1,18 l ile 0,89 l arasındaki fark nedir",
    "Stanley The Quencher H2.0 Flowstate Tumbler | 40 Oz (1,18 L) Siyah",
  ],
  ["lenovo ideapad slim 3 8gb 512gb", "Lenovo Ideapad Slim3 Ryzen 7 8gb 512SSD 15.3 Wuxga"],
  ["airpods pro 2. nesil", "Apple MTJV3TU/A AirPods Pro 2. Nesil Magsafe Şarj Kutusu (USB-C)"],
  ["çanta", "Kontrast Kese Bucket Kadın Omuz Çanta"],
  ["parfüm", "Zara Vibrant Leather EDP 60 ml Erkek Parfüm"],
];
describe("fit-guard v1.4.1: Turkce uyumlu soneki, karsilastirma, birim/ondalik", () => {
  it("'Uyumlu' son eki hedef konumu sayilmaz (dogru sarj aleti reddedilmez)", () => {
    expect(
      fitGuard("iphone 15 için 35w hızlı şarj aleti", {
        title: "35W (Watt) Apple Uyumlu Hızlı Şarj Adaptörü + Kablo iPhone 15",
      }),
    ).toBeNull();
    expect(
      fitGuard("iphone 15 için 35w hızlı şarj aleti", {
        title: "Teknofone iPhone 15/16/17 Serisi Uyumlu 35 Watt Hızlı Şarj Aleti",
      }),
    ).toBeNull();
  });
  it("karsilastirma sorgusunda tek taraflı model belirteci diger urune zorunlu kosul degildir", () => {
    const q = "qcy arcbuds lite mi lecoo ew308 mü hangisini almalıyım";
    expect(
      fitGuard(q, { title: "Qcy Arcbuds Lite Beyaz Enc Bluetooth 5.3 Kablosuz Kulaklık" }),
    ).toBeNull();
    expect(fitGuard(q, { title: "Lecoo EW308 Kablosuz Bluetooth 5.1 TWS" })).toBeNull();
  });
  it("ondalik ve birim: 1,18 L ile 0,89 L karismaz", () => {
    expect(
      fitGuard("stanley 1,18 l", { title: "Stanley Quencher 40 Oz (1,18 L) Siyah" }),
    ).toBeNull();
    expect(fitGuard("stanley 1,18 l", { title: "Stanley Quencher 0.89L Mavi" })).not.toBeNull();
    expect(fitGuard("stanley 0,89 l", { title: "Stanley Quencher 0.89L Mavi" })).toBeNull();
  });
});

describe("fit-guard: deterministik uygunluk (alinti dogru != urun dogru)", () => {
  for (const [q, t] of REJECT)
    it(`reddeder: "${q}" / ${t.slice(0, 40)}`, () => expect(g(q, t)).not.toBeNull());
  for (const [q, t] of ACCEPT)
    it(`kabul: "${q}" / ${t.slice(0, 40)}`, () => expect(g(q, t)).toBeNull());
});
