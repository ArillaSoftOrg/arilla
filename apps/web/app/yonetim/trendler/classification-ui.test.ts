import { projectLegacyCategory } from "@arilla/core";
import { describe, expect, it } from "vitest";
import {
  applySeasonalSuggestion,
  legacyCategoryPreview,
  normalizeSelection,
  selectableTerms,
  type TermView,
} from "./classification-ui.ts";

const t = (id: number, kind: "category" | "theme", slug: string, isVisible = true): TermView => ({
  id,
  kind,
  slug,
  label: slug,
  isVisible,
});
const terms: TermView[] = [
  t(1, "category", "moda-aksesuar"),
  t(2, "category", "guzellik-kisisel-bakim"),
  t(3, "category", "ev-yasam"),
  t(4, "category", "teknoloji-elektronik"),
  t(5, "category", "evcil-hayvan", false),
  t(10, "theme", "sezonluk"),
  t(11, "theme", "ogrenci"),
];

describe("eski kategori onizlemesi core turetmesiyle ayni", () => {
  const primaries = [null, ...terms.filter((x) => x.kind === "category").map((x) => x.id)];
  const themeSets = [[], [10], [11], [10, 11]];
  for (const primary of primaries) {
    for (const themes of themeSets) {
      it(`ana=${primary} temalar=${themes.join(",")}`, () => {
        const slug = (id: number | null) => terms.find((x) => x.id === id)?.slug ?? null;
        const preview = legacyCategoryPreview(
          { primaryTermId: primary, secondaryTermIds: [], themeTermIds: themes },
          terms,
        );
        expect(preview).toBe(
          projectLegacyCategory({
            primarySlug: slug(primary),
            themeSlugs: themes.map((id) => slug(id) ?? ""),
          }),
        );
      });
    }
  }
});

describe("Sezonluk onerisi (duzenlenebilir)", () => {
  const base = { themeIds: [] as number[], seasonalId: 10, dismissed: false };
  it("kalicidan sezonluga/kampanyaya gecerken eklenir", () => {
    expect(
      applySeasonalSuggestion({ ...base, prevType: "evergreen", nextType: "seasonal" }),
    ).toEqual([10]);
    expect(
      applySeasonalSuggestion({ ...base, prevType: "evergreen", nextType: "campaign" }),
    ).toEqual([10]);
  });
  it("bilincli kaldirilmissa yeniden eklenmez", () => {
    expect(
      applySeasonalSuggestion({
        ...base,
        dismissed: true,
        prevType: "evergreen",
        nextType: "seasonal",
      }),
    ).toEqual([]);
  });
  it("sezonluklar arasi gecis ve kalicıya donus temayi eklemez/silmez", () => {
    expect(
      applySeasonalSuggestion({ ...base, prevType: "seasonal", nextType: "campaign" }),
    ).toEqual([]);
    expect(
      applySeasonalSuggestion({
        ...base,
        themeIds: [10, 11],
        prevType: "seasonal",
        nextType: "evergreen",
      }),
    ).toEqual([10, 11]);
  });
  it("yinelenmez; tema yoksa dokunmaz", () => {
    expect(
      applySeasonalSuggestion({
        ...base,
        themeIds: [10],
        prevType: "evergreen",
        nextType: "seasonal",
      }),
    ).toEqual([10]);
    expect(
      applySeasonalSuggestion({
        ...base,
        seasonalId: null,
        prevType: "evergreen",
        nextType: "seasonal",
      }),
    ).toEqual([]);
  });
});

describe("secim normallestirme ve gizli terimler", () => {
  it("ana kategori ikincilden dusurulur; yinelenenler atilir; sira terim sirasi", () => {
    expect(
      normalizeSelection(
        { primaryTermId: 1, secondaryTermIds: [4, 1, 3, 3], themeTermIds: [11, 10] },
        terms,
      ),
    ).toEqual({ primaryTermId: 1, secondaryTermIds: [3, 4], themeTermIds: [10, 11] });
  });
  it("gizli terim yalniz zaten atanmissa secilebilir", () => {
    expect(selectableTerms(terms, "category", new Set()).map((x) => x.id)).toEqual([1, 2, 3, 4]);
    expect(selectableTerms(terms, "category", new Set([5])).map((x) => x.id)).toEqual([
      1, 2, 3, 4, 5,
    ]);
  });
});
