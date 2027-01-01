import { describe, expect, it } from "vitest";
import { buildTaxonomy, typeProfile } from "../type-fit.ts";
import type { QueryFilters } from "../types.ts";
import { buildRequirement, type Candidate, contradictsColor, judge } from "./relevance.ts";

const taxonomy = buildTaxonomy(
  [
    { path: "moda", name: "Moda" },
    { path: "moda/kazak", name: "Kazak" },
    { path: "moda/elbise", name: "Elbise" },
    { path: "moda/bere", name: "Bere" },
    { path: "moda/sapka", name: "Şapka" },
    { path: "kitap", name: "Kitap" },
    { path: "kitap/roman", name: "Roman" },
    { path: "elektronik", name: "Elektronik" },
    { path: "elektronik/kulaklik", name: "Kulaklık" },
    { path: "elektronik/stand", name: "Stand" },
    { path: "mobilya", name: "Mobilya" },
    { path: "mobilya/masa", name: "Masa" },
    { path: "mobilya/sandalye", name: "Sandalye" },
    { path: "kozmetik", name: "Kozmetik" },
    { path: "kozmetik/ruj", name: "Ruj" },
    { path: "kozmetik/firca", name: "Fırça" },
    { path: "mutfak", name: "Mutfak" },
    { path: "mutfak/termos", name: "Termos" },
    { path: "evcil", name: "Evcil Hayvan" },
    { path: "evcil/kedi-mamasi", name: "Kedi Maması" },
    { path: "bebek", name: "Bebek" },
    { path: "bebek/mama", name: "Mama" },
    { path: "elektronik/telefon-tutucu", name: "Telefon Tutucu" },
    { path: "elektronik/torba", name: "Torba" },
    { path: "elektronik/robot-supurge", name: "Robot Süpürge" },
  ],
  [],
);

function requirement(text: string, filters: QueryFilters = {}) {
  const profile = typeProfile({ text }, taxonomy);
  return buildRequirement({ text, filters }, profile ? { profile, taxonomy } : null);
}

const item = (
  title: string,
  categoryPath: string | null = null,
  extra: Partial<Candidate> = {},
): Candidate => ({ title, categoryPath, brandName: null, price: null, ...extra });

const verdict = (query: string, candidate: Candidate, filters?: QueryFilters) =>
  judge(requirement(query, filters), candidate).verdict;

describe("tur", () => {
  it.each([
    ["kırmızı kazak", "Kırmızı Roman", "kitap/roman"],
    ["kırmızı kazak", "Kırmızı Kazak Örgü Bere", null],
    ["kırmızı kazak", "Kırmızı Kazak Örgü Bere", "moda/bere"],
    ["kırmızı kazak", "Kırmızı Kazak Elbise", "moda/elbise"],
    ["kırmızı kazak", "Kırmızı Kazak Elbise", null],
    ["kırmızı kazak", "Kazak Kızı Şapka", null],
    ["kulaklık", "Ahşap Kulaklık Standı", null],
    ["masa", "Masa Sandalye", "mobilya/sandalye"],
    ["ruj", "Ruj Fırçası", null],
    ["kırmızı kazak", "Kazak Elbise Kırmızı M", null],
    ["robot süpürge", "Robot Süpürge Torbası", null],
  ])("'%s' icin '%s' (%s) elenir", (query, title, path) => {
    expect(verdict(query, item(title, path))).toBe("wrong");
  });

  it.each([
    ["kırmızı kazak", "Kırmızı Triko Kazak", "moda/kazak"],
    ["kırmızı kazak", "Kırmızı Elbise Üstü Kazak", null],
    // Baslik turu adlandiriyorsa baska ailedeki kategori tek basina elemez.
    ["kırmızı kazak", "Kırmızı Kazak", "kitap/roman"],
    // Kategori aranan turu dogruluyorsa bas isim kurali uygulanmaz.
    ["kulaklık", "Bluetooth Kulaklık Stand", "elektronik/kulaklik"],
    // Set: aranan tur paketin icinde.
    ["kırmızı kazak", "Kırmızı Kazak ve Bere Takımı", null],
    ["masa", "Yemek Masa + Sandalye", null],
    // Anahtar kelime yigini: aranan turden uzaktaki son soz hukum vermez.
    ["kulaklık", "Kulaklık Bluetooth Kablosuz Uzun Pil Ömürlü Taşıma Standı", null],
    // Cok sozlu aranan ad basligin sonunda ya da basinda.
    ["kedi maması", "Somonlu Yetişkin Kedi Maması 3kg", null],
    ["kedi maması", "Pro Plan Sterilised Somonlu Kedi Maması 3kg", "evcil/kedi-mamasi"],
    ["telefon tutucu", "Telefon Tutucu Araç İçi Telefon Tutucu Stand", null],
    // Sondaki renk bas isim degildir.
    ["masa", "İkili Masa Krem", "mobilya/masa"],
  ])("'%s' icin '%s' (%s) kalir", (query, title, path) => {
    expect(verdict(query, item(title, path))).not.toBe("wrong");
  });
});

