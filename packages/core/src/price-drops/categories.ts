/**
 * Sections of `/fiyati-dusenler`, in page order (decision 0379). The batch job maps category roots
 * to these keys (`services/ingest/deals/categories.py`); the request path only labels them.
 */
export const PRICE_DROP_SECTIONS = [
  { key: "moda", label: "Moda" },
  { key: "elektronik", label: "Elektronik" },
  { key: "kozmetik", label: "Kozmetik" },
  { key: "ev-yasam", label: "Ev & Yaşam" },
  { key: "spor-outdoor", label: "Spor & Outdoor" },
  { key: "anne-bebek", label: "Anne & Bebek" },
  { key: "otomotiv", label: "Otomotiv" },
  { key: "bahce", label: "Bahçe & El Aletleri" },
  { key: "hobi-kitap", label: "Hobi & Kitap" },
  { key: "petshop", label: "Petshop" },
  { key: "supermarket", label: "Süpermarket" },
] as const;

/** Offers priced in another currency; never mixed into the TL sections. */
export const FOREIGN_SCOPE = { key: "yurt-disi", label: "Yurt Dışı Fırsatları" } as const;

export type PriceDropScope =
  | (typeof PRICE_DROP_SECTIONS)[number]["key"]
  | (typeof FOREIGN_SCOPE)["key"];

export function priceDropScope(value: string): { key: PriceDropScope; label: string } | null {
  if (value === FOREIGN_SCOPE.key) return FOREIGN_SCOPE;
  return PRICE_DROP_SECTIONS.find((section) => section.key === value) ?? null;
}
