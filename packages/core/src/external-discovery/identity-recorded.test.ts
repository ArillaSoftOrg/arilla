/**
 * Kayıtlı canlı örnek (30 Aralık 2026, sohbet "Logitech MX Anywhere 3 mouse"): katalogdaki 29 ürünün TAMAMI aksesuar ya da
 * uyumlu parçaydı, fare yoktu; gölge kayıt yine de `exact: 8, identity.found: true` dedi ve otomatik Shopping engellendi.
 * Kök neden (karar 0357, canlı bulgu 2): model birimi bitişik aranmıyor ve "for ..." uyumluluk işareti modelden önce
 * gelince başlık aksesuar sayılmıyordu. Başlıklar canlı sayfadan birebir alınmıştır (alıcı verisi yok).
 */
import { describe, expect, it } from "vitest";
import { decideExternalDiscovery } from "./decide.ts";
import { assessIdentity, deriveWantedIdentity, judgeItemIdentity } from "./identity.ts";

const RECORDED_CATALOG: string[] = [
  "【C】1Set Mouse Feet Glide Sticker Curve Edge Skates For Logitech MX Vertical/MX Anywhere 3 Mouse M04 21",
  "1 Set Ultrathin Mouse Anti Slip Grip Sticker For Logitech MX Anywhere 3 3S Mice Non-Slip Anti Sweat Tape",
  "1/3/5pcs New Authentic Original Kailh SMD Blue Dot Mini Micro Switch Anywhere MX Logitech M905 G903 G900 G603 G502 GPW Side Key",
  "10Pc Mouse Button Switch For Logitech G600 G602 M720 M545 M525 M650 M750 M705 MX Master 3 ANYWHERE3 Mouse Side Keys Micro Switch",
  "2 Set Mouse Feet Glide Sticker Curve Edge Skates For-Logitech MX Vertical/MX Anywhere 3 Mouse",
  "3.7V 450mAh Mouse Battery for Logitech MX Master 2,Master 3,Master 2s,ERGO,Master 3S,Anywhere 3/3S,MR0083 M905, G502 X +TOOL",
  "500mAh 652535 MX Ergo Battery For Logitech Anywhere 2 2S 3 Master Mouse Batteries Fast Shipping",
  "533-000120 Battery For Logitech MX Master 2S MX Anywhere 2 For Logitech Anywhere 2S ,MX Ergo MX Master 3 + Tools",
  "A41Z-RGB Mouse Magnetic Charge Dock For Logitech G PRO X SUPERLIGHT 2 MX Master 3S 3 Anywhere VGN VXE R1 Max AJAZZ AJ199",
  "AHB572535PJT=533-000120 Battery For Logitech MX Master 2S MX Anywhere 2 For Logitech Anywhere 2S ,MX Ergo MX Master 3 + Tools",
  "Brand New Replace 533-000120 For Logitech MX Master 2/ 3/ 2S / MX Anywhere 2/ MX Anywhere 2S /MX ERGO /M-RO052 Batteries +Tools",
  "For Logitech MX Anywhere 2/2S/Anywhere 3/3S Mouse Label Portable Box Mouse Storage Bag",
  "For Logitech MX Anywhere 2S Portable Hard EVA Travel Case Waterproof Dustproof Moistureproof Mice Bag for Logitech MX Anywhere 3",
  "For Logitech MX Anywhere 2S/ MX Anywhere 3, Portable Hard EVA Travel Case Waterproof Dustproof Moistureproof Mice Bag",
  "For Logitech MX Anywhere 2S/3 Small Mouse Hard Shell EVA Travel Pouch Wireless Gaming Mouse Storage Pack EVA Storage Bag",
  "for Logitech MX Master 2 3 Master 2s ERGO Master 3S Anywhere 3/3S MR0083 M905 G502 X 3.7V 500mAh Mouse Battery",
  "Geekria Keyboard Case for Logitech MX Keys Mini Advanced Wireless Illuminated Keyboard and Anywhere 3 Compact Mouse Combo Case",
  "Hard Shell EVA Travel Mouse Bag Shell Cover Shockproof Organizer For Logitech MX Anywhere 2S/3 Small Mouse EVA Storage Bag",
  "High Quality 3M Mouse Feet Mice Skates for Logitech MX Anywhere 3 3S Wireless Mouse - Thickness 0.7mm",
  "Keyboard,Mouse Battery For Logitech:533-000120,000121,AHB303450,MX Master 2 2S 3 3S,M-RO052,MR0083,M905,MX Anywhere 3,MX ERGO",
  "Keyboard,Mouse Battery For Logitech:533-000120,533-000121,533-000170,AHB303450,AHB572535P JT-04,MX Master,MX Anywhere 2,Master 3",
  "KIPNO 3.7V 600mAh Mouse Battery L/N: 1412 for Logitech MX Master MX Anywhere 2 MX Master 2 3 MX Anywhere 3S MR0083 G502 X",
  "Logitech AHB572535P JT-04 533-000120 Battery Compatible with MX Master 2S MX Anywhere 2 MX Ergo And MX Master 3 Mouse Battery",
  "New 500mAh 533-000121 652535 Battery For Logitech MX Anywhere2 Anywhere2S Anywhere3 Master 2 Master 2s Master 3 MX Ergo +tools",
  "Portable Hard EVA Travel Case For Logitech MX Anywhere 2S Small Mouse Bag Anywhere 3 Portable Storage Case",
  "Portable Hard EVA Travel Case for Logitech MX Anywhere 2S Waterproof Dustproof Moistureproof Mice Bag for Logitech MX Anywhere 3",
  "RGB Mouse Magnetic Charge Dock for Logitech G PRO X SUPERLIGHT 2 MX Master 3S 3 Anywhere VGN VXE R1 Max AJAZZ AJ199 Attack Shark",
  "RLSOCO Case for Logitech MX Master 4 3S 2S 3 & MX Anywhere 3S 2S 3 2 & Works With Logitech M185 M240 M317 M550 L M550 M720 M650",
  "USB-C Receiver Compatible with Logitech Bolt MX Keys Mini K860 POP Keys Mouse MX Master 3S MX Anywhere 3 Wireless Adapter",
];