describe("renk", () => {
  it("baska renk yazan urun elenir", () => {
    expect(verdict("kırmızı kazak", item("Mavi Kazak", "moda/kazak"))).toBe("wrong");
    expect(verdict("siyah kulaklık", item("Wireless Headset White", "elektronik/kulaklik"))).toBe(
      "wrong",
    );
    expect(verdict("beyaz masa", item("Siyah Masa", "mobilya/masa"))).toBe("wrong");
  });

  it("rengi yazmayan urun bilinmeyendir, elenmez", () => {
    expect(verdict("kırmızı kazak", item("Triko Kazak", "moda/kazak"))).toBe("unknown");
  });

  it("istenen renk, ek almis hali ve cok renkli urun kalir", () => {
    expect(verdict("kırmızı kazak", item("Kırmızılı Siyah Kazak", "moda/kazak"))).toBe("fit");
    expect(verdict("kırmızı kazak", item("Red Sweater Kazak", "moda/kazak"))).toBe("fit");
    expect(verdict("kırmızı kazak", item("Mavi Renk Seçenekli Kazak", "moda/kazak"))).toBe(
      "unknown",
    );
  });

  it("ton farki baska renk sayilmaz", () => {
    expect(verdict("lacivert kazak", item("Mavi Kazak", "moda/kazak"))).toBe("fit");
  });

  it("marka adindaki renk ve urun adi olabilen sozler hukum vermez", () => {
    const branded = item("Siyah Kazak", "moda/kazak", { brandName: "Mavi" });
    expect(verdict("kırmızı kazak", branded)).toBe("unknown");
    expect(verdict("kırmızı ruj", item("Rose Gold Kutulu Ruj", "kozmetik/ruj"))).toBe("unknown");
  });

  it("dislanan renk elenir", () => {
    expect(verdict("siyah olmasın kazak", item("Siyah Kazak", "moda/kazak"))).toBe("wrong");
    expect(verdict("siyah olmasın kazak", item("Mavi Kazak", "moda/kazak"))).toBe("fit");
  });

  it.each(["olmayan", "olmadan", "renk olmayan"])("'altın %s' dislamadir", (marker) => {
    const query = `altın ${marker} küpe`;
    expect(verdict(query, item("Altın Küpe"))).toBe("wrong");
    expect(verdict(query, item("Gold Plated Earring"))).toBe("wrong");
    expect(verdict(query, item("Rose Gold Küpe"))).toBe("wrong");
    expect(verdict(query, item("Gümüş Küpe"))).toBe("fit");
  });

  it("katalog disi ilanlarda da ayni kural", () => {
    expect(contradictsColor("siyah iphone 15", "iPhone 15 128 GB Mavi")).toBe(true);
    expect(contradictsColor("siyah iphone 15", "iPhone 15 128 GB")).toBe(false);
    expect(contradictsColor("iphone 15", "iPhone 15 128 GB Mavi")).toBe(false);
  });
});

describe("butce ve dislama", () => {
  it("butce disindaki fiyat elenir", () => {
    const filters = { price_max: 60_000 };
    expect(
      verdict("termos", item("Çelik Termos", "mutfak/termos", { price: 75_000 }), filters),
    ).toBe("wrong");
    expect(
      verdict("termos", item("Çelik Termos", "mutfak/termos", { price: 50_000 }), filters),
    ).toBe("fit");
  });

  it("dislanan marka baslikta ya da markada elenir", () => {
    const filters = { brand_exclude: ["acme"] };
    expect(verdict("termos", item("Acme Çelik Termos", "mutfak/termos"), filters)).toBe("wrong");
    expect(
      verdict("termos", item("Çelik Termos", "mutfak/termos", { brandName: "ACME" }), filters),
    ).toBe("wrong");
  });
});
