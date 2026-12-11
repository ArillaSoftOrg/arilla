/** Günlük harcama tavanı (USD milyonda biri). Çağrıdan ÖNCE en yüksek tahmin ayrılır. */
export const RESEARCH_DAILY_CAP_USD_MICROS = 5_000_000;

export interface SpendLedger {
  /** Tavan aşılacaksa `false` ve hiçbir şey yazılmaz. */
  reserve(usdMicros: number): boolean | Promise<boolean>;
  /** Ayrılan tutar gerçek harcamayla değiştirilir. */
  settle(reservedUsdMicros: number, actualUsdMicros: number): void;
  spentToday(): number;
}

export function memoryLedger(
  store: { day: string; spent: number } = { day: "", spent: 0 },
  cap = RESEARCH_DAILY_CAP_USD_MICROS,
  now: () => Date = () => new Date(),
  persist: (state: { day: string; spent: number }) => void = () => {},
): SpendLedger {
  const roll = () => {
    const day = now().toISOString().slice(0, 10);
    if (store.day !== day) {
      store.day = day;
      store.spent = 0;
    }
  };
  return {
    reserve(amount) {
      roll();
      if (store.spent + amount > cap) return false;
      store.spent += amount;
      persist(store);
      return true;
    },
    settle(reserved, actual) {
      roll();
      store.spent = Math.max(0, store.spent - reserved + actual);
      persist(store);
    },
    spentToday() {
      roll();
      return store.spent;
    },
  };
}
