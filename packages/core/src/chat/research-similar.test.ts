import { describe, expect, it } from "vitest";
import { featureTerms, rankByFeatures, similarIntent } from "./research-similar.ts";

const claim = (
  entity: string,
  attribute: string,
  value: string,
  kind: "spec" | "opinion" = "spec",
) => ({
  id: `${entity}-${attribute}`,
  sourceId: "s1",
  entity,
  attribute,
  value,
  quote: value,
  kind,
});

const run = (over: Record<string, unknown> = {}) => ({
  status: "done" as const,
  texts: ["Cevap."],
  entities: ["Oliver Peoples 523"],
  constraints: {
    category: "güneş gözlüğü",
    brands: [],
    budgetMin: null,
    budgetMax: null,
    requirements: [],
  },
  report: null,
  claims: [
    claim("Oliver Peoples 523", "cam rengi", "kan kırmızısı"),
    claim("Oliver Peoples 523", "çerçeve", "gümüş renkli metal"),
    claim("Oliver Peoples 523", "form", "kare"),
    claim("Oliver Peoples 523", "ebat", "52-15-140"),
    claim("Oliver Peoples 523", "duruş", "asi ve iddialı", "opinion"),
  ],
  ...over,
});

describe("featureTerms", () => {
  it("yalnız doğrulanmış spec değerlerinden, rakamsız ve ürün adında olmayan sözcükleri alır", () => {
    const terms = featureTerms(run());
    expect(terms).toEqual(expect.arrayContaining(["kirmizisi", "gumus", "renkli", "metal"]));
    expect(terms).not.toContain("oliver");
    expect(terms.join(" ")).not.toMatch(/\d/);
    expect(terms).not.toContain("iddiali"); // görüş (opinion) özellik sayılmaz
    expect(terms).toContain("kare");
    expect(terms).not.toContain("kan"); // 4 harften kısa sözcük atılır
  });

  it("başka modelin bilgisi karışmaz", () => {
    const terms = featureTerms(run({ claims: [claim("Başka Model 1", "renk", "turuncu")] }));
    expect(terms).toEqual([]);
  });
});

describe("similarIntent", () => {
  it("türü turun kategorisinden alır; model adı ve karakter adı sorguya girmez", () => {
    const intent = similarIntent(run());
    expect(intent?.query).toBe("güneş gözlüğü");
    expect(JSON.stringify(intent)).not.toMatch(/oliver|peoples/i);
  });

  it("kategori yoksa tahmin etmez", () => {
    expect(similarIntent(run({ constraints: null }))).toBeNull();
    expect(
      similarIntent(
        run({
          constraints: {
            category: " ",
            brands: [],
            budgetMin: null,
            budgetMax: null,
            requirements: [],
          },
        }),
      ),
    ).toBeNull();
  });

  it("araştırma bitmediyse, metni yoksa ya da ürün göstermeyi reddettiyse yok", () => {
    expect(similarIntent(run({ status: "running" }))).toBeNull();
    expect(similarIntent(run({ texts: [] }))).toBeNull();
    expect(similarIntent(run({ report: { showProducts: false } }))).toBeNull();
  });

  it("bütçeyi korur", () => {
    const intent = similarIntent(
      run({
        constraints: {
          category: "güneş gözlüğü",
          brands: [],
          budgetMin: null,
          budgetMax: 2000,
          requirements: [],
        },
      }),
    );
    expect(intent?.priceMax).toBe(2000);
  });
});

describe("rankByFeatures", () => {
  const items = [
    { title: "Siyah Plastik Çerçeveli Güneş Gözlüğü" },
    { title: "Gümüş Metal Çerçeve Kırmızı Camlı Güneş Gözlüğü" },
    { title: "Gümüş Renk Güneş Gözlüğü" },
  ];
  it("özelliği en çok taşıyan önce, eşitlikte arama sırası korunur", () => {
    const ranked = rankByFeatures(items, ["kirmizisi", "gumus", "metal"]);
    expect(ranked.map((i) => i.title)).toEqual([items[1]?.title, items[2]?.title, items[0]?.title]);
  });
  it("özellik yoksa sıra değişmez ve hiçbir ürün atılmaz", () => {
    expect(rankByFeatures(items, [])).toEqual(items);
    expect(rankByFeatures(items, ["turuncu"])).toEqual(items);
  });
});
