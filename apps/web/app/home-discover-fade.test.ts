import { describe, expect, it } from "vitest";
import { type DiscoverBox, planDiscoverFade } from "./home-discover-fade.ts";

function column(col: number, heights: number[], gap = 14): DiscoverBox[] {
  let top = 0;
  return heights.map((height) => {
    const box = { column: col, top, bottom: top + height + gap };
    top = box.bottom;
    return box;
  });
}

describe("planDiscoverFade", () => {
  it("en kısa sütunun bittiği yerden başlar, uzun sütunlar geçişin altında kısmen görünür", () => {
    const boxes = [...column(0, [300, 300, 300]), ...column(1, [350, 350, 330])];
    const plan = planDiscoverFade(boxes, 2);
    expect(plan).not.toBeNull();
    expect(plan?.cut).toBe(3 * 314);
    expect(plan?.clip).toBe((plan?.cut ?? 0) + (plan?.fade ?? 0));
    expect(plan?.fade).toBeGreaterThanOrEqual(140);
    expect(plan?.fade).toBeLessThanOrEqual(220);
    // Kısa sütunun tüm kartları etkileşimli, uzun sütunun sınırı aşan kartı değil.
    expect(plan?.interactive.slice(0, 3)).toEqual([true, true, true]);
    expect(plan?.interactive[5]).toBe(false);
  });

  it("gradient yüksekliği ortalama kart yüksekliğine göre 140-220 px arasında kalır", () => {
    const small = planDiscoverFade([...column(0, [80, 80, 80]), ...column(1, [80, 80, 80])], 2);
    expect(small?.fade).toBe(140);
    const large = planDiscoverFade(
      [...column(0, [700, 700, 700]), ...column(1, [700, 700, 700])],
      2,
    );
    expect(large?.fade).toBe(220);
  });

  it("yeterli kart yoksa ya da bir sütun boşsa gradient üretmez", () => {
    expect(planDiscoverFade(column(0, [300, 300, 300]), 2)).toBeNull();
    expect(planDiscoverFade(column(0, [300, 300]), 2)).toBeNull();
    expect(planDiscoverFade([], 3)).toBeNull();
    expect(planDiscoverFade(column(0, [60, 60]), 1)).toBeNull();
  });

  it("farklı yükseklikteki kartları eşitlemez: sınır en kısa sütundan gelir", () => {
    const boxes = [
      ...column(0, [500, 240]),
      ...column(1, [200, 200, 200]),
      ...column(2, [320, 320]),
    ];
    const plan = planDiscoverFade(boxes, 3);
    expect(plan?.cut).toBe(Math.min(2 * 14 + 740, 3 * 214, 2 * 334));
  });
});
