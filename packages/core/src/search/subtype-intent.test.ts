import { describe, expect, it } from "vitest";
import { demoteSecondary, secondaryPattern, validSecondaryTerms } from "./subtype-intent.ts";

describe("ikincil alt tur terimleri", () => {
  it("kullanicinin istemedigi alt turu kabul eder", () => {
    expect(validSecondaryTerms(["Tuşlu", "tüplü", "tuşlu"], ["telefon"])).toEqual([
      "tuslu",
      "tuplu",
    ]);
  });

  it("acikca istenen alt tur asla geri itilmez", () => {
    expect(validSecondaryTerms(["tuşlu"], ["tuşlu telefon"])).toEqual([]);
    expect(validSecondaryTerms(["analog"], ["analog fotoğraf makinesi"])).toEqual([]);
    expect(validSecondaryTerms(["retro"], ["oyun konsolu", "retro"])).toEqual([]);
  });

  it("kisa, bos ve regex karakterli girdiler temizlenir", () => {
    expect(validSecondaryTerms(["ab", "(.*)", "el süpürgesi|x"], ["süpürge"])).toEqual([]);
    expect(validSecondaryTerms(["el tipi"], ["süpürge"])).toEqual(["el tipi"]);
    expect(secondaryPattern([])).toBeNull();
  });

  it("eslesen basliklari elemeden sona alir", () => {
    const items = [{ title: "Tuşlu Telefon" }, { title: "Akıllı Telefon" }];
    expect(demoteSecondary(items, ["tuslu"]).map((i) => i.title)).toEqual([
      "Akıllı Telefon",
      "Tuşlu Telefon",
    ]);
    expect(demoteSecondary(items, [])).toBe(items);
  });
});
