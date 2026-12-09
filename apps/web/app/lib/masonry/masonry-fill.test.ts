import { describe, expect, it } from "vitest";
import { runFill } from "./masonry-fill.ts";

function run(
  start: number[],
  heights: number[],
  over: Partial<Parameters<typeof runFill>[0]> = {},
) {
  const rejected: number[] = [];
  const result = runFill({
    columnHeights: start,
    target: 1000,
    tolerance: 80,
    slack: 40,
    candidateCount: heights.length,
    measure: (i) => heights[i] ?? 0,
    reject: (i) => rejected.push(i),
    ...over,
  });
  return { ...result, hidden: rejected };
}

describe("runFill", () => {
  it("hedefe kadar büyütür, sonra durur (sınırsız büyüme yok)", () => {
    const heights = Array.from({ length: 200 }, () => 300);
    const r = run([0, 0, 0], heights);
    expect(r.accepted.length).toBeLessThan(20);
    expect(Math.min(...r.columnHeights)).toBeGreaterThanOrEqual(1000);
    expect(Math.max(...r.columnHeights)).toBeLessThan(1000 + 300 + 80 + 40 + 300);
  });

  it("sütun uçlarını yaklaştırır: fark tolerans + slack içinde", () => {
    const heights = [380, 220, 310, 260, 340, 200, 290, 240, 330, 210, 300, 250, 360, 230];
    const r = run([0, 0, 0, 0], heights, { target: 600, tolerance: 60, slack: 30 });
    const spread = Math.max(...r.columnHeights) - Math.min(...r.columnHeights);
    expect(spread).toBeLessThanOrEqual(heights[0] ?? 400);
  });

  it("en uzun sütunu slack'tan fazla aşan adayı reddeder, sığanı alır", () => {
    // sütunlar 1000/1000/700; hedefe ulaşılmış, düşük sütun 300px boş
    const r = run([1000, 1000, 700], [600, 250], { target: 700, tolerance: 50, slack: 20 });
    expect(r.hidden).toEqual([0]);
    expect(r.accepted).toEqual([1]);
  });

  it("hiçbiri sığmazsa durur ve geri kalanı açmaz", () => {
    const r = run([1000, 1000, 700], [900, 900, 900], { target: 700, tolerance: 50, slack: 20 });
    expect(r.accepted).toEqual([]);
  });

  it("zaten dengeliyse hiçbir şey eklemez", () => {
    const r = run([1000, 1020, 1010], [200, 200], { target: 900, tolerance: 80 });
    expect(r.accepted).toEqual([]);
    expect(r.hidden).toEqual([]);
  });

  it("öneri sırası korunur: kabul edilenler artan indekste", () => {
    const r = run(
      [0, 0],
      Array.from({ length: 30 }, (_, i) => 200 + (i % 4) * 40),
      { target: 800 },
    );
    expect([...r.accepted]).toEqual([...r.accepted].sort((a, b) => a - b));
  });

  it("aday yoksa güvenli", () => {
    expect(run([0, 0], []).accepted).toEqual([]);
  });
});
