/**
 * Masonry boşluk doldurma (karar 0264): görünür kartların sütun yükseklikleri verildiğinde,
 * havuzdan hangi kartların açılacağını SONLU ve kontrollü biçimde seçer. Saf algoritma;
 * `measure`/`reject` geri çağrıları DOM'da kartı açıp ölçer, testte dizi okur.
 *
 * 1. Büyüme: en kısa sütun `target` yüksekliğin altındaysa sıradaki aday kabul edilir
 *    (öneri sırası korunur) ve en kısa sütuna konur.
 * 2. Dengeleme: en kısa sütun `target`a ulaştıktan sonra en uzun ile en kısa sütun arasındaki
 *    fark `tolerance`ı aşıyorsa, sıradaki en çok `lookahead` aday içinde en kısa sütuna
 *    EN UZUN sütunu `slack`tan fazla aşmadan sığan ilk aday kabul edilir; sığmayan aday
 *    reddedilir (gizli kalır). En uzun sütun `slack` kadarından fazla uzamaz → sürekli büyüme yok.
 * Her adım bir adayı tüketir; aday sayısı bitince ya da hiçbiri sığmayınca durur.
 */
export interface FillOptions {
  /** Görünür kartların sütun yükseklikleri (px), sütun sayısı kadar. */
  columnHeights: readonly number[];
  /** Büyüme hedefi (px). */
  target: number;
  /** Bu farktan küçük sütun ucu farkı kabul edilir (px). */
  tolerance: number;
  /** Dengelemede en uzun sütunu aşma payı (px). */
  slack: number;
  /** Dengelemede bakılacak ileri aday sayısı. */
  lookahead?: number;
  /** Aday sayısı (havuzdaki açılmamış kartlar, öneri sırasıyla). */
  candidateCount: number;
  /** Adayı açıp (kart + alt boşluk) yüksekliğini döndürür. */
  measure: (index: number) => number;
  /** Adayı geri gizler. */
  reject: (index: number) => void;
}

export interface FillResult {
  accepted: number[];
  rejected: number[];
  columnHeights: number[];
}

export function runFill(opts: FillOptions): FillResult {
  const heights = [...opts.columnHeights];
  const accepted: number[] = [];
  const rejected: number[] = [];
  const lookahead = opts.lookahead ?? 6;
  let cursor = 0;

  const shortest = () => {
    let col = 0;
    for (let c = 1; c < heights.length; c++) if ((heights[c] ?? 0) < (heights[col] ?? 0)) col = c;
    return col;
  };

  while (cursor < opts.candidateCount && heights.length > 0) {
    const col = shortest();
    const low = heights[col] ?? 0;
    const high = Math.max(...heights);
    if (low < opts.target) {
      const h = opts.measure(cursor);
      heights[col] = low + h;
      accepted.push(cursor);
      cursor++;
      continue;
    }
    if (high - low <= opts.tolerance) break;
    let placed = false;
    const end = Math.min(opts.candidateCount, cursor + lookahead);
    while (cursor < end) {
      const h = opts.measure(cursor);
      if (low + h <= high + opts.slack) {
        heights[col] = low + h;
        accepted.push(cursor);
        cursor++;
        placed = true;
        break;
      }
      opts.reject(cursor);
      rejected.push(cursor);
      cursor++;
    }
    if (!placed) break;
  }
  return { accepted, rejected, columnHeights: heights };
}
