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
    "Leobog Hi75 Keyboard Slotted Positioning Plate FR4 Customized Black Core Immersion Gold Mechanical Keyboard",
    "Keyboard plate for kbdfans TOFU60 2.0 compatible Aluminum ( for pcb screw in stabs)",
    "Keyboard Switch Board for Venom60HE 6.25U 7U Profile PCB Carbon Fiber Aluminum Steel FR4 Positioning Board",
    "Mechanical Keyboard Switch Grease GPL205GD0 XHT-BDZ Stablizer Lubrication Lubed AULA F75 Ajazz Ak820 Pro",
    "Zoom75 Keyboard Custom Sound Foam Set Poron Plate Foam 3.6mm IXPE Pad and PET Sheets 0.1mm Improve Feedback",
    "Customized Keyboard Ribbon Made68 Keyboard Decoration White Lace Wooting Ace Madcatz Magnetic Axis",
    "Keebox Keyboard Switches Container Storage Box 3 Pcs PC Polycarbonate Switches Box For Mechanical Keyboard",
    "Q1 PRO Keyboard Sound Pack Switch Pad Poron Film 6 pcs per Pack for mechanical keyboard",
    "Computer Keyboard Clicker Physical Automatic Random Clicking Game Aid Anti-Dropout 0.1s-999min",
    "RU US keyboard for Asus X54 X54B X73B X54C X54L X54X X54XI X54XB X54H X55A X55C X55U X55X X55 X55VD",
    "New Backlit keyboard For HP ENVY 17-CG 17-CGxxxx series 17-CG0019NR 17-CG1029NR 17-CG0010CA",
    "Notespare Acer Uyumlu 5742-373G32MNKK, 5742G-353G32MNCC, 5742G-372G25MNCC Klavye Tr Siyah",
    "Istanaz Ticaret Kabak Kemane Desenli Klavye Fiksli Metal Burgulu",
    "Driverless HID Keyboard Mouse Module CH9329 CH340 UART TTL Serial To USB Dual Male Connecting Wire",
    "Light Up Keyboard Key Relief Stress 4Switch Clicky Sound Stress RGB Button Toy for Anxiety Office Desk",
    "Mechanical Keyboard Key Line Separation Module Typec Kai Ku Mini Cool Flame Gun C87 Modified Micro",
    "HIFI Keyboard Sound Dampening Pad 3.5mm Genuine Leather Texture Shock Absorbing Mat for Mechanical",
    "60% Mechanical Keyboard Weld PCB Compatoble most 60 Layouts RGB under the down QMK VIAL",
    "Hebrew Keyboard Tear-Off Film Keyboard Sticker Desktop Laptop Key Sticker Single Film Universal",
    "Mechanical Keyboard Cherrys MX Switching Tester Smooth Chamfering Design Tester",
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
    "K808 Mini Keyboard 13 Key Macro Programmable Fully Hot Swappable Mechanical Switch 7 Color RGB Light Gaming",
    "L3/L4 Wired Keyboard And Mouse Set, Punk Style Silent And Anti Spill Mechanical Touch Keyboard And Mouse",
    "87 TKL Keyboard NCR80 Bluetooth 5.0 PCB Soldering or Hotswap Wired / Wireless Models VIAL Remap",
    "Computer Keyboard 78 Key Mute Ultra Thin Wired Mini USB Interface Desktop Computer Small Language Keyboard",
    "Wireless Keyboard 78 Keys Foldable Home Office School Work Notebook Laptop PC Computer Screen Plate Key Board",
    "2.4G Wireless Keyboard With 7-color Backlight Touchpad Mouse And Flashligt- Portable Applicable- Perfect",
    "F3KE USB Keyboard Thin Quiet Small Size 104 Keys Mini Multimedia USB Keyboard For Computer",
    "Silent keyboard girls office pink high-value wireless computer mechanical feel mouse set digital keyboard",
    "Mechanical Keyboard and Mouse Set Wired 61 Key Switch Double Color Combo teclado gamer keyboards 60%",
    "Full-Size USB Keyboard for Office Work Featuring Standard Layout and Reliable Performance for Extended Use",
    "LDK K2 Wired Keyboard USB 104 Keys Full Size Office Keyboard QWERTY Layout Numeric Keypad Plug and Play",
    "Mechanical Keyboard 61 Keys Blue Switch Gaming Keyboard Type C Wired Power Multi Colorful Lighting",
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
