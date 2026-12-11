/** Yanlış model/varyant regresyonu; başlıklar katalogdan alınmış gerçek ürün adlarıdır. */
import { describe, expect, it } from "vitest";
import { isResearchProduct, rankResearchProducts } from "./research-match.ts";

const REJECT: [string, string][] = [
  [
    "Samsung Galaxy S24",
    "3Pcs Tempered Glass Screen Protector for Samsung Galaxy S26 S25 S24 S23 FE S23 S21 Ultra",
  ],
  [
    "Samsung Galaxy S24",
    "For Samsung Galaxy S26 S25 S24 Ultra Case Electroplated Plain Leather Soft Silicone Back Case",
  ],
  [
    "Samsung Galaxy S24",
    "5000mAh EB-BS928ABY Replacement Battery for Samsung Galaxy S24 Ultra with Repair Tools Kit",
  ],
  ["Samsung Galaxy S24", "Samsung Galaxy S24 FE 128 GB Siyah"],
  ["Samsung Galaxy S24", "Samsung Galaxy S24 Ultra 256 GB Titanyum Gri"],
  ["Apple iPhone 15", "Wire Accessories Apple Iphone 15 Cable Adapter for P2PRO,T2PRO,T2S"],
  ["Apple iPhone 15", "Apple iPhone 15 Pro 128 GB Mavi Titanyum"],
  [
    "Apple iPhone 15 Pro Max",
    "Apple 20 Watt Hızlı Şarj Aleti iPhone 15 Pro Max İçin USB-C Uyumlu Ev Şarj Adaptörü",
  ],
  [
    "Dyson V15",
    "Telescopic Metal Extension Wand Straight Tube Replacement Part Compatible with Dyson V7 V8 V10 V11 V12 V15",
  ],
  [
    "Dyson V15",
    "Pet Hair Cleaning Brush Vacuum Cleaner For Dyson V7 V8 V10 V11 V12 V15 Vacuum Cleaner Tool",
  ],
  [
    "Dyson V12",
    "Suitable for Dyson Vacuum Cleaner Accessories Consumables V7V8V10V11V12V15 Filter Brush Head",
  ],
  [
    "Philips HD9650",
    "For Philips HD9200 HD9252 HD9255 Air Fryer Basket, Airfryer Cooking Basket Replacement Spare Parts",
  ],
  [
    "Philips HD9650",
    "Philips Airfryer Xxl HD9650/90 Avance Collection 7.3 Lt 2225 W Sıcak Hava Fritözü+MUTFAK TARTISI HEDİYE",
  ],
  [
    "Philips HD9650",
    "Philips Avance Collection HD9650/90 Xxl Airfryer 7.3 Lt + Airfryer Uyumlu Aksesuar Xxl Izgara Teli",
  ],
  ["La Roche-Posay Anthelios", "La Roche-Posay Anthelios Uvmune Fluid Güneş Kremi 50 ml x 2"],
  [
    "La Roche-Posay Anthelios",
    "La Roche-Posay Akne Karşıtı Güneş Korumalı Cilt Bakım Seti: Effaclar Tonik 200ml & Anthelios Uvmune Fluid 15ml",
  ],
  ["Dior Sauvage", "Dior Sauvage Eau Forte men Parfum Spray (Alcohol Free) 100ml"],
  // Canlı testte (11 Aralık 2026) V15 diye gösterilen yedek parçalar.
  [
    "Dyson V15",
    "Nuevo Cabezal Cepillo Rodillo Suave LECKL para Aspiradora Dyson V7 V8 V10 V11 V15 con Luz Verde Polvo Alfombras Pieza Repuest",
  ],
  ["Dyson V15", "Dyson V15s Detect Submarine™, V15 Detect™ Ve V11™ Kablosuz Süpürge Toz Haznesi"],
  // Başka diller ve başka ürün aileleri.
  ["Dyson V12", "Escova de Reposição para Aspirador Dyson V12"],
  ["Dyson V12", "Brosse de rechange Dyson V12 Detect Slim"],
  ["Dyson V12", "Ersatzbürste für Dyson V12"],
  ["Dyson V12", "Насадка щетка для пылесоса Dyson V12"],
  ["Sony WH-1000XM5", "Funda de silicona para auriculares Sony WH-1000XM5"],
  ["Philips HD9650", "Cesta de repuesto HD9650 Freidora de Aire"],
  ["Roborock S8", "Roborock S8 için Yan Fırça ve Filtre Seti"],
];

const ACCEPT: [string, string][] = [
  // Gerçek ürünler: "kablosuz", "şarj edilebilir" ve kapasite bilgisi aksesuar demek değildir.
  ["Dyson V15", "Dyson V15 Detect™ Absolute Kablosuz Süpürge"],
  ["Dyson V15", "Dyson V15 Detect™ Absolute Kablosuz Süpürge EOL"],
  ["Dyson V12", "Dyson V12 Detect Slim™ Absolute Kablosuz Süpürge (Sarı/Nikel)"],
  [
    "Dyson V12",
    "Dyson V12 Detect Slim Şarj Edilebilir Dikey Süpürge 0,35 L Toz Haznesi Kapasiteli",
  ],
  ["Sony WH-1000XM5", "Sony WH-1000XM5 Kablosuz Gürültü Engelleyici Kulaklık Siyah"],
  ["Samsung Galaxy S24", "Samsung Galaxy S24 8 GB 128 GB 5G Akıllı Telefon Siyah"],
  ["Samsung Galaxy S24", "Samsung Galaxy S24 128 GB Oniks Siyah"],
  ["Apple iPhone 15", "Apple iPhone 15 128 GB Pembe"],
  ["Philips HD9650", "Philips HD9650/90 Premium Airfryer Xxl Sıcak Hava Fritözü Siyah"],
  [
    "La Roche-Posay Anthelios",
    "La Roche Posay Anthelios Oil Control Fluid Spf 50+ Güneş Kremi 50 ml",
  ],
  [
    "Dior Sauvage",
    "Christian Dior Sauvage Edt 100 ml Erkek Parfüm Odunsu Koku Tüm Cilt Tipleri İçin Uygun",
  ],
];

describe("araştırma-katalog eşleşmesi", () => {
  it.each(REJECT)("%s için gösterilmez: %s", (entity, title) => {
    expect(isResearchProduct(entity, { title })).toBe(false);
  });

  it.each(ACCEPT)("%s için gösterilir: %s", (entity, title) => {
    expect(isResearchProduct(entity, { title })).toBe(true);
  });

  it("aksesuar sorulunca aksesuar gösterilebilir", () => {
    const title = "Samsung Galaxy S24 Kılıf Siyah";
    expect(isResearchProduct("Samsung Galaxy S24", { title })).toBe(false);
    expect(isResearchProduct("Samsung Galaxy S24 kılıf", { title })).toBe(true);
  });

  it("yenilenmiş ürün etiketlenir ve sona kalır", () => {
    const ranked = rankResearchProducts(
      "Apple iPhone 15",
      [{ title: "Apple iPhone 15 128 GB Yenilenmiş" }, { title: "Apple iPhone 15 128 GB Pembe" }],
      2,
    );
    expect(ranked.map((r) => r.condition)).toEqual([null, "Yenilenmiş"]);
  });
});
