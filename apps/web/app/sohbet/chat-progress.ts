/**
 * Bekleme sırasında kullanıcıya geçen süreye göre adım adım ne olduğunu söyler (karar 0251).
 * Süreye dayalıdır, sunucu ilerlemesi değildir; metinler yalnız "hâlâ çalışıyorum" kadar iddia eder.
 * Saf fonksiyon: DOM yok.
 */

export interface ProgressStep {
  /** Bu adım, bekleme bu kadar ms sürdükten sonra gösterilir. */
  afterMs: number;
  label: string;
}

/** Geçen süreye uyan son adımın metni; hiçbiri uymuyorsa `null` (varsayılan etiket). */
export function progressLabel(elapsedMs: number, steps: readonly ProgressStep[]): string | null {
  let label: string | null = null;
  let best = -1;
  for (const step of steps) {
    if (elapsedMs >= step.afterMs && step.afterMs > best) {
      best = step.afterMs;
      label = step.label;
    }
  }
  return label;
}
