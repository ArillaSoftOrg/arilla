/**
 * Masonry yerleşimi (karar 0262): "en kısa sütun önce". Saf fonksiyon → birim testli.
 *
 * Kartlar öneri sırasıyla (DOM sırası) işlenir, her biri o anki en kısa sütuna
 * (eşitlikte en soldakine) konur. Kararlılık: `lockedColumn` verilen kart yerinde kalır
 * (yeni kartlar yüklenirken ve görseller çerçevelenirken mevcut konumlar oynamaz);
 * kilitsiz kartlar her geçişte yeniden dengelenir.
 */
export interface PlaceInput {
  /** Kartın yüksekliği + alt boşluk (satır birimi cinsinden değil, px). */
  height: number;
  lockedColumn?: number | undefined;
}

export interface Placement {
  column: number;
  /** Sütun içindeki üst konum (px). */
  top: number;
}

export function placeShortestFirst(items: readonly PlaceInput[], columns: number): Placement[] {
  const count = Math.max(1, Math.floor(columns));
  const heights = new Array<number>(count).fill(0);
  return items.map((item) => {
    let column: number;
    if (item.lockedColumn !== undefined && item.lockedColumn >= 0 && item.lockedColumn < count) {
      column = item.lockedColumn;
    } else {
      column = 0;
      for (let c = 1; c < count; c++) if ((heights[c] ?? 0) < (heights[column] ?? 0)) column = c;
    }
    const top = heights[column] ?? 0;
    heights[column] = top + Math.max(0, item.height);
    return { column, top };
  });
}
