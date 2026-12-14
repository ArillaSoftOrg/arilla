import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LABEL_QUERIES } from "./label-queries.ts";
import {
  judgeLabeled,
  type LabeledCatalog,
  type LabeledProduct,
  mergeReviewCsv,
  reviewCsv,
  validateCatalog,
} from "./labels.ts";

const catalog = JSON.parse(
  readFileSync(new URL("./fixtures/labeled-catalog.json", import.meta.url), "utf8"),
) as LabeledCatalog;

const product = (more: Partial<LabeledProduct>): LabeledProduct => ({
  id: 1,
  title: "Ornek Telefon",
  merchant: "m",
  priceKurus: 100,
  family: "x",
  type: "phone",
  kind: "main",
  labelSource: "ai_preliminary",
  ...more,
});

const expectation = (id: string) => {
  const query = LABEL_QUERIES.find((q) => q.id === id);
  if (!query) throw new Error(id);
  return query.expect;
};

describe("urun duzeyinde yargi", () => {
  it("birincil ve ikincil niyeti ayirir; acik istek ikincili birincil yapar", () => {
    const feature = product({ subtype: "feature" });
    expect(judgeLabeled(expectation("phone-bare"), product({ subtype: "smart" })).tier).toBe(
      "primary",
    );
    expect(judgeLabeled(expectation("phone-bare"), feature).tier).toBe("secondary");
    expect(judgeLabeled(expectation("phone-feature"), feature).tier).toBe("primary");
    expect(judgeLabeled(expectation("phone-feature"), product({ subtype: "smart" })).tier).toBe(
      "weak",
    );
  });

  it("aksesuar ve parca ana urun sorgusunda sizintidir", () => {
    const j = judgeLabeled(
      expectation("phone-bare"),
      product({ type: "phone_case", kind: "accessory" }),
    );
    expect([j.grade, j.leak]).toEqual([0, true]);
    expect(
      judgeLabeled(expectation("fan-laptop"), product({ type: "laptop_fan", kind: "part" })).grade,
    ).toBe(2);
    expect(
      judgeLabeled(expectation("cooler-laptop"), product({ type: "laptop_fan", kind: "part" }))
        .leak,
    ).toBe(true);
  });

  it("yanlis cihaza uyumlu kilif zorunlu sart ihlalidir", () => {
    const wrong = product({ type: "phone_case", kind: "accessory", compatibleWith: ["iphone11"] });
    const j = judgeLabeled(expectation("case-iphone15"), wrong);
    expect([j.grade, j.violation]).toEqual([0, true]);
  });

  it("belirsiz urun ne dogru ne sizinti sayilir", () => {
    const j = judgeLabeled(expectation("sofa-bare"), product({ type: "sofa", kind: "ambiguous" }));
    expect([j.tier, j.leak, j.uncertain]).toEqual(["weak", false, true]);
  });
});

describe("etiketli katalog ve insan onayi", () => {
  it("katalog tutarli, sorgu kimlikleri tekil ve hicbir taslak onayli sayilmaz", () => {
    expect(validateCatalog(catalog)).toEqual([]);
    expect(new Set(LABEL_QUERIES.map((q) => q.id)).size).toBe(LABEL_QUERIES.length);
    expect(catalog.products.every((p) => p.labelSource === "ai_preliminary" || p.annotator)).toBe(
      true,
    );
  });

  it("yalniz tur, cins ve annotator dolu satir onaylanir", () => {
    const two = { ...catalog, products: [product({ id: 1 }), product({ id: 2, title: "B" })] };
    const [header, first, second] = reviewCsv(two.products).trim().split("\r\n") as string[];
    const filled = (line: string, cells: string) => line.replace(/"","","","","",""$/, cells);
    const csv = [header, filled(first as string, '"phone","main","smart","","ys",""'), second].join(
      "\r\n",
    );
    const merged = mergeReviewCsv(two, csv);
    expect([merged.applied, merged.errors]).toEqual([1, []]);
    expect(merged.catalog.products.map((p) => p.labelSource)).toEqual(["human", "ai_preliminary"]);

    const noName = mergeReviewCsv(
      two,
      [header, filled(first as string, '"phone","main","","","",""')].join("\r\n"),
    );
    expect([noName.applied, noName.errors.length]).toEqual([0, 1]);
  });
});
