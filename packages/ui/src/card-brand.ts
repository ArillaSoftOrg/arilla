/** Veride marka yerine duran yer tutucular (karar 0399): kartta marka satiri olarak yazilmaz. */
const PLACEHOLDER_BRAND =
  /^(diğer|diger|other|generic|genel markalar|markasız|unbranded|no brand|yok)$/i;

export function cardBrand(brand: string | null | undefined): string | null {
  const name = brand?.trim();
  return name && !PLACEHOLDER_BRAND.test(name) ? name : null;
}
