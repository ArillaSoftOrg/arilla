import { describe, expect, it } from "vitest";
import { parseOpening, validateOpening, withOpening } from "./opening.ts";

const said = { userTexts: ["3000 TL altında siyah kaban arıyorum"] };
const ok = (text: string, evidence = said) => validateOpening(text, evidence) !== null;

describe("validateOpening", () => {
  it("kullanıcının bütçesi ve ölçütü tekrar edilebilir (yazım biçimi fark etmez)", () => {
    expect(ok("3000 TL bütçene uygun siyah kaban seçeneklerini senin için araştırıyorum.")).toBe(
      true,
    );
    expect(ok("3.000 TL bütçene uygun siyah kaban seçeneklerini senin için araştırıyorum.")).toBe(
      true,
    );
    expect(ok("3 bin TL bütçene uygun siyah kaban seçeneklerini senin için araştırıyorum.")).toBe(
      true,
    );
    expect(
      ok("2500 TL sınırına uygun siyah kaban seçeneklerini senin için araştırıyorum.", {
        ...said,
        numbers: [2500],
      } as typeof said),
    ).toBe(true);
  });

  it.each([
    ["uydurma tutar", "2000 TL bütçene uygun siyah kaban seçeneklerini senin için araştırıyorum."],
    ["sonuç iddiası", "Senin için 3000 TL altında birçok siyah kaban buldum bile."],
    ["listeleme sözü", "3000 TL altındaki siyah kaban modellerini senin için hemen listeliyorum."],
    ["bulunurluk", "3000 TL altında siyah kaban için güzel seçenekler var gibi görünüyor."],
    ["kaynak", "3000 TL altında siyah kaban için internette detaylı bir arama yapıyorum."],
    ["uydurma marka", "3000 TL altında siyah kaban için Mango modellerine yakından bakıyorum."],
    ["soru", "3000 TL altında siyah bir kaban için hangi kesimi istersin?"],
    [
      "iki cümle",
      "Siyah kaban harika seçim. Bütçene uygun olanları şimdi senin için araştırıyorum.",
    ],
    ["kısa", "Siyah kaban araştırıyorum."],
    [
      "istenmemiş karşılaştırma",
      "3000 TL altındaki siyah kaban modellerini senin için dikkatle karşılaştırıyorum.",
    ],
    ["ucuz", "Bütçeni yormayacak ucuz ve siyah bir kaban için araştırmaya başlıyorum."],
  ])("%s reddedilir", (_name, text) => {
    expect(ok(text)).toBe(false);
  });

  it("kullanıcının kendi sözü (ucuz, marka) tekrar edilebilir", () => {
    const evidence = { userTexts: ["ucuz bir Nike ayakkabı bakıyorum"] };
    expect(ok("Senin için ucuz ve rahat bir Nike ayakkabı araştırmaya başlıyorum.", evidence)).toBe(
      true,
    );
  });
});

describe("şema ve ayrıştırma", () => {
  it("alan eklenir, zorunlu olur; metin dışı değer yok sayılır", () => {
    const schema = withOpening({ required: ["action"], properties: { action: {} } });
    expect(schema.required).toEqual(["action", "opening"]);
    expect(parseOpening({ opening: null })).toBeUndefined();
    expect(parseOpening({ opening: "  a   b " })).toBe("a b");
  });
});
