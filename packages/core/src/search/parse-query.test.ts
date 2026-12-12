import { describe, expect, it } from "vitest";
import type { LexiconEntry } from "./lexicon.ts";
import { parseQueryText, stripConversationalSearchFillers } from "./parse-query.ts";

const lexicon: LexiconEntry[] = [
  { kind: "color", surface: "siyah", normalized: "black", weight: 1 },
  { kind: "color", surface: "beyaz", normalized: "white", weight: 1 },
  { kind: "category", surface: "sneaker", normalized: "ayakkabi/sneaker", weight: 1 },
  { kind: "category", surface: "ayakkabı", normalized: "ayakkabi", weight: 1 },
  { kind: "category", surface: "spor ayakkabı", normalized: "ayakkabi/sneaker", weight: 1 },
  { kind: "category", surface: "spor ayakkabısı", normalized: "ayakkabi/sneaker", weight: 1 },
  { kind: "brand", surface: "nike", normalized: "nike", weight: 1 },
];

describe("parseQueryText", () => {
  it("parses the C1 acceptance query into the documented filters", () => {
    const result = parseQueryText("3000 tl altı siyah spor ayakkabı 42 numara", lexicon);

    expect(result.filters).toEqual({
      category_path: "ayakkabi/sneaker",
      category_source: "explicit_text_verified",
      color: ["black"],
      price_max: 300000,
      size_norm: "42",
    });
    expect(result.unparsed).toBe("");
    expect(result.intent).toBe("browse");
    expect(result.anchor).toBeNull();
    expect(result.style_tags).toEqual([]);
    expect(result.sort).toBe("balanced");
    expect(result.confidence).toBeGreaterThan(0.8);
  });

  it("normalizes color casing consistently", () => {
    const a = parseQueryText("Siyah ayakkabı", lexicon);
    const b = parseQueryText("SİYAH ayakkabı", lexicon);
    expect(a.filters.color).toEqual(["black"]);
    expect(b.filters.color).toEqual(["black"]);
  });

  it("Turkce harfsiz yazim ayni sozluk yuzeyini bulur (metin kapisiyla ayni katlama)", () => {
    const turkish = parseQueryText("siyah spor ayakkabı", lexicon);
    const ascii = parseQueryText("siyah spor ayakkabi", lexicon);
    expect(turkish.filters).toEqual({
      category_path: "ayakkabi/sneaker",
      category_source: "explicit_text_verified",
      color: ["black"],
    });
    expect(ascii.filters).toEqual(turkish.filters);
    expect(ascii.unparsed).toBe(turkish.unparsed);
    // Turkce harfli yuzey, Turkce harfsiz sorguda da tuketilir: kalan metne sizmaz.
    expect(ascii.unparsed).not.toMatch(/ayakkab/);
  });

  it("katlama konumlari bozmaz: eslesen yuzeyin cevresindeki metin korunur", () => {
    const result = parseQueryText("rahat spor ayakkabi tabanli", lexicon);
    expect(result.filters.category_path).toBe("ayakkabi/sneaker");
    expect(result.unparsed).toBe("rahat tabanli");
  });

  it("konusma dolgularini katalog metnine tasimaz", () => {
    const plain = parseQueryText("ayakkabı", lexicon);
    const conversational = parseQueryText("merhaba ben bi ayakkabı arıyorum", lexicon);

    expect(conversational.filters).toEqual(plain.filters);
    expect(conversational.unparsed).toBe("");
    expect(conversational.text_slots).toEqual(plain.text_slots);
    expect(stripConversationalSearchFillers("Merhaba, ben bi ayakkabı arıyorum.")).toBe("ayakkabı");
  });

  it("cok kelimeli yuzeyde kelimeler arasi noktalama/bosluk farki onemsiz", () => {
    const plain = parseQueryText("siyah spor ayakkabı", lexicon);
    const punctuated = parseQueryText("  Siyah,  SPOR,   ayakkabı! ", lexicon);
    expect(punctuated.filters).toEqual(plain.filters);
    expect(punctuated.filters.category_path).toBe("ayakkabi/sneaker");
  });

  it("noktalama yuzeyi birlestirmez: araya baska kelime giren eslesmez", () => {
    const result = parseQueryText("spor rahat ayakkabı", lexicon);
    expect(result.filters.category_path).toBeUndefined();
  });

  it("parses a price range", () => {
    const result = parseQueryText("2000-3000 arası ayakkabı", lexicon);
    expect(result.filters.price_min).toBe(200000);
    expect(result.filters.price_max).toBe(300000);
  });

  it("parses a letter size", () => {
    const result = parseQueryText("M beden ceket", lexicon);
    expect(result.filters.size_norm).toBe("m");
  });

  it("separates brand_include from brand_exclude, ignoring descriptive brand mentions", () => {
    const result = parseQueryText("nike tarzı spor ayakkabı ama nike olmasın", lexicon);
    expect(result.filters.brand_exclude).toEqual(["nike"]);
    expect(result.filters.brand_include).toBeUndefined();
    expect(result.filters.category_path).toBe("ayakkabi/sneaker");
  });

  it("returns a low-confidence best-effort result for unmatched text, never throwing", () => {
    const result = parseQueryText("geniş kalıp", lexicon);
    expect(result.filters).toEqual({});
    expect(result.unparsed).toBe("geniş kalıp");
    expect(result.confidence).toBeLessThan(0.35);
  });
});

