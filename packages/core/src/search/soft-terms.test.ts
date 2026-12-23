import { afterEach, describe, expect, it, vi } from "vitest";
import type { LexiconEntry } from "./lexicon.ts";
import { parseQueryText } from "./parse-query.ts";
import { RESOLVER_VERSION, resolverCodeVersion } from "./query-resolution.ts";
import { searchSoftTermsEnabled } from "./soft-terms.ts";

// 0107 taslagi: "gunluk" giyim es anlamlisi; laptop sorgusunda canta getiriyordu (benchmark, 1 Ara).
const lexicon: LexiconEntry[] = [
  { kind: "synonym", surface: "günlük", normalized: "gunluk", weight: 1 },
  { kind: "synonym", surface: "casual", normalized: "gunluk", weight: 1 },
  { kind: "category", surface: "ayakkabı", normalized: "ayakkabi", weight: 1 },
];

const on = (text: string) => parseQueryText(text, lexicon, { softTerms: true });
const off = (text: string) => parseQueryText(text, lexicon, { softTerms: false });
const slots = (text: string) => on(text).text_slots?.map((slot) => slot[0]);

describe("yumusak terimler (F-3)", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("kullanim amaci zorunlu slot olmaz, soft_terms'te tasinir", () => {
    const result = on("günlük kullanım laptop");
    expect(result.text_slots).toEqual([["laptop"]]);
    expect(result.soft_terms).toEqual(["günlük", "kullanım"]);
    expect(result.unparsed).toBe("laptop");
    // "casual" genislemesi artik metin kapisina girmez.
    expect(JSON.stringify(result.text_slots)).not.toContain("casual");
  });

  it("baglacla gelen amaclar: okul / ofis / ev / seyahat icin", () => {
    expect(slots("okul için laptop")).toEqual(["laptop"]);
    expect(slots("ev için süpürge")).toEqual(["supurge"]);
    expect(slots("seyahat için sırt çantası")).toEqual(["sirt", "cantasi"]);
    expect(on("ofis için ayakkabı").soft_terms).toEqual(["ofis"]);
    expect(slots("hediyelik parfüm")).toEqual(["parfum"]);
  });

  it("sert nitelikler zorunlu kalir", () => {
    expect(slots("günlük spor kulaklık")).toEqual(["spor", "kulaklik"]);
    expect(slots("kablosuz kulaklık")).toEqual(["kablosuz", "kulaklik"]);
  });

  it("isim tamlamasi urun turudur: yumusamaz", () => {
    expect(slots("okul çantası")).toEqual(["okul", "cantasi"]);
    expect(slots("ev terliği")).toEqual(["ev", "terligi"]);
    expect(on("okul çantası").soft_terms).toBeUndefined();
  });

  it("urun turu bilinmiyorsa hicbir sey yumusamaz (tek basina sorgu, gunluk lens)", () => {
    expect(slots("günlük")).toEqual(["gunluk"]);
    expect(slots("günlük lens")).toEqual(["gunluk", "lens"]);
    expect(slots("hediye")).toEqual(["hediye"]);
  });

  it("bayrak kapaliyken cikti birebir eski", () => {
    const result = off("günlük kullanım laptop");
    expect(result.soft_terms).toBeUndefined();
    expect(result.text_slots?.map((slot) => slot[0])).toEqual(["gunluk", "kullanim", "laptop"]);
  });

  it("guven orani yumusak kelimeyi baglac gibi saymaz", () => {
    expect(on("günlük kullanım ayakkabı").filters.category_path).toBe("ayakkabi");
  });

  it("bayrak ve onbellek damgasi", () => {
    vi.stubEnv("SEARCH_SOFT_TERMS", "");
    expect(searchSoftTermsEnabled()).toBe(false);
    expect(resolverCodeVersion()).toBe(RESOLVER_VERSION);
    vi.stubEnv("SEARCH_SOFT_TERMS", " ON ");
    expect(searchSoftTermsEnabled()).toBe(true);
    expect(resolverCodeVersion()).toBe(`${RESOLVER_VERSION}s`);
    expect(parseQueryText("okul için laptop", lexicon).soft_terms).toEqual(["okul"]);
  });
});

describe("konusma fiil kaliplari (plan A2)", () => {
  it("fiil kaliplari metin kapisindan cikar, soft_terms'e girmez", () => {
    const result = on("spor yaparken kullanabileceğim kablosuz kulaklık");
    expect(result.text_slots?.map((slot) => slot[0])).toEqual(["spor", "kablosuz", "kulaklik"]);
    expect(result.soft_terms).toBeUndefined();
    expect(slots("hediye olarak alınabilecek parfüm")).toEqual(["parfum"]);
    expect(slots("koşarken takılabilecek kulaklık")).toEqual(["kulaklik"]);
  });

  it("gercek nitelikler ve turu bilinmeyen sorgu aynen kalir", () => {
    expect(slots("katlanabilir masa")).toEqual(["katlanabilir", "masa"]);
    expect(slots("yıkanabilir halı")).toEqual(["yikanabilir", "hali"]);
    expect(slots("yaparken olarak")).toEqual(["yaparken", "olarak"]);
    // Turu bilinen sorguda da "-abilir" nitelik kalir.
    expect(slots("katlanabilir kulaklık")).toEqual(["katlanabilir", "kulaklik"]);
  });

  it("bayrak kapaliyken cikti eski", () => {
    expect(off("hediye olarak alınabilecek parfüm").text_slots?.map((slot) => slot[0])).toEqual([
      "hediye",
      "olarak",
      "alinabilecek",
      "parfum",
    ]);
  });
});
