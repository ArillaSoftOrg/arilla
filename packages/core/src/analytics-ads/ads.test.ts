import { describe, expect, it } from "vitest";
import {
  isSafeForPixel,
  isSafeForReplay,
  isSafeReferrer,
  isStoreExitLink,
  parseGoogleAdsId,
  parseMetaPixelId,
} from "./ads.ts";

const O = "https://manicepte.com";

describe("ad tags", () => {
  it("accepts only well-formed ids", () => {
    expect(parseGoogleAdsId("aw-123456789")).toBe("AW-123456789");
    expect(parseGoogleAdsId("G-ABCDEFGH")).toBeNull();
    expect(parseMetaPixelId("2302537390311548")).toBe("2302537390311548");
    expect(parseMetaPixelId("12'); alert(1)//")).toBeNull();
  });

  it("allows the pixel only on addresses without free text", () => {
    expect(isSafeForPixel(`${O}/`, O)).toBe(true);
    expect(isSafeForPixel(`${O}/?utm_source=meta&fbclid=abc`, O)).toBe(true);
    expect(isSafeForPixel(`${O}/?q=ayakkabi`, O)).toBe(false);
    expect(isSafeForPixel(`${O}/?s=123`, O)).toBe(false);
    expect(isSafeForPixel(`${O}/yonetim`, O)).toBe(false);
    expect(isSafeForPixel(`${O}/giris`, O)).toBe(false);
  });

  it("allows the pixel on public product pages", () => {
    expect(isSafeForPixel(`${O}/urun/zara-edp-60-ml-HB00001198K2`, O)).toBe(true);
    expect(isSafeForPixel(`${O}/urun/oner-mini-elbise-1164759319?fbclid=abc`, O)).toBe(true);
    expect(isSafeForPixel(`${O}/urun/beni-ara-05321234567`, O)).toBe(false);
    expect(isSafeForPixel(`${O}/urun/zara-edp-60-ml-HB00001198K2?q=x`, O)).toBe(false);
  });

  it("never records search or chat pages", () => {
    for (const path of [
      "/",
      "/trendler",
      "/hesap",
      "/urun/zara-edp-60-ml-HB00001198K2",
      "/giris",
    ]) {
      expect(isSafeForReplay(`${O}${path}`, O)).toBe(true);
    }
    for (const path of [
      "/?q=ayakkabi",
      "/?s=123",
      "/ara",
      "/ara/gorsel",
      "/ara/link?url=x",
      "/sohbet",
      "/Sohbet/123",
      "/paylas/sohbet/AbCd",
      "/giris?next=%2F%3Fq%3Dx",
      "/https://www.trendyol.com/x-p-1",
      "/www.trendyol.com/x-p-1",
      "/yonetim",
    ]) {
      expect(isSafeForReplay(`${O}${path}`, O)).toBe(false);
    }
  });

  it("checks internal referrers with the same rule", () => {
    expect(isSafeReferrer("", O)).toBe(true);
    expect(isSafeReferrer("https://www.google.com/", O)).toBe(true);
    expect(isSafeReferrer(`${O}/?q=ayakkabi`, O)).toBe(false);
  });

  it("recognises store exits", () => {
    expect(isStoreExitLink("/git/abc", O)).toBe(true);
    expect(isStoreExitLink("https://other.example/git/abc", O)).toBe(false);
    expect(isStoreExitLink("/urun/abc", O)).toBe(false);
  });
});
