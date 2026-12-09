/**
 * Akıllı ürün görseli, 1. adım (karar 0254): küçük bir piksel tamponundan ürünün
 * sınırlayıcı kutusunu bulur. Saf fonksiyon (DOM yok) → birim testli.
 *
 * Yalnızca kenar halkası homojen ya da şeffafsa güvenilir sonuç verir; karmaşık
 * arka plan, boş ya da tamamen dolu görselde `none` döner ve çağıran orijinal
 * görseli olduğu gibi gösterir. Model/ağ çağrısı yok.
 */

/** 0..1 aralığında, görselin sol-üst köşesine göre. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PixelBuffer {
  /** RGBA, satır satır. */
  data: ArrayLike<number>;
  width: number;
  height: number;
}

export type BoundsResult =
  | { kind: "crop"; box: Box; foregroundShare: number; backgroundLuminance: number }
  | { kind: "none"; reason: "empty" | "complex-background" | "no-pixels" };

/** Arka plana bu uzaklıktan (RGB öklid) yakın piksel "arka plan" sayılır. */
const BACKGROUND_TOLERANCE = 24;
/** Ürün pikseli eşiği; JPEG gürültüsünün üstünde, gölge/kenar yumuşatmasının altında. */
const FOREGROUND_THRESHOLD = 26;
/** Kenar halkasının en az bu payı homojen olmalı (ürün kenara değebilir). */
const MIN_HOMOGENEOUS_RING = 0.9;
/** Şeffaf kenar halkası payı için eşik. */
const TRANSPARENT_RING = 0.6;
/** Bir satır/sütun, yalnızca en az bu kadar ürün pikseli içeriyorsa kutuya katılır (tek pikselli gürültü). */
const MIN_LINE_PIXELS = 2;
/** Ürün payı bunun altındaysa görsel boş sayılır. */
const MIN_FOREGROUND_SHARE = 0.01;

function blendOverWhite(value: number, alpha: number): number {
  return (value * alpha + 255 * (255 - alpha)) / 255;
}

function median(values: number[]): number {
  values.sort((a, b) => a - b);
  return values[values.length >> 1] ?? 255;
}

export function analyzeProductBounds(pixels: PixelBuffer): BoundsResult {
  const { data, width, height } = pixels;
  if (width < 8 || height < 8 || data.length < width * height * 4) {
    return { kind: "none", reason: "no-pixels" };
  }
  const ring = Math.max(1, Math.round(Math.min(width, height) * 0.03));
  const inRing = (x: number, y: number) =>
    x < ring || y < ring || x >= width - ring || y >= height - ring;

  let ringTotal = 0;
  let ringTransparent = 0;
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!inRing(x, y)) continue;
      const i = (y * width + x) * 4;
      const a = data[i + 3] ?? 255;
      ringTotal++;
      if (a < 16) {
        ringTransparent++;
        continue;
      }
      rs.push(blendOverWhite(data[i] ?? 0, a));
      gs.push(blendOverWhite(data[i + 1] ?? 0, a));
      bs.push(blendOverWhite(data[i + 2] ?? 0, a));
    }
  }

  const transparentMode = ringTransparent / ringTotal >= TRANSPARENT_RING;
  let bgR = 255;
  let bgG = 255;
  let bgB = 255;
  if (!transparentMode) {
    if (rs.length === 0) return { kind: "none", reason: "no-pixels" };
    bgR = median(rs);
    bgG = median(gs);
    bgB = median(bs);
    let homogeneous = 0;
    for (let k = 0; k < rs.length; k++) {
      const dr = (rs[k] ?? 0) - bgR;
      const dg = (gs[k] ?? 0) - bgG;
      const db = (bs[k] ?? 0) - bgB;
      if (Math.sqrt(dr * dr + dg * dg + db * db) <= BACKGROUND_TOLERANCE) homogeneous++;
    }
    // Şeffaf halka pikselleri (a < 16) homojen sayılır.
    homogeneous += ringTransparent;
    if (homogeneous / ringTotal < MIN_HOMOGENEOUS_RING) {
      return { kind: "none", reason: "complex-background" };
    }
  }

  const rowCounts = new Array<number>(height).fill(0);
  const colCounts = new Array<number>(width).fill(0);
  let foreground = 0;
  const threshold2 = FOREGROUND_THRESHOLD * FOREGROUND_THRESHOLD;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const a = data[i + 3] ?? 255;
      let isForeground: boolean;
      if (transparentMode) {
        isForeground = a >= 40;
      } else {
        const dr = blendOverWhite(data[i] ?? 0, a) - bgR;
        const dg = blendOverWhite(data[i + 1] ?? 0, a) - bgG;
        const db = blendOverWhite(data[i + 2] ?? 0, a) - bgB;
        isForeground = dr * dr + dg * dg + db * db > threshold2;
      }
      if (isForeground) {
        foreground++;
        rowCounts[y] = (rowCounts[y] ?? 0) + 1;
        colCounts[x] = (colCounts[x] ?? 0) + 1;
      }
    }
  }
  if (foreground / (width * height) < MIN_FOREGROUND_SHARE) {
    return { kind: "none", reason: "empty" };
  }

  const first = (counts: number[]) => counts.findIndex((c) => c >= MIN_LINE_PIXELS);
  const last = (counts: number[]) => {
    for (let k = counts.length - 1; k >= 0; k--) if ((counts[k] ?? 0) >= MIN_LINE_PIXELS) return k;
    return -1;
  };
  const x0 = first(colCounts);
  const x1 = last(colCounts);
  const y0 = first(rowCounts);
  const y1 = last(rowCounts);
  if (x0 < 0 || y0 < 0 || x1 < x0 || y1 < y0) return { kind: "none", reason: "empty" };

  return {
    kind: "crop",
    box: { x: x0 / width, y: y0 / height, w: (x1 + 1 - x0) / width, h: (y1 + 1 - y0) / height },
    foregroundShare: foreground / (width * height),
    // Kenar halkasının (arka planın) göreli parlaklığı: bilgi katmanı metin rengi bundan seçilir.
    backgroundLuminance: (0.2126 * bgR + 0.7152 * bgG + 0.0722 * bgB) / 255,
  };
}
