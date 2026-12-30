/**
 * `/kesfet` kaydırma konumu (karar 0360'taki `/trendler` mekanizmasının aynısı): konum TARAYICI GEÇMİŞİ
 * KAYDINDA (`history.state`, anahtar `kesfetView`) tutulur; kayıt sayfaya özeldir, detaydan geri dönüşte
 * aynı kayıt gelir, yeni ziyarette yoktur. Depolama (local/sessionStorage) kullanılmaz; yazılamazsa sayfa
 * yine eksiksiz açılır (yalnız geri dönüş tarayıcının kendi konumunda kalır). Next'in kendi geçmiş
 * alanları (`__NA`, `__PRIVATE_NEXTJS_INTERNALS_TREE`) korunur.
 */
const KEY = "kesfetView";

export function readScrollY(): number | undefined {
  const value = (window.history.state as Record<string, unknown> | null)?.[KEY];
  const y = value && typeof value === "object" ? (value as { y?: unknown }).y : undefined;
  return typeof y === "number" && Number.isFinite(y) && y >= 0 ? y : undefined;
}

/** Konumu mevcut kayda birleştirir (adres değişmez). Tarayıcı reddederse (hız sınırı) sessizce atlanır. */
export function writeScrollY(y: number): void {
  try {
    const current = (window.history.state as Record<string, unknown> | null) ?? {};
    window.history.replaceState({ ...current, [KEY]: { y } }, "");
  } catch {
    // Konum yalnız konfordur; kaydedilemezse geri dönüş varsayılan konumda açılır.
  }
}
