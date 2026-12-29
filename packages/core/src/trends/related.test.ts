import { describe, expect, it } from "vitest";
import { pickRelatedTrends } from "./related.ts";
import type { TrendSummary } from "./types.ts";

function trend(id: number, primary: string | null, themes: string[] = []): TrendSummary {
  return {
    id,
    slug: `t${id}`,
    category: "moda",
    classification: { primary, secondary: [], themes },
  } as unknown as TrendSummary;
}
const current = trend(1, "moda", ["kis"]);

describe("pickRelatedTrends", () => {
  it("mevcut koleksiyonu ve tekrarı çıkarır", () => {
    const out = pickRelatedTrends(current, [trend(1, "moda"), trend(2, "moda"), trend(2, "moda")]);
    expect(out.map((t) => t.id)).toEqual([2]);
  });
  it("önce aynı kategori, sonra ortak tema, sonra kalanlar; grup içinde girdi sırası", () => {
    const out = pickRelatedTrends(current, [
      trend(2, "ev"),
      trend(3, "guzellik", ["kis"]),
      trend(4, "moda"),
      trend(5, "ev"),
      trend(6, "moda"),
    ]);
    expect(out.map((t) => t.id)).toEqual([4, 6, 3, 2]);
  });
  it("en çok 4 (varsayılan) ve verilen sınır; boş girdide boş", () => {
    const many = [2, 3, 4, 5, 6, 7].map((id) => trend(id, "moda"));
    expect(pickRelatedTrends(current, many)).toHaveLength(4);
    expect(pickRelatedTrends(current, many, 3)).toHaveLength(3);
    expect(pickRelatedTrends(current, [])).toEqual([]);
  });
  it("sınıflandırması olmayan mevcut koleksiyon eski kategoriye göre eşleşir", () => {
    const legacy = { id: 1, category: "moda" as const };
    const a = { id: 2, category: "ev-yasam" } as unknown as TrendSummary;
    const b = { id: 3, category: "moda" } as unknown as TrendSummary;
    expect(pickRelatedTrends(legacy, [a, b]).map((t) => t.id)).toEqual([3, 2]);
  });
});
