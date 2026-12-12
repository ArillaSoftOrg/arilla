/** Ana sayfa Keşfet bölümü sonu için geçiş (gradient) planı (karar 0287). */

export interface DiscoverBox {
  /** 0 tabanlı sütun (masonry'nin yerleştirdiği). */
  column: number;
  top: number;
  bottom: number;
}

export interface DiscoverFadePlan {
  /** Kırpma kutusunun yüksekliği (px). */
  clip: number;
  /** Tamamen görünen bölgenin alt sınırı: gradient buradan başlar. */
  cut: number;
  /** Gradient yüksekliği (px) = clip - cut. */
  fade: number;
  /** Her kartın tamamen görünen bölgede olup olmadığı (değilse etkileşime kapalı). */
  interactive: boolean[];
}

const FADE_MIN = 140;
const FADE_MAX = 220;

/**
 * Yükseklik GERÇEK masonry ölçülerinden çıkar (sabit piksel ve eşit yükseklik varsayımı yok):
 * en kısa sütunun bittiği yer "tamamen görünen" sınırdır; ondan sonra uzanan sütunların kart
 * üstleri gradient altında kısmen görünür. Gradient yüksekliği ortalama kart yüksekliğinin
 * yarısıdır, 140-220 px arasına ve düğmenin sığacağı alana sıkıştırılır. Yeterli içerik yoksa
 * (her sütunda kart yok, ya da iki satırdan az) `null`: gradient/boş önizleme üretilmez.
 */
export function planDiscoverFade(
  boxes: readonly DiscoverBox[],
  columns: number,
  options: { buttonHeight?: number } = {},
): DiscoverFadePlan | null {
  if (columns < 1 || boxes.length < columns * 2) return null;
  const bottoms = new Array<number>(columns).fill(0);
  const counts = new Array<number>(columns).fill(0);
  for (const box of boxes) {
    if (box.column < 0 || box.column >= columns) continue;
    bottoms[box.column] = Math.max(bottoms[box.column] ?? 0, box.bottom);
    counts[box.column] = (counts[box.column] ?? 0) + 1;
  }
  if (counts.some((count) => count === 0)) return null;
  const cut = Math.min(...bottoms);
  const average = boxes.reduce((sum, box) => sum + (box.bottom - box.top), 0) / boxes.length;
  const fade = Math.round(
    Math.min(FADE_MAX, Math.max(FADE_MIN, average * 0.5, (options.buttonHeight ?? 0) + 40)),
  );
  if (cut < fade * 1.5) return null;
  return {
    clip: Math.round(cut) + fade,
    cut: Math.round(cut),
    fade,
    interactive: boxes.map((box) => box.bottom <= cut + 1),
  };
}