describe("olumsuz nitelik zorunlu metne girmez (karar 0176 Faz 2)", () => {
  it.each([
    ["kablosuz olmayan oyuncu faresi", "oyuncu faresi"],
    ["plastik olmayan su şişesi", "su şişesi"],
    ["kablolu degil kulaklik", "kulaklik"],
    ["deri olmasın cüzdan", "cüzdan"],
  ])("%s -> %s", (query, unparsed) => {
    expect(parseQueryText(query, []).unparsed).toBe(unparsed);
  });

  it("-sız eki olumsuzluk değildir: 'kablosuz kulaklık' aynen kalır", () => {
    expect(parseQueryText("kablosuz kulaklık", []).unparsed).toBe("kablosuz kulaklık");
  });

  it("marka olumsuzluğu bugünkü gibi brand_exclude olur", () => {
    const lexicon = [
      { kind: "brand" as const, surface: "xiaomi", normalized: "xiaomi", weight: 1 },
    ];
    const parsed = parseQueryText("xiaomi olmasın akıllı saat", lexicon);
    expect(parsed.filters.brand_exclude).toEqual(["xiaomi"]);
    expect(parsed.unparsed).toBe("akıllı saat");
  });
});

describe("bağlaç kelimeleri zorunlu metne girmez, güveni değiştirmez (sözlük denetimi)", () => {
  it.each([
    ["ev için halı", "ev halı"],
    ["iphone 16 uyumlu kılıf", "iphone 16 kılıf"],
    ["uygun fiyatlı tablet", "tablet"],
    ["wifi 6 destekli router", "wifi 6 router"],
    ["iPhone 15 serisi", "iphone 15"],
    ["galaxy s24 serisindeki telefonlar", "galaxy s24 telefonlar"],
    ["apple watch series 9", "apple watch series 9"],
    ["xbox series x", "xbox series x"],
    ["iphone 15 pro max serisi", "iphone 15 pro max"],
  ])("%s -> %s", (query, unparsed) => {
    expect(parseQueryText(query, []).unparsed).toBe(unparsed);
  });

  it("bağlaç kategori güven oranına sayılmaz", () => {
    const lexicon: LexiconEntry[] = [
      { kind: "category", surface: "kılıf", normalized: "elektronik/kilif", weight: 1 },
    ];
    // 4 anlamli kelimeden 1'i kategori (0,25 < 0,35): "için" eklenince de filtre kurulmaz.
    expect(
      parseQueryText("apple iphone 16 için kılıf", lexicon).filters.category_path,
    ).toBeUndefined();
  });
});
