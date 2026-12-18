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
    "LOGITECH M220 SLIENT CHARCOAL NANO MOUSE 910-004878",
    "LOGITECH G305 GAMING MOUSE WR 910-005283",
    "Gaming Mouse Honeycomb Style Wired and RGB Backlit 7 Programmable Buttons One-Click Desktop",
    "Wired Mouse 7 Programmable Buttons 7200DPI Adjustable RGB Light 68g Lightweight Ergonomic",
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
    "Mouse Anti-Slip Tape For Razer Deathadder V2 X Hyperspeed Elastics Refined Side Grips Sweat",
    "H29 Mouse Mover Rechargeable Mouse Jiggler with RGB Light Timer Quiet Automatic Mouse Movement",
    "Mickey Mouse Ears Headband Snow White Bows Headband Birthday Party Christmas Halloween",
    "Cute Mouse Ear Sun Hat Both Men Women Fashion Cartoon Hairband Outdoor Travel Sun Pro",
    "Mouse Heat-Resistant Glass 600ML Teapot With Tea Infuser 2 180ML Tea Cups Set",
    "Crazy Mouse Rat Fink PVC Figure Collection Model Toy Doll Brinquedos",
    "Generic Fare ve Sıçan Öldürücü Pasta 100 g",
    "Arkhelais USB Çoklayıcı Type-C 4 Port USB 3.0 Hub Klavye Mouse Flash Bellek",
    "Mouse Base For Apple Magic Mouse 2 Charging Base Ergonomic for MAGSAFE Wireless Charging",
    "New Mouse Switch Button Board Upper Motherboard Key Board for Logitech G700 G700S",
  ])("mouse olmayan urun geriler: %s", (title) => {
    expect(outcome("mouse", title)).toBe("demote");
  });

  it("istenen sinif kendi sorgusunda geriletilmez", () => {
    expect(outcome("mouse pad", "Mouse Pad Gaming XXL Large Desk Mat Non-Slip")).toBe("main");
  });
});
