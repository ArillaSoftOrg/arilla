import { describe, expect, it } from "vitest";

import { BUILTIN_RULE_SNAPSHOT as S } from "./builtin.ts";
import { titleOutcome } from "./classify.ts";
import { planQuery } from "./plan.ts";

/** Karar 0295: cihaz adi urun turu degil, uyumluluk hedefidir. */
function outcome(query: string, title: string): string {
  return titleOutcome(title, planQuery(query, S), S);
}

describe("device name in an accessory title", () => {
  it.each([
    "Taşınabilir Portatif Aksiyon Kamera Telefon Yükseklik Yön Ayarlı Mini Tripod 28cm Siyah",
    "INS Style Fruit Bracket for IPhone 13/14/15/16 Soft Silicone",
    "Mobile phone bag, men's waist bag, belt hanging bag, shoulder bag, crossbody bag, leisure bag",
    "Apple iPhone 15 Serisi ile Uyumlu Tripod Selfie Çubuğu",
    "Aluminum Desk Stand for Smartphone and Tablet",
    "Taşınabilir Portatif Aksiyon Kamera Telefon Yükseklik Yön Ayarlı Mini Tripod 28 cm Siyah",
    "Araç İçi Telefon Askısı Vantuzlu Stand Siyah",
  ])("is not a main product for a phone query: %s", (title) => {
    expect(outcome("telefon", title)).not.toBe("main");
  });

  it.each([
    "Philips E2101P Tuşlu Cep Telefonu",
    "Apple iPhone 15 128 GB Siyah",
    "Samsung Galaxy S24 Ultra 256 GB Cep Telefonu + Kılıf Hediyeli",
    "Apple iPhone 15 Pro Max 256GB Mavi Titanyum Kutu İçeriği Şarj Kablosu",
    "Casper VIA X45 256GB 8GB Ram Android Cep Telefonu",
    "Tuşlu Telefon 4.5G Uyumlu Çift Kamera",
    "Telefon Kamerasız Asker Telefonu",
  ])("keeps a real phone: %s", (title) => {
    expect(outcome("telefon", title)).toBe("main");
  });

  it("keeps the box-contents exception narrow", () => {
    expect(outcome("iphone", "iPhone Kutu İçinden Çıkan Orijinal Şarj Kablosu")).not.toBe("main");
  });

  it("returns accessories when they are asked for", () => {
    expect(outcome("telefon tripodu", "Aksiyon Kamera Telefon Ayarlı Mini Tripod 28cm Siyah")).toBe(
      "main",
    );
    expect(outcome("iphone 15 kılıfı", "Apple iPhone 15 Uyumlu Silikon Kılıf")).toBe("main");
    expect(outcome("laptop soğutucu", "Dizüstü Bilgisayar Soğutucu Stand RGB")).toBe("main");
  });
});

describe("compatibility target without a class word", () => {
  it.each([
    "For Apple Magsafe Magnetic Phone Selfie Mirror Phone Back Camera Wide Angle Video Magnet",
    "For Apple iPhone 17 16 15 14 Full Body Wrap Decal Skin 3D Plain Color Rear Protective Film",
    "ACEFAST Smart Tag GPS Location Tracker Support For Apple Find My For iPhone 16 15 Portable",
    "100/10Pcs Metal Eject Sim Card Tray Open Pin Needle Key Tool for Universal Phone for Apple",
  ])("is not a main product for a device query: %s", (title) => {
    expect(outcome("iphone 15 serisi", title)).not.toBe("main");
  });

  it.each([
    "3-in-1 Magnetic Wireless Charging Station: Compatible with iPhone 15/14/13, for Apple Watch",
    "Compatible with Apple iPhone 18/17/16/15 Back Magnetic Carbon Fiber Sheet",
  ])("reads 'compatible with <device>' as a target: %s", (title) => {
    expect(outcome("iphone 15 serisi", title)).not.toBe("main");
  });

  it("still cuts box contents after 'with'", () => {
    expect(outcome("iphone", "Apple iPhone 15 128GB with Charging Cable")).toBe("main");
  });

  it("keeps the requested accessory", () => {
    expect(outcome("telefon tripodu", "Universal Tripod for iPhone and Android Phone")).toBe(
      "main",
    );
    expect(outcome("iphone 15 kılıfı", "Silicone Case for iPhone 15")).toBe("main");
  });
});
