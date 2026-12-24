import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { compareModel, modelMentions, wantedModels } from "./live-model-fit.ts";

const recorded = JSON.parse(
  readFileSync(
    new URL("./serpapi/__fixtures__/recorded-model-titles.json", import.meta.url),
    "utf8",
  ),
) as { iphone15: string[]; iphone17: string[] };

const verdicts = (query: string, titles: string[]) => {
  const wanted = wantedModels(query);
  return titles.map((title) => [title, compareModel(wanted, title)] as const);
};

describe("modelMentions: aile, nesil ve varyant", () => {
  const cases: [string, string, string | null, string][] = [
    ["Apple iPhone 15", "iphone", "15", ""],
    ["Apple iPhone 15 Pro", "iphone", "15", "pro"],
    ["Apple iPhone 15 Pro Max 256 GB", "iphone", "15", "pro max"],
    ["Apple iPhone 15 Plus", "iphone", "15", "plus"],
    ["Apple iPhone 17e", "iphone", "17", "e"],
    ["iPhone 17 Air", "iphone", "17", "air"],
    ["Apple iPhone 15 128 GB Siyah", "iphone", "15", ""],
    ["Samsung Galaxy S24 Ultra", "galaxy-s", "24", "ultra"],
    ["Samsung Galaxy S24+", "galaxy-s", "24", "plus"],
    ["Samsung Galaxy S24 FE", "galaxy-s", "24", "fe"],
    ["Samsung Galaxy A55 5G", "galaxy-a", "55", ""],
    ["Samsung Galaxy Z Flip 5", "galaxy-z-flip", "5", ""],
    ["Google Pixel 8 Pro", "pixel", "8", "pro"],
    ["Xiaomi Redmi Note 13 Pro+", "redmi-note", "13", "pro plus"],
  ];
  for (const [title, family, generation, tier] of cases) {
    it(title, () => {
      expect(modelMentions(title)[0]).toEqual({ family, generation, tier });
    });
  }
});

describe("compareModel: iPhone 15 sorgusu", () => {
  const wanted = wantedModels("iphone 15");
  it("baz model eşleşir; Pro / Plus / Pro Max aynı nesil ama ayrı varyant; 16 başka nesil", () => {
    expect(compareModel(wanted, "APPLE iPhone 15")).toBe("match");
    expect(compareModel(wanted, "Apple iPhone 15 - Pembe / 128GB")).toBe("match");
    expect(compareModel(wanted, "Apple iPhone 15 Pro")).toBe("other_tier");
    expect(compareModel(wanted, "Apple iPhone 15 Plus")).toBe("other_tier");
    expect(compareModel(wanted, "Apple iPhone 15 Pro Max")).toBe("other_tier");
    expect(compareModel(wanted, "Apple iPhone 16 Pro Max")).toBe("other_generation");
    expect(compareModel(wanted, "Apple iPhone 14")).toBe("other_generation");
  });

  it("Pro sorgusu Pro Max'i ve baz modeli eşleştirmez; Pro Max yalnız Pro Max", () => {
    const pro = wantedModels("iphone 15 pro");
    expect(compareModel(pro, "Apple iPhone 15 Pro 256 GB")).toBe("match");
    expect(compareModel(pro, "Apple iPhone 15 Pro Max")).toBe("other_tier");
    expect(compareModel(pro, "Apple iPhone 15")).toBe("other_tier");
    const proMax = wantedModels("iphone 15 pro max");
    expect(compareModel(proMax, "Apple iPhone 15 Pro Max")).toBe("match");
    expect(compareModel(proMax, "Apple iPhone 15 Pro")).toBe("other_tier");
    expect(compareModel(wantedModels("iphone 15 plus"), "Apple iPhone 15 Plus 128 GB")).toBe(
      "match",
    );
  });

  it("model söylemeyen sorgu ya da başlık kısıtlanmaz", () => {
    expect(compareModel(wantedModels("iphone"), "Apple iPhone 16")).toBe("unknown");
    expect(compareModel(wantedModels("telefon"), "Apple iPhone 16")).toBe("unknown");
    expect(compareModel(wanted, "Apple Watch Series 9")).toBe("unknown");
    expect(compareModel(wanted, "Cep telefonu kılıfı")).toBe("unknown");
    expect(compareModel(null, "Apple iPhone 16")).toBe("unknown");
  });

  it("farklı aile karışmaz: iPhone sorgusu Galaxy başlığını kısıtlamaz", () => {
    expect(compareModel(wanted, "Samsung Galaxy S24 Ultra")).toBe("unknown");
  });

  it("birden çok model: 'iphone 15 ya da iphone 16' ikisini de ister", () => {
    const both = wantedModels("iphone 15 ya da iphone 16");
    expect(compareModel(both, "Apple iPhone 15")).toBe("match");
    expect(compareModel(both, "Apple iPhone 16")).toBe("match");
    expect(compareModel(both, "Apple iPhone 17")).toBe("other_generation");
  });

  it("kılıf başlığı başka modele uyuyorsa o modelin kılıfıdır", () => {
    const w = wantedModels("iphone 15 kılıf");
    expect(compareModel(w, "iPhone 15 Pro Max Silikon Kılıf")).toBe("other_tier");
    expect(compareModel(w, "iPhone 15 Şeffaf Kılıf")).toBe("match");
    expect(compareModel(w, "iPhone 15/15 Pro uyumlu kılıf")).toBe("match");
  });

  it("Samsung Galaxy: S24 isteyene S24 Ultra, S23 ve S24 FE ana sonuç değildir", () => {
    const w = wantedModels("samsung galaxy s24");
    expect(compareModel(w, "Samsung Galaxy S24 256 GB")).toBe("match");
    expect(compareModel(w, "Samsung Galaxy S24 Ultra")).toBe("other_tier");
    expect(compareModel(w, "Samsung Galaxy S24 FE")).toBe("other_tier");
    expect(compareModel(w, "Samsung Galaxy S23")).toBe("other_generation");
  });
});

