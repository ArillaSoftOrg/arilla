import { describe, expect, it } from "vitest";
import { MAX_CANDIDATES, selectBalance } from "./masonry-balance.ts";

const base = { tolerance: 40, slack: 30 };

/** Seçimi `placeShortestFirst` ile aynı kuralla (en kısa sütun, eşitlikte soldaki) yeniden uygular. */
function replay(
  start: readonly number[],
  candidates: readonly number[],
  indices: readonly number[],
) {
  const heights = [...start];
  for (const i of indices) {
    let col = 0;
    for (let c = 1; c < heights.length; c++) if ((heights[c] ?? 0) < (heights[col] ?? 0)) col = c;
    heights[col] = (heights[col] ?? 0) + (candidates[i] ?? 0);
  }
  return heights;
}

describe("selectBalance", () => {
  it("fark toleransın altındaysa hiçbir şey eklemez", () => {
    const r = selectBalance({
      ...base,
      columnHeights: [1000, 1030, 1010],
      candidateHeights: [300, 300],
    });
    expect(r.indices).toEqual([]);
    expect(r.spreadAfter).toBe(r.spreadBefore);
  });

  it("kısa sütunu uygun yedekle doldurur; en uzun sütun slack'tan fazla uzamaz", () => {
    const start = [1400, 1000, 1380];
    const candidates = [900, 400, 650];
    const r = selectBalance({ ...base, columnHeights: start, candidateHeights: candidates });
    expect(r.indices).toEqual([1]);
    expect(r.spreadAfter).toBeLessThan(r.spreadBefore);
    expect(Math.max(...r.columnHeights)).toBeLessThanOrEqual(1400 + base.slack);
    expect(r.columnHeights).toEqual(replay(start, candidates, r.indices));
  });

  it("sığmayan yedeği atlar, sonrakini dener (ilgisiz doldurma yok)", () => {
    const start = [1000, 1500];
    const r = selectBalance({ ...base, columnHeights: start, candidateHeights: [1200, 520] });
    expect(r.indices).toEqual([1]);
  });

  it("hiçbir yedek sığmıyorsa dokunmaz", () => {
    const r = selectBalance({ ...base, columnHeights: [1000, 1500], candidateHeights: [900, 800] });
    expect(r.indices).toEqual([]);
    expect(r.columnHeights).toEqual([1000, 1500]);
  });

  it("birden çok sütunu ve birden çok yedeği dengeler; sonuç yerleşimle birebir tutar", () => {
    const start = [1600, 1000, 1200, 1500, 900];
    const candidates = [520, 610, 480, 700, 450, 560, 390, 640];
    const r = selectBalance({ ...base, columnHeights: start, candidateHeights: candidates });
    expect(r.indices.length).toBeGreaterThan(0);
    expect(r.indices).toEqual([...r.indices].sort((a, b) => a - b));
    expect(r.spreadAfter).toBeLessThan(r.spreadBefore / 2);
    expect(r.columnHeights).toEqual(replay(start, candidates, r.indices));
    expect(Math.max(...r.columnHeights)).toBeLessThanOrEqual(1600 + base.slack);
  });

  it("tek sütun boşluğuna kart sığmasa da bir kart payıyla birkaç sütunu birlikte dengeler", () => {
    const start = [1375, 1413, 1475, 1620, 1591];
    const candidates = [520, 610, 480, 700, 450, 560, 390, 640, 430, 500];
    const tight = selectBalance({
      tolerance: 40,
      slack: 32,
      columnHeights: start,
      candidateHeights: candidates,
    });
    expect(tight.indices).toEqual([]);
    const r = selectBalance({
      tolerance: 40,
      slack: 560,
      columnHeights: start,
      candidateHeights: candidates,
    });
    expect(r.spreadBefore).toBe(245);
    expect(r.spreadAfter).toBeLessThan(r.spreadBefore * 0.6);
    expect(r.indices.length).toBeLessThanOrEqual(8);
    expect(Math.max(...r.columnHeights)).toBeLessThanOrEqual(1620 + 560);
    expect(r.columnHeights).toEqual(replay(start, candidates, r.indices));
  });

  it("tolerans altına inen seçenekler arasında en az ekleyeni seçer", () => {
    const start = [1000, 1300];
    // {300} (fark 0) ve {160, 160} (fark 20) toleransa iner; ikisi de aynıysa az ekleyen kazanır.
    const r = selectBalance({
      tolerance: 40,
      slack: 100,
      columnHeights: start,
      candidateHeights: [160, 160, 300],
    });
    expect(r.indices).toEqual([2]);
  });

  it("aynı girdide aynı sonucu verir (deterministik)", () => {
    const input = {
      ...base,
      columnHeights: [1300, 900, 1100],
      candidateHeights: [400, 380, 450, 420],
    };
    expect(selectBalance(input)).toEqual(selectBalance(input));
  });

  it("maxAdd'i ve aday penceresini aşmaz", () => {
    const candidates = Array.from({ length: 40 }, () => 100);
    const r = selectBalance({
      ...base,
      columnHeights: [5000, 0],
      candidateHeights: candidates,
      maxAdd: 3,
    });
    expect(r.indices.length).toBeLessThanOrEqual(3);
    const wide = selectBalance({ ...base, columnHeights: [5000, 0], candidateHeights: candidates });
    expect(Math.max(...wide.indices)).toBeLessThan(MAX_CANDIDATES);
  });

  it("tek sütunda ya da yedek yokken boş döner", () => {
    expect(
      selectBalance({ ...base, columnHeights: [900], candidateHeights: [300] }).indices,
    ).toEqual([]);
    expect(
      selectBalance({ ...base, columnHeights: [900, 100], candidateHeights: [] }).indices,
    ).toEqual([]);
  });
});
