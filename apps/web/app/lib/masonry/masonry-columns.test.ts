import { describe, expect, it } from "vitest";
import { chooseColumns, median, minCardWidth } from "./masonry-columns.ts";

const at = (width: number, shape: number | null, count = 30, contentWidth = 0) =>
  chooseColumns({ width, gap: width < 640 ? 12 : 14, count, shape, contentWidth });

describe("chooseColumns", () => {
  it("masaüstü sütununda ürün şekline göre 3, 4 ya da 5 sütun", () => {
    expect(at(960, 0.3)).toBe(5);
    expect(at(960, 0.85)).toBe(4);
    expect(at(960, 1.5)).toBe(3);
  });

  it("telefonda ince uzun ürün üç sütun, diğerleri iki", () => {
    expect(at(358, 0.3)).toBe(3);
    expect(at(358, 0.85)).toBe(2);
    expect(at(358, 1.5)).toBe(2);
  });

  it("320 px görünümde her şekil iki sütun", () => {
    for (const shape of [0.3, 0.85, 1.5, null]) expect(at(288, shape)).toBe(2);
  });

  it("fiyat metni sığmıyorsa sütun azalır", () => {
    expect(at(358, 0.3, 30, 130)).toBe(2);
  });

  it("şekil bilinmiyorsa telefonda 2, masaüstünde 3", () => {
    expect(at(358, null)).toBe(2);
    expect(at(960, null)).toBe(3);
  });

  it("az sonuçta dev kart ve gereksiz boş sütun yok", () => {
    expect(at(960, 0.3, 1)).toBe(3);
    expect(at(960, 0.3, 2)).toBe(3);
    expect(at(960, 0.3, 4)).toBe(4);
    expect(at(358, 0.3, 1)).toBe(3);
  });

  it("geniş ürünün asgari kart genişliği ince üründen büyük", () => {
    expect(minCardWidth(960, 1.5)).toBeGreaterThan(minCardWidth(960, 0.3));
  });
});

describe("median", () => {
  it("tek, çift ve boş küme", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(median([])).toBeNull();
  });
});
