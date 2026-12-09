import type { Box } from "./smart-image-analysis.ts";

/**
 * Uyarlanabilir bilgi katmanı (karar 0262): ürün görselinin altındaki GERÇEK boş
 * alana bakıp bilgi bloğunun nereye oturacağını seçer. Saf fonksiyonlar → birim testli.
 *
 * - `overlay`: boş alan bloğu tamamen alır; metin görselin arka planı üstünde
 *   (gradyan/blur yok), rengi arka plan parlaklığından seçilir.
 * - `hybrid`: boş alan bloğun yalnız bir kısmına yeter; blok o kadar görselle örtüşür,
 *   düz yüzey zeminli (ürüne asla değmez).
 * - `separated`: güvenli varsayılan; blok görselin altında, örtüşme yok. Analiz yoksa,
 *   görsel `contain` ise ya da boş alan yetmiyorsa bu seçilir.
 */
export type InfoMode = "overlay" | "hybrid" | "separated";
export type InfoTone = "light" | "dark";

export interface InfoPlan {
  mode: InfoMode;
  /** Bloğun görselle örtüşen yüksekliği (px). */
  overlapPx: number;
  /** Yalnız `overlay`: metin rengi için arka plan tonu. */
  tone: InfoTone | null;
}

/** Ürünle bilgi bloğu arasında kalacak asgari nefes payı (px). */
const SAFETY_PX = 6;
/** Hibrit örtüşmenin anlamlı olması için asgari boş alan (px). */
const MIN_HYBRID_PX = 14;
/** Hibritte blok yüksekliğinin en çok bu payı görselle örtüşür. */
const MAX_HYBRID_SHARE = 0.5;
/** Arka plan parlaklığı: bunun üstü açık, altı koyu; arası belirsiz (metin kontrastı garanti edilemez). */
const LIGHT_LUMINANCE = 0.62;
const DARK_LUMINANCE = 0.3;

const SEPARATED: InfoPlan = { mode: "separated", overlapPx: 0, tone: null };

export function toneOf(luminance: number | undefined): InfoTone | null {
  if (luminance === undefined || !Number.isFinite(luminance)) return null;
  if (luminance >= LIGHT_LUMINANCE) return "light";
  if (luminance <= DARK_LUMINANCE) return "dark";
  return null;
}

/** Görsel alanının yüksekliğinin hangi payı ürünün altında boş kalıyor (0..1). */
export function freeBottomShare(product: Box, frame: Box | null): number {
  const productBottom = product.y + product.h;
  const free = frame ? (frame.y + frame.h - productBottom) / frame.h : 1 - productBottom;
  return Math.min(1, Math.max(0, free));
}

export function planInfo(input: {
  /** `contain` ya da analizsiz görselde çağıran `null` verir. */
  freeShare: number | null;
  mediaHeight: number;
  infoHeight: number;
  luminance: number | undefined;
}): InfoPlan {
  const { freeShare, mediaHeight, infoHeight, luminance } = input;
  if (freeShare === null || !(mediaHeight > 0) || !(infoHeight > 0)) return SEPARATED;
  const freePx = freeShare * mediaHeight - SAFETY_PX;
  const tone = toneOf(luminance);
  if (tone && freePx >= infoHeight) return { mode: "overlay", overlapPx: infoHeight, tone };
  if (freePx >= MIN_HYBRID_PX) {
    const overlapPx = Math.floor(Math.min(freePx, infoHeight * MAX_HYBRID_SHARE));
    return { mode: "hybrid", overlapPx, tone: null };
  }
  return SEPARATED;
}