describe("kayıtlı GERÇEK yanıtlar", () => {
  it("iPhone 15 (gerçek E2E görünümü): yalnız baz 15 ana sonuç; geri kalan 6 alternatif", () => {
    const out = verdicts("iphone 15", recorded.iphone15);
    const main = out.filter(([, v]) => v === "match").map(([t]) => t);
    expect(main).toEqual(["APPLE iPhone 15", "Apple iPhone 15 - Pembe / 128GB / Çevre dostu"]);
    expect(out.filter(([, v]) => v === "other_generation").map(([t]) => t)).toEqual([
      "Apple iPhone 16 Pro Max",
    ]);
    expect(out.filter(([, v]) => v === "other_tier")).toHaveLength(5);
  });

  it("iPhone 17 (prototip kaydı, 27 ürün): 16 ve 18 nesilleri ve 17e/Pro/Pro Max ana sonuçta yok", () => {
    const out = verdicts("iphone 17", recorded.iphone17);
    for (const [title, verdict] of out) {
      if (/iphone 1[68]\b/i.test(title)) expect(verdict).toBe("other_generation");
      if (/iphone 17 (pro|plus)|iphone 17e/i.test(title)) expect(verdict).toBe("other_tier");
      if (/^apple iphone 17$/i.test(title)) expect(verdict).toBe("match");
    }
    const main = out.filter(([, v]) => v === "match");
    expect(main).toHaveLength(5);
    expect(out.some(([t, v]) => /iphone 17 pro max/i.test(t) && v === "match")).toBe(false);
  });

  it("iPhone 17 Pro Max sorgusu yalnız Pro Max'i ana sonuç yapar", () => {
    const out = verdicts("iphone 17 pro max", recorded.iphone17);
    for (const [title, verdict] of out) {
      if (/apple iphone 17 pro max$/i.test(title)) expect(verdict).toBe("match");
      if (/apple iphone 17 pro$/i.test(title)) expect(verdict).toBe("other_tier");
    }
  });
});
