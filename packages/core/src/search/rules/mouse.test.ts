import { describe, expect, it } from "vitest";
import { BUILTIN_RULE_SNAPSHOT as S } from "./builtin.ts";
import { titleOutcome } from "./classify.ts";
import { planQuery } from "./plan.ts";

const outcome = (query: string, title: string) => titleOutcome(title, planQuery(query, S), S);

describe("mouse turu (karar 0314)", () => {
  it("mouse sorgusunun bas turu mouse'tur ve ana arama kipindedir", () => {
    const plan = planQuery("mouse", S);
    expect(plan.headType).toBe("mouse");
    expect(plan.mode).toBe("main");
  });

  it("tur kelimesi sinif ifadesinin icindeyse tur sayilmaz (mouse pad, klavye kilifi)", () => {
    expect(planQuery("mouse pad", S).headType).not.toBe("mouse");
    expect(planQuery("mousepad", S).headType).not.toBe("mouse");
    expect(planQuery("klavye kilifi", S).headType).not.toBe("keyboard");
    expect(planQuery("keyboard cover", S).headType).not.toBe("keyboard");
  });

  it("baska cihaz turu varsa mouse bas tur olmaz", () => {
    expect(planQuery("laptop mouse", S).headType).toBe("laptop");
    expect(planQuery("tablet mouse", S).headType).toBe("tablet");
  });

  it.each([
    "Logitech M185 Kablosuz Mouse Gri",
    "Logitech MX Master 3S Wireless Mouse Performance",
    "Rapoo M10 Kablolu Optik Mouse Siyah",
    "Gaming Mouse RGB 7200 DPI Wired Ergonomic",
    "Wireless Mouse 2.4G Silent Click Rechargeable Bluetooth Mouse",
    "Logitech MK270 Kablosuz Klavye Mouse Seti",
  ])("gercek mouse geriletilmez: %s", (title) => {
    expect(outcome("mouse", title)).toBe("main");
  });

  // Basliklar uretimden (17 Ara 2026 arama tanisi, "mouse" sorgusunun ilk 20 sonucu).
  it.each([
    "Lenovo Ideacentre Aıo 27IRH9 Intel Core I5 13420H 16GB Ddr5 512GB SSD Intel UHD Graphics Freedos",
    "Huawei Matebook D16 2024 Intel Core I5 12450H 8gb 512GB SSD Freedos 16 IPS",
    "LENOVO LOQ AMD Ryzen 7 170 16GB (DDR5-4800) 512GB SSD RTX 3050 6GB GDDR6",
    "Asus Vivobook 15, Core 5-120U, 8GB RAM, 512GB SSD, 15.6 Windows 11+Office",
    "Buffer Buffer® 2li Evcil Hayvan Eğitim Sevimli Elastik Kedi Fare Yakalama Interaktif Sesli",
    "4 Adet Renkli Öten Mini Fare Kedi ve Evcil Hayvan Oyuncağı | 4'lü Öten Fare Oyuncak",
    "Mouse Pad Gaming XXL Large Desk Mat Non-Slip",
    "Mouse Feet Skates Replacement for Logitech G502 Glide Pads",
    "Mouse Grip Tape Anti-slip Sweat Absorbing Sticker",
  ])("mouse olmayan urun geriler: %s", (title) => {
    expect(outcome("mouse", title)).toBe("demote");
  });

  it("istenen sinif kendi sorgusunda geriletilmez", () => {
    expect(outcome("mouse pad", "Mouse Pad Gaming XXL Large Desk Mat Non-Slip")).toBe("main");
  });
});
