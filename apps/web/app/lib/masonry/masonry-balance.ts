/**
 * Masonry uç dengeleme (karar 0371): bir ızgaranın en uzun ve en kısa sütunu arasındaki farkı,
 * hazır "yedek" kartlardan seçtiği küçük bir altküme ile azaltır. Saf algoritma; DOM'a dokunmaz.
 *
 * `masonry-fill.ts` (karar 0264) ızgarayı hedef yüksekliğe KADAR BÜYÜTÜR; burada büyüme sınırlıdır:
 * en uzun sütun en çok `slack` (yaklaşık bir kart) kadar uzayabilir. Amaç farkı `tolerance` altına
 * indiren EN AZ eklemeli altkümedir; hiçbiri toleransa inemiyorsa farkı en çok düşüren altküme seçilir. Yedekler DOM'da ızgaranın
 * sonunda durur ve yerleşim "en kısa sütun önce" olduğundan, açılan yedekler İNDEKS SIRASIYLA her
 * seferinde o anki en kısa sütuna düşer; seçim bu yerleşimi aynen benzetir. Aday sayısı küçük olduğundan
 * (`MAX_CANDIDATES`) altküme araması tüketicidir ve sonludur.
 */
export interface BalanceOptions {
  /** Görünür kartların sütun yükseklikleri (px), sütun sayısı kadar. */
  columnHeights: readonly number[];
  /** Yedeklerin (kart + alt boşluk) yükseklikleri (px), DOM sırasıyla. */
  candidateHeights: readonly number[];
  /** Bu farktan küçük sütun ucu farkı kabul edilir: hiçbir şey eklenmez (px). */
  tolerance: number;
  /**
   * En uzun sütunun aşılabileceği pay (px): ızgara bu kadarından fazla büyümez. Kartlar yüzlerce px
   * olduğundan, tek bir sütun boşluğuna kart sığmasa da birkaç sütunun birlikte dengelenebilmesi için
   * pay yaklaşık bir kart yüksekliğidir.
   */
  slack: number;
  /** Tek geçişte en çok açılacak yedek sayısı. */
  maxAdd?: number;
}

export interface BalanceResult {
  /** Açılacak yedeklerin indeksleri (artan). */
  indices: number[];
  columnHeights: number[];
  /** Seçimden önceki ve sonraki sütun farkı (px). */
  spreadBefore: number;
  spreadAfter: number;
}

/** Aranan en çok aday: 2^12 altküme (yedeklerden bu kadarının görseli yüklenir). */
export const MAX_CANDIDATES = 12;
/** Fark en az bu kadar azalmıyorsa yedek açılmaz (gereksiz ürün eklenmez). */
const MIN_GAIN = 12;

const spreadOf = (heights: readonly number[]) => Math.max(...heights) - Math.min(...heights);

function shortest(heights: readonly number[]): number {
  let col = 0;
  for (let c = 1; c < heights.length; c++) if ((heights[c] ?? 0) < (heights[col] ?? 0)) col = c;
  return col;
}

export function selectBalance(opts: BalanceOptions): BalanceResult {
  const start = [...opts.columnHeights];
  const spreadBefore = start.length > 0 ? spreadOf(start) : 0;
  const none: BalanceResult = {
    indices: [],
    columnHeights: start,
    spreadBefore,
    spreadAfter: spreadBefore,
  };
  if (start.length < 2 || spreadBefore <= opts.tolerance) return none;

  const cap = Math.max(...start) + opts.slack;
  const count = Math.min(opts.candidateHeights.length, MAX_CANDIDATES);
  const maxAdd = Math.max(0, opts.maxAdd ?? count);
  const heights = [...start];
  const picked: number[] = [];
  // Karşılaştırma ölçüsü: tolerans altı farklar eşit sayılır, aralarında az ekleyen kazanır.
  const score = (spread: number) => Math.max(spread, opts.tolerance);
  let best = { spread: spreadBefore, added: 0, indices: [] as number[], heights: start };

  const visit = (from: number, added: number) => {
    for (let i = from; i < count; i++) {
      const h = Math.max(0, opts.candidateHeights[i] ?? 0);
      if (h === 0 || picked.length >= maxAdd) continue;
      const col = shortest(heights);
      const before = heights[col] ?? 0;
      if (before + h > cap) continue;
      heights[col] = before + h;
      picked.push(i);
      const spread = spreadOf(heights);
      if (
        score(spread) < score(best.spread) - 0.5 ||
        (Math.abs(score(spread) - score(best.spread)) <= 0.5 && added + h < best.added)
      ) {
        best = { spread, added: added + h, indices: [...picked], heights: [...heights] };
      }
      visit(i + 1, added + h);
      picked.pop();
      heights[col] = before;
    }
  };
  visit(0, 0);

  if (best.indices.length === 0 || spreadBefore - best.spread < MIN_GAIN) return none;
  return {
    indices: best.indices,
    columnHeights: best.heights,
    spreadBefore,
    spreadAfter: best.spread,
  };
}