const wanted = deriveWantedIdentity({
  origin: "text",
  query: "Logitech MX Anywhere 3 mouse",
  brand: "Logitech",
});
if (wanted === null) throw new Error("kimlik türemedi");
const items = RECORDED_CATALOG.map((title) => ({ title }));

describe("kayıtlı örnek: katalogda yalnız aksesuar/uyumlu parça var", () => {
  it("29 üründen hiçbiri exact değildir; kimlik bulunmuş sayılmaz", () => {
    const out = assessIdentity(wanted, items);
    expect(out.counts.total).toBe(29);
    expect(out.counts.exact).toBe(0);
    expect(out.found).toBe(false);
  });

  it("eski sekiz 'exact' pil/parça listesi artık aksesuar ya da benzerdir", () => {
    const batteries = RECORDED_CATALOG.filter((t) => /battery|batteries/i.test(t));
    expect(batteries.length).toBeGreaterThanOrEqual(8);
    for (const title of batteries) {
      expect(["accessory", "similar", "variant_conflict"]).toContain(
        judgeItemIdentity(wanted, { title }),
      );
    }
  });

  it("kimlik bulunamayınca otomatik Shopping adayı doğar (genel katalog tetiği AÇILMADAN)", () => {
    const decision = decideExternalDiscovery(
      {
        source: "text",
        need: null,
        explicitWebRequest: false,
        identity: assessIdentity(wanted, items),
        adequacy: null,
        availability: { shopping: true, grounding: false, autoQuota: true },
        guards: {
          turnAlreadyDecided: false,
          requestKeySeen: false,
          conversationCalls: 0,
          conversationCap: 5,
        },
      },
      { autoEnabled: true, groundingFallback: false, broadAuto: false },
    );
    expect(decision.trigger).toBe("identity_miss");
    expect(decision.provider).toBe("shopping");
    expect(decision.reasons).toContain("identity_missing_in_catalog");
  });
});

describe("gerçek ana ürün hâlâ exact (aşırı sıkılaştırma yok)", () => {
  it.each([
    "Logitech MX Anywhere 3 Kablosuz Mouse Grafit",
    "MX Anywhere 3 Logitech Bluetooth Mouse - Siyah",
    "Logitech 910-005988 MX Anywhere 3 Compact Performance Wireless Mouse",
  ])("%s", (title) => {
    expect(judgeItemIdentity(wanted, { title })).toBe("exact");
  });

  it("katalogda gerçek ürün varsa kimlik bulunmuş sayılır", () => {
    const out = assessIdentity(wanted, [
      ...items,
      { title: "Logitech MX Anywhere 3 Kablosuz Mouse Grafit" },
    ]);
    expect(out.counts.exact).toBe(1);
    expect(out.found).toBe(true);
  });

  it("başka model ya da liste exact olmaz", () => {
    expect(judgeItemIdentity(wanted, { title: "Logitech MX Anywhere 3S Kablosuz Mouse" })).not.toBe(
      "exact",
    );
    expect(
      judgeItemIdentity(wanted, { title: "Logitech MX Anywhere 2S Mouse, MX Master 3 Mouse Seti" }),
    ).not.toBe("exact");
  });
});

describe("aynı kural başka kategoride (kategoriye özel kod yok)", () => {
  const phone = deriveWantedIdentity({
    origin: "text",
    query: "Apple iPhone 15 telefon",
    brand: "Apple",
  });
  it("uyumluluk listesi ve 'for' kalıbı ana ürün sayılmaz", () => {
    if (phone === null) throw new Error("kimlik türemedi");
    for (const title of [
      "Silicone Cover for Apple iPhone 15 Pro Max",
      "Apple iPhone 14 iPhone 13 ile 15 uyumlu şeffaf kapak",
      "Fast Charger Compatible With Apple iPhone 15 Plus",
    ]) {
      expect(judgeItemIdentity(phone, { title })).not.toBe("exact");
    }
    expect(judgeItemIdentity(phone, { title: "Apple iPhone 15 128 GB Siyah Cep Telefonu" })).toBe(
      "exact",
    );
  });
});
