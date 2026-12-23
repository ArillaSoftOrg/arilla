/**
 * Trend kategori/tema eşdeğerlik doğrulamasının SAF kısmı (karar 0317, 0148): denetim sonucunu ve
 * bütünlük sayımlarını yalnız TOPLULAŞTIRILMIŞ özete çevirir ve çıkış kodunu belirler. Yeni denetim
 * algoritması YOKTUR: sapma/kayıp sınıflandırması çekirdekteki `auditTrendClassificationEquivalence`ın işidir.
 *
 * Özette başlık, açıklama, slug, kişisel veri YOKTUR: yalnız sayılar, kod adları ve (en çok 50)
 * sayısal koleksiyon kimliği.
 */

export interface AuditItem {
  trendId: number;
  codes: readonly string[];
}

/** Çekirdek raporun bu betiğin okuduğu kısmı (yapısal tür: çekirdeği içe aktarmadan sınanır). */
export interface AuditReportLike {
  total: number;
  unowned: { count: number; drift: readonly AuditItem[] };
  owned: {
    count: number;
    consistent: number;
    expectedLosses: readonly AuditItem[];
    drift: readonly AuditItem[];
  };
  clean: boolean;
}

export interface IntegrityCounts {
  /** Rol ile tür uyumsuz bağ (primary/secondary kategori değil ya da member tema değil). */
  linkRoleKindMismatch: number;
  /** Birden çok ana kategorisi olan koleksiyon. */
  multiplePrimary: number;
  /** Koleksiyonu olmayan sahiplik kaydı. */
  ownershipWithoutTrend: number;
  /** Bilgi: gizli terimlere bağlı bağ sayısı (korunur; sapma değil). */
  linksToHiddenTerms: number;
  /** Bilgi: sahiplenilmiş ve hiçbir kategorisi olmayan (bilinçli kategorisiz) koleksiyon. */
  ownedUncategorized: number;
  linksTotal: number;
  termsTotal: number;
}

export const MAX_LISTED_IDS = 50;

export interface AuditSummary {
  ok: boolean;
  trends: { total: number; owned: number; unowned: number };
  drift: {
    total: number;
    unowned: number;
    owned: number;
    byCode: Record<string, number>;
    ids: number[];
  };
  expectedLosses: { total: number; byCode: Record<string, number> };
  integrity: {
    violations: number;
    linkRoleKindMismatch: number;
    multiplePrimary: number;
    ownershipWithoutTrend: number;
  };
  info: {
    ownedUncategorized: number;
    linksToHiddenTerms: number;
    linksTotal: number;
    termsTotal: number;
  };
}

function tally(items: readonly AuditItem[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const item of items) for (const code of item.codes) out[code] = (out[code] ?? 0) + 1;
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
}

export function summarize(report: AuditReportLike, integrity: IntegrityCounts): AuditSummary {
  const drift = [...report.unowned.drift, ...report.owned.drift];
  const violations =
    integrity.linkRoleKindMismatch + integrity.multiplePrimary + integrity.ownershipWithoutTrend;
  return {
    ok: report.clean && drift.length === 0 && violations === 0,
    trends: {
      total: report.total,
      owned: report.owned.count,
      unowned: report.unowned.count,
    },
    drift: {
      total: drift.length,
      unowned: report.unowned.drift.length,
      owned: report.owned.drift.length,
      byCode: tally(drift),
      ids: drift
        .map((d) => d.trendId)
        .sort((a, b) => a - b)
        .slice(0, MAX_LISTED_IDS),
    },
    expectedLosses: {
      total: report.owned.expectedLosses.length,
      byCode: tally(report.owned.expectedLosses),
    },
    integrity: {
      violations,
      linkRoleKindMismatch: integrity.linkRoleKindMismatch,
      multiplePrimary: integrity.multiplePrimary,
      ownershipWithoutTrend: integrity.ownershipWithoutTrend,
    },
    info: {
      ownedUncategorized: integrity.ownedUncategorized,
      linksToHiddenTerms: integrity.linksToHiddenTerms,
      linksTotal: integrity.linksTotal,
      termsTotal: integrity.termsTotal,
    },
  };
}

/** 0 = temiz; 1 = gerçek sapma ya da bütünlük ihlali. (2 = bağlantı/şema hatası: `classifyError`.) */
export function exitCodeFor(summary: AuditSummary): 0 | 1 {
  return summary.ok ? 0 : 1;
}

export type AuditErrorKind = "connection" | "schema" | "unexpected";

/**
 * Hata sınıfı + yalnız PostgreSQL/Node hata KODU. İleti taşınmaz: bağlantı dizesi, adres ya da satır
 * değeri içerebilir. Eksik ilişki/kolon (42P01, 42703) ve ayrılmış `schema` sınıfı = şema hatası.
 */
export function classifyError(error: unknown): { kind: AuditErrorKind; code: string | null } {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current instanceof Error; depth++) {
    const code = (current as { code?: unknown }).code;
    if (typeof code === "string") {
      if (code === "42P01" || code === "42703" || code === "SCHEMA_MISSING") {
        return { kind: "schema", code };
      }
      if (/^(ECONN|ENOTFOUND|ETIMEDOUT|EAI_|28|08|57P)/.test(code)) {
        return { kind: "connection", code };
      }
      return { kind: "unexpected", code };
    }
    current = (current as { cause?: unknown }).cause;
  }
  return { kind: "unexpected", code: null };
}
