/**
 * Eşdeğerlik denetimi (karar 0317, F2→F3 kapısı): eski `trend.category`/`trend_type` ile yeni
 * ilişkilerin tutarlılığını SALT OKUNUR denetler ve üç ayrı kovada raporlar:
 *
 * - `unowned`: editör devri olmayan koleksiyonlar. Beklenen: ilişkiler eski değerlerden türetilen
 *   (`trend_term_legacy_desired`) kümeyle aynı. Farklıysa GERÇEK SAPMA (eski yazma yansımamış ya da
 *   sahip rolle elle değişiklik yapılmış ve sahiplenme eklenmemiş).
 * - `owned.drift`: editörün koleksiyonunda `trend.category` ilişkilerden türetilenle aynı değil
 *   (ör. eski ekran devirden sonra kategori yazdı). GERÇEK SAPMA.
 * - `owned.expectedLosses`: eski modelin temsil edemediği ama TUTARLI durumlar (ikincil kategori,
 *   ana kategori + Öğrenci teması, eski beş değer dışı ana kategori, fazladan tema, Sezonluk
 *   üyeliğinin `trend_type`tan ayrışması). Sapma sayılmaz; F3 kapısını engellemez.
 *
 * `clean`: gerçek sapma yok. F3 (okuma geçişi) yalnız `clean` iken ve çıktı birebir aynıysa.
 */
import type { Database } from "@arilla/db";
import { sql } from "drizzle-orm";
import {
  LEGACY_CATEGORY_BY_PRIMARY_SLUG,
  projectLegacyCategory,
  type RepresentationLoss,
  representationLosses,
  SEASONAL_THEME_SLUG,
  STUDENT_THEME_SLUG,
} from "./trend-term-projection.ts";

export type DriftCode =
  | "primary_mismatch"
  | "themes_mismatch"
  | "unexpected_secondary"
  | "category_projection_mismatch";
export type LossCode = RepresentationLoss | "seasonal_theme_differs_from_type";

export interface DriftItem {
  trendId: number;
  slug: string;
  codes: DriftCode[];
  legacyCategory: string;
  projectedCategory: string;
}
export interface LossItem {
  trendId: number;
  slug: string;
  codes: LossCode[];
}
export interface EquivalenceReport {
  total: number;
  unowned: { count: number; drift: DriftItem[] };
  owned: { count: number; consistent: number; expectedLosses: LossItem[]; drift: DriftItem[] };
  /** Gerçek sapma yok. */
  clean: boolean;
}

type Row = {
  id: string | number;
  slug: string;
  category: string;
  trend_type: string;
  owned: boolean;
  primary_slug: string | null;
  secondary_slugs: string[];
  theme_slugs: string[];
};

const sameSet = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && [...a].sort().every((v, i) => v === [...b].sort()[i]);

export async function auditTrendClassificationEquivalence(
  db: Database,
): Promise<EquivalenceReport> {
  const result = await db.transaction(async (tx) => {
    await tx.execute(sql`SET TRANSACTION READ ONLY`);
    return tx.execute<Row>(sql`
      SELECT t.id, t.slug, t.category, t.trend_type,
             EXISTS (SELECT 1 FROM trend_term_ownership o WHERE o.trend_id = t.id) AS owned,
             (SELECT tt.slug FROM trend_term_link l JOIN trend_term tt ON tt.id = l.term_id
               WHERE l.trend_id = t.id AND l.role = 'primary') AS primary_slug,
             COALESCE(ARRAY(SELECT tt.slug FROM trend_term_link l JOIN trend_term tt ON tt.id = l.term_id
                             WHERE l.trend_id = t.id AND l.role = 'secondary'
                             ORDER BY l.sort_order, l.term_id), '{}')::text[] AS secondary_slugs,
             COALESCE(ARRAY(SELECT tt.slug FROM trend_term_link l JOIN trend_term tt ON tt.id = l.term_id
                             WHERE l.trend_id = t.id AND l.role = 'member'
                             ORDER BY l.sort_order, l.term_id), '{}')::text[] AS theme_slugs
        FROM trend t ORDER BY t.id
    `);
  });

  const report: EquivalenceReport = {
    total: result.rows.length,
    unowned: { count: 0, drift: [] },
    owned: { count: 0, consistent: 0, expectedLosses: [], drift: [] },
    clean: true,
  };
  const legacyPrimary = (category: string) =>
    Object.entries(LEGACY_CATEGORY_BY_PRIMARY_SLUG).find(
      ([, legacy]) => legacy === category,
    )?.[0] ?? null;

  for (const r of result.rows) {
    const trendId = Number(r.id);
    const projected = projectLegacyCategory({
      primarySlug: r.primary_slug,
      themeSlugs: r.theme_slugs,
    });
    if (!r.owned) {
      report.unowned.count += 1;
      const codes: DriftCode[] = [];
      if ((r.primary_slug ?? null) !== legacyPrimary(r.category)) codes.push("primary_mismatch");
      const themes = [
        ...(r.category === "ogrenci" ? [STUDENT_THEME_SLUG] : []),
        ...(r.trend_type !== "evergreen" ? [SEASONAL_THEME_SLUG] : []),
      ];
      if (!sameSet(r.theme_slugs, themes)) codes.push("themes_mismatch");
      if (r.secondary_slugs.length > 0) codes.push("unexpected_secondary");
      if (codes.length > 0) {
        report.unowned.drift.push({
          trendId,
          slug: r.slug,
          codes,
          legacyCategory: r.category,
          projectedCategory: projected,
        });
      }
      continue;
    }
    report.owned.count += 1;
    if (projected !== r.category) {
      report.owned.drift.push({
        trendId,
        slug: r.slug,
        codes: ["category_projection_mismatch"],
        legacyCategory: r.category,
        projectedCategory: projected,
      });
      continue;
    }
    report.owned.consistent += 1;
    const losses: LossCode[] = representationLosses({
      primarySlug: r.primary_slug,
      secondarySlugs: r.secondary_slugs,
      themeSlugs: r.theme_slugs,
    });
    if (r.theme_slugs.includes(SEASONAL_THEME_SLUG) !== (r.trend_type !== "evergreen")) {
      losses.push("seasonal_theme_differs_from_type");
    }
    if (losses.length > 0)
      report.owned.expectedLosses.push({ trendId, slug: r.slug, codes: losses });
  }
  report.clean = report.unowned.drift.length === 0 && report.owned.drift.length === 0;
  return report;
}
