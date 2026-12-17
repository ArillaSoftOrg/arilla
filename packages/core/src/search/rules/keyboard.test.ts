import { describe, expect, it } from "vitest";
import { BUILTIN_RULE_SNAPSHOT as S } from "./builtin.ts";
import { titleOutcome } from "./classify.ts";
import { planQuery } from "./plan.ts";

const outcome = (query: string, title: string) => titleOutcome(title, planQuery(query, S), S);

describe("klavye turu (karar 0313)", () => {
  it("klavye sorgusunun bas turu klavyedir", () => {
    expect(planQuery("klavye", S).headType).toBe("keyboard");
    expect(planQuery("mekanik klavye", S).headType).toBe("keyboard");
    expect(planQuery("gaming keyboard", S).headType).toBe("keyboard");
  });

  it("baska cihaz turu varsa klavye bas tur olmaz (onceki davranis korunur)", () => {
    expect(planQuery("ipad klavye", S).headType).toBe("tablet");
    expect(planQuery("laptop klavye", S).headType).toBe("laptop");
    expect(planQuery("tablet klavye", S).headType).toBe("tablet");
  });

  it.each([
    "Logitech K120 Kablolu Klavye Türkçe Q USB Siyah",
    "Redragon K552 Kumara Mekanik Gaming Klavye RGB",
    "Wireless Bluetooth Keyboard Slim Rechargeable Multi-Device",
    "Mechanical Gaming Keyboard RGB Backlit 87 Keys Blue Switch",
    "Logitech MK270 Kablosuz Klavye Mouse Seti",
    "Mini Wireless Keyboard with Touchpad for Smart TV",
    "Bilgisayar Klavyesi Q Türkçe USB",
  ])("gercek klavye geriletilmez: %s", (title) => {
    expect(outcome("klavye", title)).toBe("main");
  });

  // Ilk uc baslik gercek katalogdan (etiketli katalog, AliExpress); hepsi baslikta "keyboard" tasir.
  it.each([
    "Magic The Gathering Arena Mouse Pad Gamer RGB Deskmat Keyboard Mat Gaming Laptops LED Mousepad Desk Protector",
    "RU/Russian USA US Backlit Keyboard For Acer Nitro 5 AN515-56 AN515-57 Gaming Laptop Keyboards Red Light",
    "MECHANIC Nova 1 Portable Electric Duster for Mobile Phone Motherboard PCB Chip Keyboard Lens Cleaning",
    "Aluminum Alloy Lifting Keyboard Elbow Support Arm Rest Ergonomic",
    "Keyboard Wrist Rest Memory Foam Gel Support Pad",
    "Mechanical Keyboard Keycaps PBT 104 Keys Cherry Profile",
    "Keyboard Cover Silicone Protector Skin for Macbook Pro",
    "Mouse Pad Keyboard Mat Anime Büyük Boy Kaymaz",
    "Cute Mini Calculator with Mechanical Keyboard Switch Fidget",
    "Laptop Klavyesi Asus X550 Notebook Klavye Türkçe Q",
  ])("klavye olmayan urun geriler: %s", (title) => {
    expect(outcome("klavye", title)).toBe("demote");
  });

  // 17 Ara 2026, canli sohbet "klavye -> Ofis ve Yazi": uretimde gorulen gercek basliklar.
  it.each([
    "Playmat Lotus Kamigawa with Zones X Vaporwave Glitch Koi Pond Mousepad Gamer Office Accessory Keyboard Mat Desk Mat",
    "Kailh Ice Cream Magnetic Linear Switch for Mechanical Keyboard - Suitable for Gaming And Office Use",
    "GATERON Magnetic Jade Emerald Switch, Tactile, Freely setting pre-travel, Hall Sensor Effect for Magnetic Keyboard Gaming Office",
    "Circuit Drawing Conductive Ink Pen DIY Circuit Pen Circuit Draw Instantly Tool Remote Keyboard Circuit Board Repair Tool",
    "New A Clip-on Desktop Extension Board No Punching with Drawers Keyboard Bracket Office Desktop Expansion Board",
    "Multifunctional Desktop Extension Board Movable Keyboard Tray Laptop Stand for Office Workstation Desk Add-on",
    "Keyboard Mouse Heated Desk Pad Waterproof Overheat Protection Mat For Computer Office Typing Game Homework Korean Plug",
    "Alfamaks Dell Insprion 15R N5110 M5110 Klavye Tuş Takımı",
    "Lume 100 Adet Mavi Switch (Blue Switch) - Mekanik Klavye Yedek Tuş Takımı",
    "Lenovo Ideacentre Aıo 27IRH9 Intel Core I5 13420H 16GB Ddr5 512GB SSD Kablosuz Klavye Beyaz All In One Bilgisayar",
    "Acer nitro V 15 ANV15-52 Intel Core I5 13420H 24GB 1TB SSD RTX 5050 W11 Pro 15.6 165Hz Taşınabilir Bilgisayar + Klavye Mause Çanta",
    "Dell XPS 14 9440 Ultra 7 155H LPDDR5 WIN11 PRO Notebook Almanca Klavye",
    "arestech intel i3 3220 3.30GHz Klavye + Mouse + Wifi Alıcılı 19 Monitör Ofis Bilgisayarı",
    "Genel Markalar Piyano Org Klavye tuşları için takılabilir isimlik",
    "Genel Markalar Klump Nw/sng Org Sehpası Klavye Sehpası Org Standı Klavye Standı",
    "Arkhelais USB Çoklayıcı Type-C 4 Port USB 3.0 Hub Klavye Mouse Flash Bellek Harici Disk Uyumlu",
    "MultiZone 61 Tuşlu Elektronik Işıklı Dijital Çocuk Piyanosu Mikrofonlu Başlangıç Için Keyboard Demolu",
  ])("uretimde gorulen klavye olmayan urun geriler: %s", (title) => {
    expect(outcome("klavye", title)).toBe("demote");
  });

  it.each([
    "6-Key Multi-Functional Editing Keyboard Suitable for Office Design, Game Media, and Industrial Control Production Line Operation",
    "87 keys high value side engraving wired mechanical keyboard game e-sports office girl green axis tea axis red axis",
    "22-Key Bluetooth Numeric Keypad Wireless Ultra-thin Silent Rechargeable Financial Accounting Computer Office Battery Keyboard",
    "Industrial Design Soft Silicone Flexible Keyboard 103 Keys Foldable USB Keyboard Waterproof Dustproof Wired Keyboard Office Use",
    "APAYADO LDK-VR6 Wired Gaming Keyboard, for Gaming & Office, USB Compatible with Laptops & Desktops",
    "Aydınlatmalı Metal Kasa Q Gaming Rgb Mouse Klavye Set C-58",
  ])("uretimde gorulen gercek klavye geriletilmez: %s", (title) => {
    expect(outcome("klavye", title)).toBe("main");
  });

  it("bilgisayar ozelligi sozleri sorguyu aksesuar kipine cevirmez", () => {
    for (const q of [
      "laptop 16gb ssd",
      "intel core i5 laptop",
      "ryzen 5 laptop",
      "gaming laptop",
      "ssd",
    ]) {
      expect(planQuery(q, S).mode).toBe("main");
    }
  });

  it("istenen aksesuar sinifi kendi sorgusunda geriletilmez", () => {
    // "klavye kilifi" kilif ister: kilif ana urundur, mouse pad hala geriler.
    expect(outcome("klavye kilifi", "Keyboard Cover Silicone Protector Skin for Macbook Pro")).toBe(
      "main",
    );
  });
});
