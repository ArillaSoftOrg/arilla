/** Kompakt sonuç grubu (karar 0291): konteyner genişliğine göre sütun sayısı; iki satır görsel. */
export const COMPACT_ROWS = 2;
/** Masaüstü / tablet / mobil sütun sayıları (CSS container query ile aynı eşikler). */
export const COMPACT_COLUMNS = [8, 6, 4] as const;
/** Kapasite = sütun x satır; en büyüğü kadar görsel çizilir, fazlası CSS ile gizlenir. */
export const COMPACT_CAPACITIES = COMPACT_COLUMNS.map((c) => c * COMPACT_ROWS);
export const COMPACT_MAX_TILES = Math.max(...COMPACT_CAPACITIES);

export interface CompactOverlay {
  /** Bu kapasitede (hücre sayısı) kaplama gösterilir. */
  capacity: number;
  /** Gerçek gizlenen ürün sayısı: toplam - (kapasite - 1); son hücrenin kendisi de sayılır. */
  hidden: number;
}

/** `index`. hücrenin hangi kapasitelerde "+N" taşıdığı; yalnızca toplam kapasiteyi aşarsa. */
export function overlaysFor(index: number, total: number): CompactOverlay[] {
  return COMPACT_CAPACITIES.filter((capacity) => index === capacity - 1 && total > capacity).map(
    (capacity) => ({ capacity, hidden: total - (capacity - 1) }),
  );
}

/** Çizilecek hücre sayısı. */
export const compactTileCount = (total: number): number => Math.min(total, COMPACT_MAX_TILES);

/**
 * Önceki sonuç ızgarasının görünümü (karar 0291, 0383):
 * - `full`: tam ızgara (en son blok);
 * - `hold`: blok kompakt OLMALI ama kullanıcı onu okuyor; tam ızgara görünümden ayrılana kadar tutulur;
 * - `compact`: kompakt önizleme (tıklayınca açılır).
 */
export type CompactPhase = "full" | "hold" | "compact";

/** Kullanıcı kaydırmayı bıraktıktan sonra tutulan blok bu kadar ms sonra kompakta döner. */
export const HOLD_RELEASE_IDLE_MS = 150;

/**
 * Sunucudan gelen `compact` değeri değişince yeni görünüm. Yalnız OTURUM İÇİNDE `false -> true` geçişi
 * (kullanıcı yeni mesaj gönderdi) görünümde okunan bloğu tutar; sayfa açılırken zaten kompakt olan
 * bloklar hemen kompakt çizilir. Odak bloğun içindeyse de tutulur (odaklı öğe DOM'dan kalkmasın).
 */
export function phaseOnCompactChange(input: {
  compact: boolean;
  inView: boolean;
  focusWithin: boolean;
}): CompactPhase {
  if (!input.compact) return "full";
  return input.inView || input.focusWithin ? "hold" : "compact";
}

/** Tutulan blok ne zaman bırakılır: görünümden çıktı ve odak içinde değil. */
export function shouldReleaseHold(input: { inView: boolean; focusWithin: boolean }): boolean {
  return !input.inView && !input.focusWithin;
}
