import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { adultRefusal, classifyAdultText } from "./adult-content.ts";

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));

describe("classifyAdultText", () => {
  it.each([
    "erotik dükkân ürünleri",
    "EROTİK ÜRÜN",
    "seks oyuncağı",
    "sex shop",
    "dildo",
    "prezervatif",
    "Durex Classic 12'li",
    "kayganlaştırıcı jel",
    "kayganlastirici",
    "geciktirici sprey",
    "fantezi iç giyim",
    "Kadın Fantezi Dantelli Gecelik",
    "seksi gecelik",
    "babydoll gecelik takımı",
    "jartiyerli takım",
    "şişme kadın",
    "cinsel sağlık ürünü",
    "https://magaza.example/erotik-ic-giyim-p-123",
  ])("restricts %s", (text) => {
    expect(classifyAdultText(text)).toBe("restricted");
  });

  it.each([
    "parfüm",
    "212 Sexy Men erkek parfüm",
    "eşime hediye takı",
    "cilt bakım kremi",
    "unisex tişört",
    "pamuklu gecelik",
    "dantelli sütyen takımı",
    "fantezi kolye",
    "fantezi kumaş abiye",
    "yetişkin bezi",
    "yetişkin bisikleti",
    "babydoll elbise",
    "Kawaii Babydoll Mini Dress",
    "Diecast Alloy Cars Model Classics Adult Toys Gift",
    "Women Swimsuit Sexy String Brazilian Bikini Set",
    "oyuncak baby doll bebek",
    "şişme bebek havuzu",
    "kablo çekme kayganlaştırıcı",
    "beton priz geciktirici",
    "beton vibratörü",
    "Sex and the City dizisi tişörtü",
    "analog saat",
    "cinsiyet partisi balonu",
  ])("allows %s", (text) => {
    expect(classifyAdultText(text)).toBe("allowed");
  });

  it("asks instead of refusing when the word alone is ambiguous", () => {
    expect(classifyAdultText("vibratör")).toBe("ambiguous");
  });

  it("offers gift alternatives only in a gift context", () => {
    expect(adultRefusal("eşime erotik hediye")).toContain("parfüm");
    expect(adultRefusal("erotik ürün")).not.toContain("parfüm");
  });

  it("keeps the ingest copy of the rules identical", () => {
    expect(read("../../../../services/ingest/catalog_build/adult_rules.json")).toEqual(
      read("./adult-rules.json"),
    );
  });
});
