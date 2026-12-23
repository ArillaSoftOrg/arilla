import { describe, expect, it } from "vitest";
import { analyzeProductBounds, type PixelBuffer } from "./smart-image-analysis.ts";
import { fallbackFrame, frameImageStyle, planFrame } from "./smart-image-frame.ts";

type Rgba = [number, number, number, number];

function image(
  width: number,
  height: number,
  bg: Rgba,
  rects: Array<{ x: number; y: number; w: number; h: number; c: Rgba }> = [],
  noise?: (x: number, y: number) => Rgba,
): PixelBuffer {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let c: Rgba = noise ? noise(x, y) : bg;
      for (const r of rects) {
        if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) c = r.c;
      }
      data.set(c, (y * width + x) * 4);
    }
  }
  return { data, width, height };
}

const WHITE: Rgba = [255, 255, 255, 255];
const RED: Rgba = [200, 30, 30, 255];

describe("analyzeProductBounds", () => {
  it("beyaz zeminde ürün kutusunu bulur", () => {
    const r = analyzeProductBounds(image(96, 96, WHITE, [{ x: 30, y: 20, w: 36, h: 56, c: RED }]));
    expect(r.kind).toBe("crop");
    if (r.kind !== "crop") return;
    expect(r.box.x).toBeCloseTo(30 / 96, 2);
    expect(r.box.y).toBeCloseTo(20 / 96, 2);
    expect(r.box.w).toBeCloseTo(36 / 96, 2);
    expect(r.box.h).toBeCloseTo(56 / 96, 2);
  });

  it("şeffaf zeminde alfa ile bulur", () => {
    const r = analyzeProductBounds(
      image(96, 96, [0, 0, 0, 0], [{ x: 10, y: 10, w: 40, h: 30, c: [20, 20, 20, 255] }]),
    );
    expect(r.kind).toBe("crop");
    if (r.kind === "crop") expect(r.box.w).toBeCloseTo(40 / 96, 2);
  });

  it("homojen renkli (gri) zeminde de çalışır", () => {
    const grey: Rgba = [230, 230, 232, 255];
    const r = analyzeProductBounds(image(96, 96, grey, [{ x: 20, y: 20, w: 50, h: 50, c: RED }]));
    expect(r.kind).toBe("crop");
  });

  it("hafif JPEG benzeri gürültüyü ürün saymaz", () => {
    const noisy = image(96, 96, WHITE, [{ x: 30, y: 30, w: 30, h: 30, c: RED }], (x, y) => {
      const n = (x * 7 + y * 13) % 5;
      return [255 - n, 255 - n, 255 - n, 255];
    });
    const r = analyzeProductBounds(noisy);
    expect(r.kind).toBe("crop");
    if (r.kind === "crop") expect(r.box.w).toBeLessThan(0.5);
  });

  it("karmaşık arka planda kırpma önermez", () => {
    const busy = image(96, 96, WHITE, [], (x, y) => [
      (x * 13) % 256,
      (y * 29) % 256,
      (x * y) % 256,
      255,
    ]);
    expect(analyzeProductBounds(busy)).toEqual({ kind: "none", reason: "complex-background" });
  });

  it("boş görselde kırpma önermez", () => {
    expect(analyzeProductBounds(image(96, 96, WHITE))).toEqual({ kind: "none", reason: "empty" });
  });

  it("tek pikselli leke kutuyu büyütmez", () => {
    const r = analyzeProductBounds(
      image(96, 96, WHITE, [
        { x: 30, y: 30, w: 30, h: 30, c: RED },
        { x: 2, y: 80, w: 1, h: 1, c: RED },
      ]),
    );
    expect(r.kind).toBe("crop");
    if (r.kind === "crop") expect(r.box.x).toBeGreaterThan(0.25);
  });

  it("çok küçük tamponu reddeder", () => {
    expect(analyzeProductBounds(image(4, 4, WHITE)).kind).toBe("none");
  });
});

