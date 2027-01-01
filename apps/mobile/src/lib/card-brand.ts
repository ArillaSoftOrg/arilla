/** `packages/ui/src/card-brand.ts` ile aynı kural (karar 0399); eşitliği testle korunur. */
const PLACEHOLDER_BRAND =
  /^(diğer|diger|other|generic|genel markalar|markasız|unbranded|no brand|yok)$/i;

export function cardBrand(brand: string | null | undefined): string | null {
  const name = brand?.trim();
  return name && !PLACEHOLDER_BRAND.test(name) ? name : null;
}

/**
 * Kartın mağaza satırları. `source` yalnız yurt dışı teklifte doludur; o zaman `meta` kur notunu
 * taşır ve ekranda görünür kalır (mobil ürün sayfasında kur bilgisi yoktur).
 */
export function cardSellerLines(source: string | null, meta: string): string[] {
  return (source ? [source, meta] : [meta]).filter(Boolean);
}
