import { describe, expect, it } from "vitest";
import { BUILTIN_RULE_SNAPSHOT as S } from "./builtin.ts";
import { titleOutcome } from "./classify.ts";
import { planQuery } from "./plan.ts";

const outcome = (query: string, title: string) => titleOutcome(title, planQuery(query, S), S);

describe("gözlük türü: kılıf, kutu ve bakım ürünleri gözlük değildir", () => {
  it.each([
    "gözlük",
    "güneş gözlüğü",
    "erkek güneş gözlüğü",
    "numaralı gözlük",
    "sunglasses",
    "aviator sunglasses",
    "eyeglasses",
  ])("sorgunun baş türü gözlüktür ve ana arama kipindedir: %s", (query) => {
    const plan = planQuery(query, S);
    expect(plan.headType).toBe("eyewear");
    expect(plan.mode).toBe("main");
  });

  it("bardak 'glasses' olsa da gözlük türü sayılmaz", () => {
    expect(planQuery("water glasses", S).headType).not.toBe("eyewear");
    expect(planQuery("bardak", S).headType).not.toBe("eyewear");
  });

  it.each([
    "Ray-Ban RB3025 Aviator Erkek Güneş Gözlüğü",
    "Langdon Siyah Unisex Güneş Gözlüğü",
    "Polarized Men Sunglasses UV400 Square Frame",
    "Oliver Peoples 523 Red Lens Sunglasses With Box",
    "Erkek Güneş Gözlüğü Kutulu Hediye Seti",
  ])("gerçek gözlük geriletilmez: %s", (title) => {
    expect(outcome("güneş gözlüğü", title)).toBe("main");
  });

  // Başlıklar canlı sohbet testinden (1 Ocak 2027, "Gözlükten başlayalım" ardından arama) ve katalog sözcüklerinden.
  it.each([
    "Tylers and Snowis Merch Glasses Case for Girl Boy Convenient Zipper Sunglasses Storage Box Anti-Pressure Eyewear Container",
    "Güneş Gözlüğü Kılıfı Fermuarlı Sert Taşıma Kutusu",
    "Gözlük Kutusu Katlanabilir Taşıma Çantası",
    "Gözlük Temizleme Bezi Mikrofiber 10 Adet",
    "Gözlük Zinciri Metal Ip Askı Boyun Askısı",
    "Eyeglass Chain Lanyard Mask Holder Strap Cord",
    "Glasses Cleaning Cloth Microfiber Lens Cloth",
    "Sunglasses Nose Pads Silicone Replacement",
    "Glasses Pouch Soft Storage Bag",
  ])("gözlük sorgusunda gözlük olmayan ürün ana ürün sayılmaz: %s", (title) => {
    expect(outcome("güneş gözlüğü", title)).not.toBe("main");
  });

  it("kullanıcı aksesuarı istiyorsa sorgu aksesuar kipindedir ve kural uygulanmaz", () => {
    for (const query of ["gözlük kılıfı", "güneş gözlüğü kutusu", "gözlük zinciri"]) {
      const plan = planQuery(query, S);
      expect(plan.mode, query).toBe("accessory");
    }
    expect(outcome("gözlük kılıfı", "Güneş Gözlüğü Kılıfı Fermuarlı Sert Taşıma Kutusu")).toBe(
      "main",
    );
  });
});
