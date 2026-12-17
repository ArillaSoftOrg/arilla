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

  it("istenen aksesuar sinifi kendi sorgusunda geriletilmez", () => {
    // "klavye kilifi" kilif ister: kilif ana urundur, mouse pad hala geriler.
    expect(outcome("klavye kilifi", "Keyboard Cover Silicone Protector Skin for Macbook Pro")).toBe(
      "main",
    );
  });
});
