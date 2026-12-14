/** Önizlemede tamamen görünen kart sayısı (karar 0282). */
export const PREVIEW_VISIBLE_COUNT = 9;
/** Telefonda (iki sütun) tamamen görünen kart sayısı (karar 0300). */
export const PREVIEW_VISIBLE_COUNT_MOBILE = 6;

/**
 * Tamamen görünen kart sayısı (karar 0306): yaklaşık üç satırlık dolum (sütun x 3); bu bölge
 * yaklaşık 1,6 ekranı aşıyorsa satır satır azaltılır, en az iki satır kalır.
 */
export function previewVisibleCount(
  boxes: readonly PreviewBox[],
  columns: number,
  viewportHeight: number,
): number {
  const limit = Math.max(viewportHeight * 1.6, 900);
  const bottom = (count: number) => Math.max(0, ...boxes.slice(0, count).map((b) => b.bottom));
  let visible = columns * 3;
  while (visible > columns * 2 && bottom(visible) > limit) visible -= columns;
  return visible;
}

export interface PreviewBox {
  top: number;
  bottom: number;
}

export interface PreviewPlan {
  /** Önizleme kutusunun yüksekliği (px); `null` = kırpma yok. */
  clip: number | null;
  /** Tamamen görünen bölgenin alt sınırı (px); bunun altına uzanan kartlar etkileşime kapalı. */
  cut: number;
  /** Her kartın tamamen görünen bölgede olup olmadığı. */
  interactive: boolean[];
}

/**
 * Önizleme yüksekliği GERÇEK kart ölçülerinden çıkar (sabit piksel ve eşit yükseklik varsayımı yok):
 * ilk `visible` kartın en alt noktası "tamamen görünen" sınırdır; altına, sonraki kartların üst
 * bölümünü gösteren bir pay eklenir (ortalama kart yüksekliğinin bir kısmı, düğmeye yer kalacak kadar).
 * `box` değerleri liste üstüne göre px. `visible` ya da daha az kart varsa kırpma yoktur.
 */
export function planPreview(
  boxes: readonly PreviewBox[],
  options: { visible?: number; buttonHeight?: number; peekRatio?: number } = {},
): PreviewPlan {
  const visible = options.visible ?? PREVIEW_VISIBLE_COUNT;
  const peekRatio = options.peekRatio ?? 0.45;
  if (boxes.length <= visible) {
    return { clip: null, cut: 0, interactive: boxes.map(() => true) };
  }
  const head = boxes.slice(0, visible);
  const cut = Math.max(...head.map((b) => b.bottom));
  const average = head.reduce((sum, b) => sum + (b.bottom - b.top), 0) / head.length;
  const peek = Math.max(average * peekRatio, (options.buttonHeight ?? 0) + 24);
  return {
    clip: Math.round(cut + peek),
    cut,
    interactive: boxes.map((b) => b.bottom <= cut),
  };
}
