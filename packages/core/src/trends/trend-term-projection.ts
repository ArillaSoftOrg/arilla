/**
 * Kategori/tema ilişkilerinden ESKİ `trend.category` değerinin deterministik türetimi ve terim
 * slug doğrulaması (karar 0317, F2). Saf işlevler: veritabanına dokunmaz.
 *
 * Türetme kuralı (ADR 0317 F2): ana kategori moda-aksesuar / guzellik-kisisel-bakim / ev-yasam ise
 * karşılığı (moda / guzellik / ev-yasam); aksi halde Öğrencilere Özel teması üyeliği varsa `ogrenci`;
 * aksi halde `genel`. Terim görünür ya da gizli olsa da aynı (gizleme yalnız gösterimdir).
 *
 * TEMSİL KAYBI (eski model tek değerli, beş değerlidir): aşağıdaki durumlarda yeni model eski
 * kolondan daha fazlasını söyler; bu sapma DEĞİL, beklenen kayıptır (bkz. `representationLosses`).
 */
import type { TrendCategory } from "@arilla/db";

/** Eski kategori ← yeni ana kategori slug'ı. SQL'deki `trend_term_legacy_desired` ile aynı tablo. */
export const LEGACY_CATEGORY_BY_PRIMARY_SLUG: Readonly<Record<string, TrendCategory>> = {
  "moda-aksesuar": "moda",
  "guzellik-kisisel-bakim": "guzellik",
  "ev-yasam": "ev-yasam",
};
export const STUDENT_THEME_SLUG = "ogrenci";
export const SEASONAL_THEME_SLUG = "sezonluk";

export function projectLegacyCategory(input: {
  primarySlug: string | null;
  themeSlugs: readonly string[];
}): TrendCategory {
  if (input.primarySlug) {
    const mapped = LEGACY_CATEGORY_BY_PRIMARY_SLUG[input.primarySlug];
    if (mapped) return mapped;
  }
  if (input.themeSlugs.includes(STUDENT_THEME_SLUG)) return "ogrenci";
  return "genel";
}

export type RepresentationLoss =
  /** Ana kategori eski beş değerde yok (ör. Teknoloji): eski kolon `genel`/`ogrenci` görünür. */
  | "primary_not_in_legacy"
  /** Ana kategori VE Öğrencilere Özel teması birlikte: eski kolon yalnız ana kategoriyi taşır. */
  | "student_theme_hidden_by_primary"
  /** İkincil kategoriler eski modelde yok. */
  | "secondary_categories"
  /** Sezonluk/Öğrenci dışındaki temalar eski modelde yok. */
  | "extra_themes";

export function representationLosses(input: {
  primarySlug: string | null;
  secondarySlugs: readonly string[];
  themeSlugs: readonly string[];
}): RepresentationLoss[] {
  const losses: RepresentationLoss[] = [];
  const legacyPrimary = input.primarySlug
    ? LEGACY_CATEGORY_BY_PRIMARY_SLUG[input.primarySlug] !== undefined
    : false;
  if (input.primarySlug && !legacyPrimary) losses.push("primary_not_in_legacy");
  if (legacyPrimary && input.themeSlugs.includes(STUDENT_THEME_SLUG)) {
    losses.push("student_theme_hidden_by_primary");
  }
  if (input.secondarySlugs.length > 0) losses.push("secondary_categories");
  if (input.themeSlugs.some((t) => t !== STUDENT_THEME_SLUG && t !== SEASONAL_THEME_SLUG)) {
    losses.push("extra_themes");
  }
  return losses;
}

// --- slug / etiket doğrulaması (migration 0149 CHECK'leriyle birebir) ------------------------

export const TERM_SLUG_MAX = 60;
export const TERM_LABEL_MAX = 60;
const SLUG_SHAPE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const RESERVED_SLUGS: ReadonlySet<string> = new Set([
  "featured",
  "all",
  "now",
  "seasonal",
  "moda",
  "guzellik",
  "genel",
]);

/** Hata iletisi ya da `null`. Veritabanı CHECK'leri son söz; bu yalnız erken ve anlaşılır ret. */
export function termSlugProblem(kind: "category" | "theme", slug: string): string | null {
  if (slug.length > TERM_SLUG_MAX || !SLUG_SHAPE.test(slug)) {
    return "Slug küçük harf, rakam ve tek tireden oluşmalı (en çok 60 karakter).";
  }
  if (RESERVED_SLUGS.has(slug)) return "Bu slug ayrılmıştır.";
  if (
    kind === "category" &&
    (slug === "ogrenci" || slug.startsWith("tema-") || slug.startsWith("sekme-"))
  ) {
    return "Bu kategori slug'ı sayfa kimlikleriyle çakışır.";
  }
  if (kind === "theme" && slug.endsWith("-baslik")) {
    return "Tema slug'ı '-baslik' ile bitemez (sayfa kimliği çakışması).";
  }
  return null;
}

export function termLabelProblem(label: string): string | null {
  if (label.length < 1 || label.length > TERM_LABEL_MAX || label !== label.trim()) {
    return "Etiket 1–60 karakter olmalı ve baş/sonunda boşluk bulunmamalı.";
  }
  return null;
}
