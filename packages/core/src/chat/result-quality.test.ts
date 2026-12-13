import { describe, expect, it } from "vitest";
import { dedupeListings, promoteSoft, splitPurposeWords } from "./result-quality.ts";

describe("splitPurposeWords (karar 0299)", () => {
  it("moves the purpose word and a leaked filler out of the required text", () => {
    expect(
      splitPurposeWords("seyahat tipi sırt laptop çantası", {
        type: "sırt çantası",
        use_case: "seyahat",
      }),
    ).toEqual({ query: "sırt laptop çantası", soft: ["seyahat"] });
  });
  it("keeps the query when the product type would be lost", () => {
    expect(splitPurposeWords("kış parfüm", { use_case: "kış" })).toEqual({
      query: "kış parfüm",
      soft: [],
    });
  });
  it("never touches a legitimate 'tipi' (USB-C tipi) or non-purpose attributes", () => {
    expect(splitPurposeWords("c tipi kablo", { use_case: "hızlı" }).query).toBe("c tipi kablo");
    expect(splitPurposeWords("siyah laptop çantası", { color: "siyah" }).soft).toEqual([]);
  });
});

describe("dedupeListings / promoteSoft", () => {
  const item = (title: string, image: string | null = null, price: number | null = 100) => ({
    title,
    primaryImageUrl: image,
    minPrice: price,
  });
  it("collapses same-title and same-image-and-price listings, keeps the first", () => {
    const out = dedupeListings([
      item("Laptop Cooling Pad 17 inch"),
      item("laptop cooling pad 17 INCH"),
      item("Other A", "x.jpg", 5),
      item("Other B", "x.jpg", 5),
      item("Other C", "x.jpg", 6),
    ]);
    expect(out.map((i) => i.title)).toEqual(["Laptop Cooling Pad 17 inch", "Other A", "Other C"]);
  });
  it("promotes soft matches stably without dropping anything", () => {
    const out = promoteSoft(
      [{ title: "A çanta" }, { title: "Seyahat çanta" }, { title: "B" }],
      ["seyahat"],
    );
    expect(out.map((i) => i.title)).toEqual(["Seyahat çanta", "A çanta", "B"]);
  });
});
