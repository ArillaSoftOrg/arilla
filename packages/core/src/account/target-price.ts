/**
 * Hedef fiyat kuralları (karar 0369). Saf işlevler: istemci formu ve sunucu (`createAlert`)
 * aynı kuralı kullanır (`@arilla/core/target-price`).
 */
import { isKnownOutOfStock } from "../product/stock-state.ts";

/**
 * Alarmın karşılaştırıldığı güncel fiyat (kuruş): satın alınabildiği bilinen ya da stoğu
 * bilinmeyen TL tekliflerin en düşüğü. Stokta olmadığı bilinen teklif sayılmaz, çünkü tetikleme
 * işi de saymaz. Böyle bir teklif yoksa null: güncel fiyat bilinmiyor.
 */
export function alertReferencePriceKurus(
  offers: readonly { currentPrice: number; inStock: boolean; stockUnknown?: boolean }[],
): number | null {
  const prices = offers
    .filter((offer) => !isKnownOutOfStock(offer) && offer.currentPrice > 0)
    .map((offer) => offer.currentPrice);
  return prices.length > 0 ? Math.min(...prices) : null;
}

export type TargetPriceProblem = "invalid" | "price_unknown" | "not_below_current";

/** Geçerliyse null. `targetKurus` sunucuya istemciden gelir; tipine güvenilmez. */
export function targetPriceProblem(
  targetKurus: unknown,
  currentKurus: number | null,
): TargetPriceProblem | null {
  if (typeof targetKurus !== "number" || !Number.isSafeInteger(targetKurus) || targetKurus <= 0) {
    return "invalid";
  }
  if (currentKurus === null) return "price_unknown";
  return targetKurus < currentKurus ? null : "not_below_current";
}

/**
 * Kullanıcının yazdığı TL tutarını kuruşa çevirir: "1299", "1.299", "1299,90", "1.299,90".
 * Belirsiz ya da bozuk yazım ("12.5", "1,2,3", "-5", "1e3") tahmin edilmez, null döner.
 */
export function parseTargetPrice(text: string): number | null {
  const match = /^(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?$/.exec(
    text.trim().replace(/\s*TL$/i, ""),
  );
  if (!match) return null;
  const [, whole = "", fraction = ""] = match;
  const kurus = Number(whole.replaceAll(".", "")) * 100 + Number(fraction.padEnd(2, "0"));
  return Number.isSafeInteger(kurus) && kurus > 0 ? kurus : null;
}
