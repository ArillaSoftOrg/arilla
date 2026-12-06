import type { BoundsResult, Box } from "./smart-image-analysis.ts";

/**
 * Akıllı ürün görseli, 2. adım (karar 0254): ürün kutusundan kart çerçevesini
 * planlar. Saf fonksiyon → birim testli.
 *
 * Kurallar: ürün asla kesilmez (kutu yalnızca genişletilir), yakınlaştırma
 * `maxZoom` ile sınırlıdır, kart oranı [minRatio, maxRatio] içinde kalır;
 * bunlar sağlanamıyorsa orijinal görsel (kırpmasız) döner.
 */
export interface Frame {
  /** Kartın görsel alanının genişlik/yükseklik oranı. */
  ratio: number;
  /** Gösterilecek bölge; `null` = görselin tamamı (kırpma yok). */
  box: Box | null;
  /** Kırpmasız durumda sığdırma: oran sınırına takıldıysa "contain". */
  fit: "cover" | "contain";
}

export interface FrameOptions {
  minRatio?: number;
  maxRatio?: number;
  /** Genişlik yönünde en çok bu kadar büyütme (1.6 → görselin en az %62,5'i görünür). */
  maxZoom?: number;
  /** Ürün çevresi boşluğu (ürün boyutunun oranı). */
  padding?: number;
  /** Alt kenara eklenecek ek pay (ürün yüksekliğinin oranı): görsel üstü bilgi paneli için. */
  reserveBottom?: number;
}

const DEFAULTS = { minRatio: 0.66, maxRatio: 1.4, maxZoom: 1.6, padding: 0.08, reserveBottom: 0 };
/** Kırpılan alan görselin bu payından büyükse kırpmanın faydası yok. */
const MAX_CROP_AREA = 0.88;

export function fallbackFrame(naturalRatio: number, opts: FrameOptions = {}): Frame {
  const { minRatio, maxRatio } = { ...DEFAULTS, ...opts };
  const safe = Number.isFinite(naturalRatio) && naturalRatio > 0 ? naturalRatio : 1;
  const ratio = Math.min(maxRatio, Math.max(minRatio, safe));
  return { ratio, box: null, fit: ratio === safe ? "cover" : "contain" };
}

/** `[start, start+len]` aralığını merkezi koruyarak `newLen` uzunluğa çıkarır; [0,1] içinde kalır ve eski aralığı kapsar. */
function growAxis(start: number, len: number, newLen: number): [number, number] {
  const target = Math.min(1, Math.max(len, newLen));
  const center = start + len / 2;
  const s = Math.min(1 - target, Math.max(0, center - target / 2));
  return [s, target];
}

export function planFrame(
  bounds: BoundsResult | null,
  naturalRatio: number,
  opts: FrameOptions = {},
): Frame {
  const { minRatio, maxRatio, maxZoom, padding, reserveBottom } = { ...DEFAULTS, ...opts };
  const fallback = fallbackFrame(naturalRatio, opts);
  if (bounds?.kind !== "crop") return fallback;
  if (!Number.isFinite(naturalRatio) || naturalRatio <= 0) return fallback;

  const b = bounds.box;
  const padX = Math.max(b.w * padding, 0.02);
  const padY = Math.max(b.h * padding, 0.02);
  let x = Math.max(0, b.x - padX);
  let y = Math.max(0, b.y - padY);
  let w = Math.min(1, b.x + b.w + padX) - x;
  let h = Math.min(1, b.y + b.h + padY + b.h * reserveBottom) - y;

  // Aşırı yakınlaştırma yok.
  if (w < 1 / maxZoom) [x, w] = growAxis(x, w, 1 / maxZoom);

  const ratioOf = () => (w / h) * naturalRatio;
  if (ratioOf() < minRatio) {
    [x, w] = growAxis(x, w, (minRatio * h) / naturalRatio);
  } else if (ratioOf() > maxRatio) {
    [y, h] = growAxis(y, h, (w * naturalRatio) / maxRatio);
  }
  const ratio = ratioOf();
  const EPS = 1e-6;
  if (ratio < minRatio - EPS || ratio > maxRatio + EPS) return fallback;
  if (w * h > MAX_CROP_AREA || (w > 0.96 && h > 0.96)) return fallback;

  return { ratio, box: { x, y, w, h }, fit: "cover" };
}

/** Çerçeve kutusunu `<img>` konumuna çevirir: kutunun oranı = çerçeve oranı olduğu için esnemez. */
export function frameImageStyle(box: Box): {
  width: string;
  height: string;
  left: string;
  top: string;
} {
  const pct = (n: number) => `${Math.round(n * 10000) / 100}%`;
  return {
    width: pct(1 / box.w),
    height: pct(1 / box.h),
    left: pct(-box.x / box.w),
    top: pct(-box.y / box.h),
  };
}
