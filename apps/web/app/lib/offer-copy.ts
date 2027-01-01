/**
 * Teklif satırlarının ve birincil çıkışın metinleri (docs/copy.md `product.*`). Web ürün sayfası
 * ve mobil API aynı cümleleri buradan okur; kurallar `packages/core`'dadır (karar 0402).
 */
import { isKnownOutOfStock, type ProductForeignOffer } from "@arilla/core";
import { formatTRY, withLocativeSuffix } from "@arilla/ui";
import { fxRateNote } from "./fx-display.tsx";

interface OfferLike {
  merchantName: string;
  effectiveShipping: number;
  effectiveTotal: number;
}

/** Birim fiyat tamamlayıcıdır, fiyatın yerine geçmez (`product.unit_price`). */
export function unitPriceLabel(row: {
  unitPriceKurus: number | null;
  unitLabel: string | null;
}): string | undefined {
  return row.unitPriceKurus !== null && row.unitLabel
    ? `${row.unitLabel}: ${formatTRY(row.unitPriceKurus)}`
    : undefined;
}

/** "{mağaza}'da aç", ek ünlü uyumuyla (`action.open_at_merchant`). */
export function openAtMerchantLabel(offer: OfferLike): string {
  return `${withLocativeSuffix(offer.merchantName)} aç`;
}

/** Stok dışı teklifin çıkışı (`product.check_at_merchant`, karar 0366). */
export function checkAtMerchantLabel(offer: OfferLike): string {
  return `${withLocativeSuffix(offer.merchantName)} kontrol et`;
}

/** Mağaza satırının çıkış metni: stokta olmayan teklif "aç" değil "kontrol et" der. */
export function exitLabel(offer: OfferLike & { inStock: boolean; stockUnknown?: boolean }): string {
  return isKnownOutOfStock(offer) ? checkAtMerchantLabel(offer) : openAtMerchantLabel(offer);
}

/** Liste satırı: kargo dahil toplam ayrı sütunda durur, burada yalnız kargo payı. */
export function offerShippingLabel(offer: OfferLike): string {
  return offer.effectiveShipping === 0
    ? "Kargo bedava"
    : `${formatTRY(offer.effectiveShipping)} kargo`;
}

/** Birincil çıkış: başlıktaki fiyat kargosuz ürün fiyatıdır, burada kargo dahil toplam. */
export function offerTotalLabel(offer: OfferLike): string {
  return offer.effectiveShipping === 0
    ? "Kargo bedava"
    : `Kargo dahil ${formatTRY(offer.effectiveTotal)}`;
}

/** Vurgulanan teklife göre kargo dahil toplam farkı (`product.offer_difference`). */
export function differenceLabel(differenceKurus: number): string {
  if (differenceKurus === 0) return "Aynı tutar";
  return `${differenceKurus > 0 ? "+" : "−"}${formatTRY(Math.abs(differenceKurus))}`;
}

/** Kaynak stok bildirmediğinde "stokta yok" YAZILMAZ (`product.stock_unknown`, karar 0130). */
export const STOCK_UNKNOWN_LABEL = "Stok durumu mağazada görülür";

export function formatElapsed(from: Date, now: Date): string {
  const minutes = Math.max(1, Math.floor((now.getTime() - from.getTime()) / 60_000));
  if (minutes < 60) return `${minutes} dakika`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} saat`;
  return `${Math.floor(hours / 24)} gün`;
}

/** Fiyatın gözlendiği an, Türkiye saatiyle: "15.10.2026 03:06". */
export function trDateTime(date: Date): string {
  return new Intl.DateTimeFormat("tr-TR", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "Europe/Istanbul",
  }).format(date);
}

/** TL karşılığı yalnız güncel kur varsa (karar 0113, 0255); kur yoksa null, uydurulmaz. */
export function approxTryText(offer: ProductForeignOffer): string | null {
  return offer.approx
    ? `${formatTRY(offer.approx.approxTryMinor)} (${fxRateNote({
        source: offer.approx.quote.source,
        date: offer.approx.quote.effectiveDate,
        at: offer.approx.quote.effectiveAt,
      })})`
    : null;
}

/** Canlı kur kullanılan teklif varsa zorunlu atıf bağlantısı görünür (karar 0255). */
export function usesLiveFx(offer: ProductForeignOffer | null | undefined): boolean {
  return offer?.approx?.quote.source === "exchangerate_dev";
}
