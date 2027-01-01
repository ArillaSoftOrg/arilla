/** `packages/ui/src/card-brand.ts` ile aynı kural (karar 0399); eşitliği testle korunur. */
const PLACEHOLDER_BRAND =
  /^(diğer|diger|other|generic|genel markalar|markasız|unbranded|no brand|yok)$/i;

export function cardBrand(brand: string | null | undefined): string | null {
  const name = brand?.trim();
  return name && !PLACEHOLDER_BRAND.test(name) ? name : null;
}
