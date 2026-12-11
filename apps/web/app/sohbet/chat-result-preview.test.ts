import { describe, expect, it } from "vitest";
import { PREVIEW_VISIBLE_COUNT, planPreview } from "./chat-result-preview.ts";

/** İki sütunlu masonry'yi taklit eder: değişken yükseklikli kartlar, en kısa sütun önce. */
function layout(heights: number[], columns: number) {
  const tops = new Array<number>(columns).fill(0);
  return heights.map((height) => {
    let c = 0;
    for (let i = 1; i < columns; i++) if ((tops[i] ?? 0) < (tops[c] ?? 0)) c = i;
    const top = tops[c] ?? 0;
    tops[c] = top + height;
    return { top, bottom: top + height };
  });
}

describe("planPreview", () => {
  it.each([0, 1, 2, 3, 4, 6, 8, 9])("%i kart: kırpma ve düğme yok", (count) => {
    const boxes = layout(
      Array.from({ length: count }, () => 300),
      3,
    );
    const plan = planPreview(boxes);
    expect(plan.clip).toBeNull();
    expect(plan.interactive.every(Boolean)).toBe(true);
  });

  it.each([10, 12, 26, 38])("%i kart: ilk 9 tamamen görünür, kalan kısmen", (count) => {
    const heights = Array.from({ length: count }, (_, i) => 240 + (i % 5) * 70);
    const boxes = layout(heights, 3);
    const plan = planPreview(boxes, { buttonHeight: 44 });
    const cut = Math.max(...boxes.slice(0, PREVIEW_VISIBLE_COUNT).map((b) => b.bottom));
    expect(plan.cut).toBe(cut);
    expect(plan.clip).toBeGreaterThan(cut + 44);
    // İlk 9 kartın tamamı etkileşimli; kesim çizgisini aşan kartlar kapalı.
    expect(plan.interactive.slice(0, 9).every(Boolean)).toBe(true);
    for (const [i, box] of boxes.entries()) {
      expect(plan.interactive[i]).toBe(box.bottom <= cut);
    }
    expect(plan.interactive.some((v) => !v)).toBe(true);
  });

  it("pay gerçek kart yüksekliğiyle ölçeklenir, sabit piksel değildir", () => {
    const short = planPreview(
      layout(
        Array.from({ length: 12 }, () => 100),
        3,
      ),
      { buttonHeight: 0 },
    );
    const tall = planPreview(
      layout(
        Array.from({ length: 12 }, () => 600),
        3,
      ),
      { buttonHeight: 0 },
    );
    expect((tall.clip ?? 0) - tall.cut).toBeGreaterThan((short.clip ?? 0) - short.cut);
  });

  it("iki sütunlu mobil yerleşimde de çalışır", () => {
    const boxes = layout(
      Array.from({ length: 14 }, (_, i) => 200 + (i % 3) * 90),
      2,
    );
    const plan = planPreview(boxes, { buttonHeight: 40 });
    expect(plan.clip).not.toBeNull();
    expect(plan.interactive.slice(0, 9).every(Boolean)).toBe(true);
  });
});
