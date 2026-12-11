import { describe, expect, it } from "vitest";
import { cleanProductTitle, displayTitleMap, toDisplayTitle } from "./display-title.ts";

describe("toDisplayTitle", () => {
  it("laptop başlığını model kodunu koruyarak sadeleştirir", () => {
    expect(
      toDisplayTitle(
        "HP Omen 16-AP0002NT Ryzen AI 9 365 32GB 1TB SSD 8GB RTX5070 16 WQXGA Gaming Laptop",
      ),
    ).toBe("HP Omen 16-AP0002NT Ryzen AI 9 365 RTX 5070");
  });

  it("kısa başlığa dokunmaz, bellek ve boyut gibi varyant bilgisini korur", () => {
    expect(toDisplayTitle("Apple iPhone 15 128GB Siyah")).toBe("Apple iPhone 15 128GB Siyah");
    expect(toDisplayTitle("Nivea Soft Nemlendirici Krem 200 ml")).toBe(
      "Nivea Soft Nemlendirici Krem 200ml",
    );
  });

  it("pazarlama kalıplarını ve emojiyi temizler", () => {
    expect(toDisplayTitle("🔥 Philips HD9200 Airfryer Ücretsiz Kargo (Hızlı Teslimat)")).toBe(
      "Philips HD9200 Airfryer",
    );
  });

  it("BÜYÜK HARFLİ başlığı Türkçe kurallarla düzeltir, belirsiz ı/i sözcüğüne dokunmaz", () => {
    expect(cleanProductTitle("ERKEK ÇOCUK İNCE KAPÜŞONLU SWEATSHIRT 12 YAŞ")).toBe(
      "Erkek Çocuk İnce Kapüşonlu SWEATSHIRT 12 YAŞ",
    );
  });

  it("tekrarlanan jetonu atar", () => {
    expect(toDisplayTitle("HP HP Pavilion 15")).toBe("HP Pavilion 15");
  });

  it("markayı başlıkta yoksa öne ekler, genel marka değerini yok sayar", () => {
    expect(toDisplayTitle("Airfryer HD9200", "Philips")).toBe("Philips Airfryer HD9200");
    expect(toDisplayTitle("Airfryer HD9200", "Diğer")).toBe("Airfryer HD9200");
    expect(toDisplayTitle("Philips Airfryer HD9200", "philips")).toBe("Philips Airfryer HD9200");
  });

  it("temizlik başlığı boşaltıyorsa ham başlığa döner", () => {
    expect(toDisplayTitle("Ücretsiz Kargo")).toBe("Ücretsiz Kargo");
  });

  it("tek satır bütçesini aşan ama düşürülecek özelliği olmayan başlığı bozmaz", () => {
    const long =
      "Bosch Serie 6 Çift Kapılı No Frost Buzdolabı Inox Görünümlü Geniş Hacimli Enerji Sınıfı";
    expect(toDisplayTitle(long)).toBe(long);
  });
});

describe("displayTitleMap", () => {
  it("yalnız bellek farkıyla ayrışan farklı ürünleri aynı başlığa indirgemez", () => {
    const base = "Samsung Galaxy S24 Ultra 5G Akıllı Cep Telefonu Titanyum Gri Çift Hatlı";
    const map = displayTitleMap([
      { productId: 1, title: `${base} 256GB` },
      { productId: 2, title: `${base} 512GB` },
    ]);
    expect(map.get(1)).not.toBe(map.get(2));
    expect(map.get(1)).toContain("256GB");
    expect(map.get(2)).toContain("512GB");
  });

  it("çakışma yoksa kısa başlığı kullanır", () => {
    const map = displayTitleMap([
      {
        productId: 1,
        title: "HP Omen 16-AP0002NT Ryzen AI 9 365 32GB 1TB SSD 8GB RTX5070 16 WQXGA Gaming Laptop",
      },
      { productId: 2, title: "Apple iPhone 15 128GB" },
    ]);
    expect(map.get(1)).toBe("HP Omen 16-AP0002NT Ryzen AI 9 365 RTX 5070");
    expect(map.get(2)).toBe("Apple iPhone 15 128GB");
  });
});
