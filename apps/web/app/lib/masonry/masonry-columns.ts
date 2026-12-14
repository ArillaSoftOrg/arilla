/**
 * Sohbet ızgarasının sütun sayısı (karar 0306). Saf fonksiyon: DOM yok.
 *
 * Kategori kuralı ve sabit sütun sınırı yoktur. Sütun sayısı, kullanılabilir genişliğe sığan
 * asgari kart genişliğinden çıkar; asgari genişlik ürünlerin ekrandaki şeklinden (ince-uzun
 * ürün dar kartta okunur, geniş ürün okunmaz) ve kartta sığması gereken içerikten (fiyat
 * metni, iki aksiyon düğmesi) hesaplanır.
 */
export interface ColumnInput {
  /** Izgaranın gerçek genişliği (px). */
  width: number;
  gap: number;
  /** Izgaradaki kart sayısı. */
  count: number;
  /** Ürünlerin genişlik/yükseklik oranlarının medyanı; bilinmiyorsa `null`. */
  shape: number | null;
  /** Kartta kesilmemesi gereken en geniş içerik (fiyat, aksiyonlar), px. */
  contentWidth?: number;
}

/** Bu oranın altı "ince uzun", üstü "geniş" sayılır; arası doğrusal geçer. */
const TALL_SHAPE = 0.6;
const WIDE_SHAPE = 1.15;
/** Şekil bilinmiyorsa dengeli kabul edilir (güvenli: bugünkü 2/3 sütuna yakın). */
const UNKNOWN_MIN = { narrow: 160, broad: 260 };
/** Asgari kart genişliği: dar (telefon) ve geniş (masaüstü sütunu) kapsayıcıda. */
const TALL_MIN = { narrow: 108, broad: 175 };
const WIDE_MIN = { narrow: 190, broad: 290 };
const NARROW_WIDTH = 360;
const BROAD_WIDTH = 960;
const MIN_COLUMNS = 2;
/** Az sonuçta kart, bu kadar sütunlu düzendeki genişliği aşmaz. */
const SPARSE_COLUMNS = 3;

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
const lerp = (from: number, to: number, t: number) => from + (to - from) * t;

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 === 1
    ? (sorted[middle] as number)
    : ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2;
}

export function minCardWidth(width: number, shape: number | null, contentWidth = 0): number {
  const t = clamp01((width - NARROW_WIDTH) / (BROAD_WIDTH - NARROW_WIDTH));
  let base: number;
  if (shape === null) base = lerp(UNKNOWN_MIN.narrow, UNKNOWN_MIN.broad, t);
  else {
    const s = clamp01((shape - TALL_SHAPE) / (WIDE_SHAPE - TALL_SHAPE));
    base = lerp(
      lerp(TALL_MIN.narrow, WIDE_MIN.narrow, s),
      lerp(TALL_MIN.broad, WIDE_MIN.broad, s),
      t,
    );
  }
  return Math.max(base, contentWidth);
}

export function chooseColumns(input: ColumnInput): number {
  const min = minCardWidth(input.width, input.shape, input.contentWidth);
  const fit = Math.max(MIN_COLUMNS, Math.floor((input.width + input.gap) / (min + input.gap)));
  if (input.count >= fit) return fit;
  return Math.max(MIN_COLUMNS, input.count, Math.min(fit, SPARSE_COLUMNS));
}
