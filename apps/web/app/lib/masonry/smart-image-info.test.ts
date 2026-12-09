import { describe, expect, it } from "vitest";
import { placeShortestFirst } from "./masonry-placement.ts";
import { freeBottomShare, planInfo, toneOf } from "./smart-image-info.ts";

describe("planInfo", () => {
  const base = { mediaHeight: 200, infoHeight: 70 };

  it("analiz yoksa ayrık (güvenli) kalır", () => {
    expect(planInfo({ ...base, freeShare: null, luminance: 1 }).mode).toBe("separated");
  });

  it("geniş boş alan + açık arka plan: overlay, koyu metin tonu", () => {
    expect(planInfo({ ...base, freeShare: 0.5, luminance: 0.98 })).toEqual({
      mode: "overlay",
      overlapPx: 70,
      tone: "light",
    });
  });

  it("koyu arka planda overlay açık metin tonu alır", () => {
    expect(planInfo({ ...base, freeShare: 0.5, luminance: 0.1 }).tone).toBe("dark");
  });

  it("belirsiz parlaklıkta overlay seçilmez (hibrite düşer)", () => {
    const plan = planInfo({ ...base, freeShare: 0.5, luminance: 0.45 });
    expect(plan.mode).toBe("hybrid");
    expect(plan.tone).toBeNull();
  });

  it("kısmi boş alan: hibrit, örtüşme boş alanı ve blok yarısını aşmaz", () => {
    const plan = planInfo({ ...base, freeShare: 0.25, luminance: 1 });
    expect(plan.mode).toBe("hybrid");
    expect(plan.overlapPx).toBeLessThanOrEqual(35);
    expect(plan.overlapPx).toBeLessThanOrEqual(0.25 * 200 - 6);
  });

  it("boş alan yoksa ayrık; ürünle blok arasında örtüşme olmaz", () => {
    expect(planInfo({ ...base, freeShare: 0.04, luminance: 1 })).toEqual({
      mode: "separated",
      overlapPx: 0,
      tone: null,
    });
  });

  it("geçersiz ölçülerde ayrık", () => {
    expect(planInfo({ mediaHeight: 0, infoHeight: 70, freeShare: 0.5, luminance: 1 }).mode).toBe(
      "separated",
    );
    expect(planInfo({ mediaHeight: 200, infoHeight: 0, freeShare: 0.5, luminance: 1 }).mode).toBe(
      "separated",
    );
  });

  it("örtüşme hiçbir kipte ürünün altındaki boş alanı aşmaz", () => {
    for (let free = 0; free <= 1; free += 0.05) {
      const p = planInfo({ ...base, freeShare: free, luminance: 0.9 });
      expect(p.overlapPx).toBeLessThanOrEqual(Math.max(0, free * base.mediaHeight));
    }
  });
});

describe("toneOf / freeBottomShare", () => {
  it("ton eşikleri", () => {
    expect(toneOf(0.9)).toBe("light");
    expect(toneOf(0.1)).toBe("dark");
    expect(toneOf(0.5)).toBeNull();
    expect(toneOf(undefined)).toBeNull();
  });

  it("kırpılmamış görselde boş alan ürünün altındaki paydır", () => {
    expect(freeBottomShare({ x: 0, y: 0.1, w: 0.5, h: 0.4 }, null)).toBeCloseTo(0.5);
  });

  it("kırpılmış çerçevede çerçeve yüksekliğine göre hesaplanır", () => {
    // çerçeve y 0.1..0.7 (h 0.6), ürün altı 0.6 → boş 0.1/0.6
    expect(
      freeBottomShare({ x: 0, y: 0.2, w: 0.5, h: 0.4 }, { x: 0, y: 0.1, w: 1, h: 0.6 }),
    ).toBeCloseTo(1 / 6);
  });
});

describe("placeShortestFirst", () => {
  it("en kısa sütuna yerleştirir, eşitlikte soldaki", () => {
    const p = placeShortestFirst(
      [{ height: 300 }, { height: 100 }, { height: 100 }, { height: 100 }],
      2,
    );
    expect(p.map((x) => x.column)).toEqual([0, 1, 1, 1]);
    expect(p.map((x) => x.top)).toEqual([0, 0, 100, 200]);
  });

  it("sütun yükseklik farkı en uzun kartı aşmaz (dengeli)", () => {
    const heights = [260, 180, 320, 140, 220, 300, 160, 240, 200, 280, 150, 310];
    const cols = 4;
    const p = placeShortestFirst(
      heights.map((height) => ({ height })),
      cols,
    );
    const totals = new Array<number>(cols).fill(0);
    p.forEach((x, i) => {
      totals[x.column] = (totals[x.column] ?? 0) + (heights[i] ?? 0);
    });
    expect(Math.max(...totals) - Math.min(...totals)).toBeLessThanOrEqual(Math.max(...heights));
  });

  it("kilitli kart yerinde kalır; sona eklenen kartlar mevcut konumları değiştirmez", () => {
    const first = placeShortestFirst([{ height: 200 }, { height: 150 }, { height: 180 }], 2);
    const locked = [200, 150, 180].map((height, i) => ({ height, lockedColumn: first[i]?.column }));
    const next = placeShortestFirst([...locked, { height: 90 }, { height: 120 }], 2);
    expect(next.slice(0, 3)).toEqual(first);
  });

  it("öneri sırası korunur: kartlar sırayla işlenir", () => {
    const p = placeShortestFirst(
      Array.from({ length: 6 }, () => ({ height: 100 })),
      3,
    );
    expect(p.map((x) => x.column)).toEqual([0, 1, 2, 0, 1, 2]);
  });

  it("geçersiz kilit sütunu yok sayılır", () => {
    expect(placeShortestFirst([{ height: 10, lockedColumn: 9 }], 2)[0]?.column).toBe(0);
  });
});
