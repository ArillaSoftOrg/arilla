/**
 * Kategori/tema seçicisinin saf mantığı (karar 0317): istemci bileşeni ve birim test paylaşır.
 * Eski `trend.category` değeri burada yalnızca ÖNİZLEMEDİR; asıl türetme core'da
 * (`projectLegacyCategory`) ve sunucuda yapılır, test ikisinin aynı olduğunu doğrular.
 */
export interface TermView {
  id: number;
  kind: "category" | "theme";
  slug: string;
  label: string;
  isVisible: boolean;
}

export interface ClassificationValue {
  primaryTermId: number | null;
  secondaryTermIds: number[];
  themeTermIds: number[];
}

const LEGACY_BY_PRIMARY: Record<string, string> = {
  "moda-aksesuar": "moda",
  "guzellik-kisisel-bakim": "guzellik",
  "ev-yasam": "ev-yasam",
};

export function legacyCategoryPreview(
  value: ClassificationValue,
  terms: readonly TermView[],
): string {
  const slugOf = (id: number | null) => terms.find((t) => t.id === id)?.slug ?? null;
  const primary = slugOf(value.primaryTermId);
  const mapped = primary ? LEGACY_BY_PRIMARY[primary] : undefined;
  if (mapped) return mapped;
  if (value.themeTermIds.some((id) => slugOf(id) === "ogrenci")) return "ogrenci";
  return "genel";
}

/**
 * Sezonluk temasının DÜZENLENEBİLİR önerisi: yalnız tür "kalıcı"dan sezonluğa/kampanyaya GEÇERKEN ve
 * kullanıcı temayı bilinçli kaldırmadıysa eklenir. Kaldırılmış temayı yeniden eklemez; türü kalıcıya
 * çevirmek temayı silmez.
 */
export function applySeasonalSuggestion(input: {
  prevType: string;
  nextType: string;
  themeIds: readonly number[];
  seasonalId: number | null;
  dismissed: boolean;
}): number[] {
  const { prevType, nextType, themeIds, seasonalId, dismissed } = input;
  if (seasonalId === null || dismissed) return [...themeIds];
  if (prevType !== "evergreen" || nextType === "evergreen") return [...themeIds];
  return themeIds.includes(seasonalId) ? [...themeIds] : [...themeIds, seasonalId];
}

/** Ana kategori ikincil olamaz; yinelenenler atılır; sıra terim listesindeki sıradır. */
export function normalizeSelection(
  value: ClassificationValue,
  terms: readonly TermView[],
): ClassificationValue {
  const order = new Map(terms.map((t, i) => [t.id, i]));
  const byOrder = (a: number, b: number) => (order.get(a) ?? 0) - (order.get(b) ?? 0);
  return {
    primaryTermId: value.primaryTermId,
    secondaryTermIds: [...new Set(value.secondaryTermIds)]
      .filter((id) => id !== value.primaryTermId)
      .sort(byOrder),
    themeTermIds: [...new Set(value.themeTermIds)].sort(byOrder),
  };
}

/** Seçicide gösterilecek terimler: görünürler + zaten atanmış gizliler (yeni gizli atama yok). */
export function selectableTerms(
  terms: readonly TermView[],
  kind: "category" | "theme",
  assignedIds: ReadonlySet<number>,
): TermView[] {
  return terms.filter((t) => t.kind === kind && (t.isVisible || assignedIds.has(t.id)));
}
