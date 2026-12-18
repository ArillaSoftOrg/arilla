import { describe, expect, it } from "vitest";
import {
  projectLegacyCategory,
  representationLosses,
  termLabelProblem,
  termSlugProblem,
} from "./trend-term-projection.ts";

describe("projectLegacyCategory (karar 0317 F2)", () => {
  const cases: [string | null, string[], string][] = [
    ["moda-aksesuar", [], "moda"],
    ["guzellik-kisisel-bakim", [], "guzellik"],
    ["ev-yasam", [], "ev-yasam"],
    [null, ["ogrenci"], "ogrenci"],
    [null, [], "genel"],
    [null, ["sezonluk"], "genel"],
    // ana kategori ve Öğrenci birlikte: ana kategori kazanır (temsil kaybı)
    ["moda-aksesuar", ["ogrenci"], "moda"],
    // eski beş değer dışı ana kategori: Öğrenci varsa ogrenci, yoksa genel
    ["teknoloji-elektronik", [], "genel"],
    ["teknoloji-elektronik", ["ogrenci"], "ogrenci"],
  ];
  it.each(cases)("ana=%s temalar=%j → %s", (primarySlug, themeSlugs, expected) => {
    expect(projectLegacyCategory({ primarySlug, themeSlugs })).toBe(expected);
  });
});

describe("representationLosses", () => {
  it("kayipsiz durumlar bos doner", () => {
    expect(
      representationLosses({
        primarySlug: "moda-aksesuar",
        secondarySlugs: [],
        themeSlugs: ["sezonluk"],
      }),
    ).toEqual([]);
    expect(
      representationLosses({ primarySlug: null, secondarySlugs: [], themeSlugs: ["ogrenci"] }),
    ).toEqual([]);
  });
  it("her kayip ayri kodla bildirilir", () => {
    expect(
      representationLosses({
        primarySlug: "moda-aksesuar",
        secondarySlugs: [],
        themeSlugs: ["ogrenci"],
      }),
    ).toEqual(["student_theme_hidden_by_primary"]);
    expect(
      representationLosses({
        primarySlug: "evcil-hayvan",
        secondarySlugs: ["ev-yasam"],
        themeSlugs: ["yaz"],
      }),
    ).toEqual(["primary_not_in_legacy", "secondary_categories", "extra_themes"]);
  });
});

describe("terim slug/etiket kurallari (0149 CHECK'leriyle ayni)", () => {
  it("gecerli", () => {
    expect(termSlugProblem("category", "ev-yasam")).toBeNull();
    expect(termSlugProblem("theme", "ogrenci")).toBeNull();
    expect(termSlugProblem("category", "x-baslik")).toBeNull();
    expect(termSlugProblem("theme", "tema-x")).toBeNull();
  });
  it("gecersiz", () => {
    for (const slug of [
      "Buyuk",
      "bos luk",
      "-a",
      "a-",
      "a--b",
      "x".repeat(61),
      "",
      "moda",
      "genel",
      "featured",
      "all",
    ]) {
      expect(termSlugProblem("category", slug), slug).not.toBeNull();
    }
    expect(termSlugProblem("category", "ogrenci")).not.toBeNull();
    expect(termSlugProblem("category", "tema-a")).not.toBeNull();
    expect(termSlugProblem("category", "sekme-a")).not.toBeNull();
    expect(termSlugProblem("theme", "yaz-baslik")).not.toBeNull();
  });
  it("etiket", () => {
    expect(termLabelProblem("Spor")).toBeNull();
    for (const l of ["", " a", "a ", "x".repeat(61)]) expect(termLabelProblem(l)).not.toBeNull();
  });
});
