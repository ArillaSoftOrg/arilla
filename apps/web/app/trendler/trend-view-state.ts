/**
 * `/trendler` gorunum durumu (secili sekme haric: o adres capasindadir): "Tüm koleksiyonlar" acik/kapali
 * ve dikey kaydirma konumu. Durum TARAYICI GECMISI KAYDINDA (`history.state`) tutulur: kayit sayfaya
 * ozeldir, detaydan geri donuldugunde ayni kayit gelir; yeni bir ziyarette yoktur. Depolama (local/
 * sessionStorage) kullanilmaz; hic calismazsa sayfa yine eksiksiz acilir (yalniz geri donus varsayilan
 * konumdadir). Next'in kendi gecmis alanlari (`__NA`, `__PRIVATE_NEXTJS_INTERNALS_TREE`) korunur.
 */
const KEY = "trendlerView";

export interface TrendViewState {
  /** "Tüm koleksiyonlar" acik mi. */
  open?: boolean;
  /** Dikey kaydirma konumu (px). */
  y?: number;
}

export function readViewState(): TrendViewState {
  const value = (window.history.state as Record<string, unknown> | null)?.[KEY];
  if (!value || typeof value !== "object") return {};
  const { open, y } = value as Record<string, unknown>;
  return {
    open: typeof open === "boolean" ? open : undefined,
    y: typeof y === "number" && Number.isFinite(y) && y >= 0 ? y : undefined,
  };
}

/** Durumu mevcut kayda birlestirir (adres degismez). Tarayici reddederse (hiz siniri) sessizce atlanir. */
export function patchViewState(patch: TrendViewState): void {
  try {
    const current = (window.history.state as Record<string, unknown> | null) ?? {};
    window.history.replaceState({ ...current, [KEY]: { ...readViewState(), ...patch } }, "");
  } catch {
    // Durum yalniz konfordur; kaydedilemezse geri donus varsayilan konumda acilir.
  }
}

/** Yalniz adres capasini degistirir; gecmis durumunu (Next alanlari + gorunum durumu) korur. */
export function replaceHash(hash: string): void {
  try {
    window.history.replaceState(window.history.state, "", hash);
  } catch {
    // Sekme secimi capa olmadan da calisir.
  }
}