describe("planFrame", () => {
  const crop = (x: number, y: number, w: number, h: number) =>
    ({ kind: "crop", box: { x, y, w, h }, foregroundShare: 0.3, backgroundLuminance: 1 }) as const;

  it("sonuç yoksa orijinal görseli doğal oranda korur", () => {
    expect(planFrame(null, 1)).toEqual({ ratio: 1, box: null, fit: "cover" });
    expect(planFrame({ kind: "none", reason: "complex-background" }, 1.2).box).toBeNull();
  });

  it("ürünü asla kesmez: çerçeve ürün kutusunu kapsar", () => {
    const f = planFrame(crop(0.3, 0.2, 0.4, 0.6), 1);
    expect(f.box).not.toBeNull();
    if (!f.box) return;
    expect(f.box.x).toBeLessThanOrEqual(0.3);
    expect(f.box.y).toBeLessThanOrEqual(0.2);
    expect(f.box.x + f.box.w).toBeGreaterThanOrEqual(0.7);
    expect(f.box.y + f.box.h).toBeGreaterThanOrEqual(0.8);
  });

  it("aşırı yakınlaştırmaz (en az %62,5 genişlik)", () => {
    const f = planFrame(crop(0.45, 0.45, 0.1, 0.1), 1);
    expect(f.box?.w ?? 1).toBeGreaterThanOrEqual(0.625 - 1e-9);
  });

  it("oran sınırları içinde kalır ve kutu oranı çerçeve oranına eşittir", () => {
    for (const [w, h, nr] of [
      [0.9, 0.2, 1],
      [0.2, 0.9, 1],
      [0.5, 0.5, 1.5],
      [0.3, 0.7, 0.75],
    ] as const) {
      const f = planFrame(crop((1 - w) / 2, (1 - h) / 2, w, h), nr);
      expect(f.ratio).toBeGreaterThanOrEqual(0.66 - 1e-6);
      expect(f.ratio).toBeLessThanOrEqual(1.4 + 1e-6);
      if (f.box) expect((f.box.w / f.box.h) * nr).toBeCloseTo(f.ratio, 5);
    }
  });

  it("kutu görselin içinde kalır", () => {
    const f = planFrame(crop(0, 0, 0.3, 0.3), 1);
    if (!f.box) return;
    expect(f.box.x).toBeGreaterThanOrEqual(0);
    expect(f.box.y).toBeGreaterThanOrEqual(0);
    expect(f.box.x + f.box.w).toBeLessThanOrEqual(1 + 1e-9);
    expect(f.box.y + f.box.h).toBeLessThanOrEqual(1 + 1e-9);
  });

  it("görseli dolduran üründe kırpma yapmaz", () => {
    expect(planFrame(crop(0.02, 0.02, 0.96, 0.96), 1).box).toBeNull();
  });

  it("alt pay bilgi paneli için kutuyu aşağı uzatır", () => {
    const a = planFrame(crop(0.2, 0.1, 0.6, 0.5), 1);
    const b = planFrame(crop(0.2, 0.1, 0.6, 0.5), 1, { reserveBottom: 0.2 });
    expect((b.box?.y ?? 0) + (b.box?.h ?? 0)).toBeGreaterThan((a.box?.y ?? 0) + (a.box?.h ?? 0));
  });

  it("aşırı panoramik/dik doğal orandaki görselde oranı sınırlar", () => {
    expect(fallbackFrame(3).ratio).toBe(1.4);
    expect(fallbackFrame(3).fit).toBe("contain");
    expect(fallbackFrame(0.2).ratio).toBe(0.66);
    expect(fallbackFrame(Number.NaN).ratio).toBe(1);
  });
});

describe("frameImageStyle", () => {
  it("görseli kutuya göre ölçekler ve konumlar", () => {
    expect(frameImageStyle({ x: 0.25, y: 0.1, w: 0.5, h: 0.8 })).toEqual({
      width: "200%",
      height: "125%",
      left: "-50%",
      top: "-12.5%",
    });
  });
});
