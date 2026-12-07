import { describe, expect, it } from "vitest";
import { BUILTIN_RULE_SNAPSHOT as S } from "./builtin.ts";
import { titleOutcome } from "./classify.ts";
import { planQuery } from "./plan.ts";

const outcome = (query: string, title: string) => titleOutcome(title, planQuery(query, S), S);

// Gercek prod basliklarindan (6 Ara olcumu): laptop yalniz uyumluluk hedefi ya da parcanin niteleyicisi.
const PARTS = [
  "FFC0812DE DC12V 1.8A 8CM 80*80*38MM ball bearing cooling fan Laptop heat skin",
  "5H40S20335 Laptop Cooling Fan For Lenovo Legion 5-15ACH6 5-15ITH6 82JW Notebook PC CPU GPU",
  "j 1PCS New For HP Pavilion 15-AB 15-A 17-G TPN-Q158 15-AN Laptop CPU Cooling Fan",
  "X540SA For ASUS PLACA X540SAA X540S F540S X540 Laptop Motherboard With N3150 N3700 N3710 CPU",
  "Laptop Fingerprint Power Button Reader Board For DELL For Vostro 5620 5630 5635 7620",
  "Laptop Fingerprint Reader Board For Lenovo For ThinkPad X1 Yoga 4th Gen X1 Yoga 5th Gen",
  // Bilinen sinir: "S+ 5B30Z38933 ..." gibi "+" ile baslayan baslikta asil ad "s" kalir (kutu icerigi kurali);
  // kural motoru bunu goremez, Katman 2 (cevrimdisi baslik denetimi) konusudur.
  "5B30Z38933 New Lcd Bezel Sheet Sticker IR For ThinkPad P14s Gen 3 Gen 4 Laptop",
  "Galaxy Mouse Pads Large Keyboard Mouse Desk Pad XXL Non-Slip Rubber Gaming Mouse Pad Laptop Mouse Carpet",
  "MX Anywhere 3S Logitech Fast Scroll Wheel Wireless Mouse Quiet Click Portable Computer Laptop Mice",
  "GOFATOO 2-in-1 USB 3.0 & Type-C Smart Card Reader, SD TF Micro SD Memory Card Reader for PC Laptop",
  "Laptop Docking Station USB C Hub 12 in 1 Dual Monitor",
  "Dizüstü Bilgisayar Anakart Tamiri",
];

// Ozellik sozu tasiyan GERCEK laptop basliklari: parca/cevre birimi kelimesi tek basina ozelliktir.
const REAL = [
  "Lenovo Ideapad Slim 3 16 GB 512 GB SSD Dizüstü Bilgisayar",
  'Huawei Matebook D16 I5-13420H 16GB 1tbssd 16" Fhd Freedos Dizüstü Bilgisayar',
  'CASPER Nirvana X650 i7-13620H 16GB DDR5 500GB SSD Freedos 15.6" Laptop',
  "HP Spectre x360 14 inç 2-in-1 Laptop 360 Hinge Touchscreen Fingerprint Reader Precision Touchpad",
  "Dell XPS 13 Laptop Narrow Bezel InfinityEdge Backlit Keyboard 16GB RAM 1TB SSD",
  "ASUS ROG Strix G16 Gaming Laptop Dual Fan Cooling RGB Keyboard Webcam",
  "Monster Abra A5 V19.5.1 Laptop Türkçe Klavye Işıklı 16 GB RAM",
  "Acer Aspire 5 Dizüstü Bilgisayar + Mouse + Çanta Hediyeli",
];

describe("laptop sorgusunda parça ve çevre birimi başlığı", () => {
  it.each(["dizüstü bilgisayar", "laptop"])(
    "sorgu '%s': parça başlığı ana ürün sayılmaz",
    (query) => {
      for (const title of PARTS) expect(outcome(query, title), title).not.toBe("main");
    },
  );

  it.each(["dizüstü bilgisayar", "laptop", "laptop 16gb ram", "laptop ssd 512gb"])(
    "sorgu '%s': özellik sözü taşıyan gerçek laptop geriletilmez",
    (query) => {
      for (const title of REAL) expect(outcome(query, title), title).toBe("main");
    },
  );

  it.each(["laptop soğutucu fan", "laptop anakart", "laptop mouse", "laptop docking station"])(
    "sorgu '%s': parça istenmişse ilgili başlık korunur",
    (query) => {
      const hits = PARTS.filter((t) => outcome(query, t) === "main");
      expect(hits.length, query).toBeGreaterThan(0);
    },
  );

  it("özellik sorgusu aksesuar kipine düşmez (laptop 16gb ram)", () => {
    expect(planQuery("laptop 16gb ram", S).mode).toBe("main");
    expect(planQuery("laptop ssd 512gb", S).mode).toBe("main");
  });
});
