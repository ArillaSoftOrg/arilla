/**
 * Trend kategori/tema eşdeğerlik doğrulaması (karar 0317 F3 kapısı, karar 0148): SALT OKUNUR komut.
 * Mevcut `auditTrendClassificationEquivalence` mantığını yeniden kullanır (yeni algoritma yok) ve yalnız
 * TOPLULAŞTIRILMIŞ sonucu yazar (bkz. trend-term-audit-lib.ts). `DATABASE_URL_OWNER`a bağlanır.
 *
 *   node scripts/trend-term-audit.ts
 *
 * Çıkış kodu: 0 = temiz; 1 = gerçek sapma ya da ilişki bütünlüğü ihlali; 2 = bağlantı/şema/beklenmeyen
 * hata (BAŞARILI SONUÇ VERİLMEZ). Çıktı tek JSON satırı (stdout); hata ayrıntısı yalnız hata sınıfı ve
 * kodudur (bağlantı dizesi, adres ya da satır değeri yazılmaz).
 *
 * Çekirdek modül iki yerden okunur: repoda `packages/core/src/trends/...`, migrate imajında
 * `core-trends/` (Dockerfile yalnız bu iki dosyayı kopyalar; tek kaynak).
 */
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import {
  type AuditReportLike,
  classifyError,
  exitCodeFor,
  type IntegrityCounts,
  summarize,
} from "./trend-term-audit-lib.ts";

const here = dirname(fileURLToPath(import.meta.url));
const CANDIDATES = [
  join(here, "../core-trends/trend-term-equivalence.ts"),
  join(here, "../../core/src/trends/trend-term-equivalence.ts"),
];

interface EquivalenceModule {
  auditTrendClassificationEquivalence(db: unknown): Promise<AuditReportLike>;
}

function fail(kind: string, code: string | null): never {
  process.stdout.write(`${JSON.stringify({ ok: false, error: { kind, code } })}\n`);
  process.exit(2);
}

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL_OWNER;
  if (!url) fail("connection", "ENV_MISSING");
  const modulePath = CANDIDATES.find((candidate) => existsSync(candidate));
  if (!modulePath) fail("unexpected", "AUDIT_MODULE_MISSING");
  const { auditTrendClassificationEquivalence } = (await import(
    pathToFileURL(modulePath).href
  )) as EquivalenceModule;

  const pool = new Pool({
    connectionString: url,
    max: 1,
    connectionTimeoutMillis: 10_000,
    // Salt okunur oturum: bu komut hiçbir şey yazamaz.
    options: "-c default_transaction_read_only=on -c statement_timeout=120000",
    application_name: "arilla-trend-term-audit",
  });
  try {
    // Şema var mı: yoksa BAŞARI verme (42P01 ile aynı sınıf).
    const present = await pool.query<{ ok: boolean }>(`
      SELECT (to_regclass('trend_term') IS NOT NULL
          AND to_regclass('trend_term_link') IS NOT NULL
          AND to_regclass('trend_term_ownership') IS NOT NULL
          AND EXISTS (SELECT 1 FROM information_schema.columns
                       WHERE table_name = 'trend_term' AND column_name = 'dedupe_rank')
          AND EXISTS (SELECT 1 FROM information_schema.columns
                       WHERE table_name = 'trend_term' AND column_name = 'description')) AS ok`);
    if (!present.rows[0]?.ok) {
      throw Object.assign(new Error("schema"), { code: "SCHEMA_MISSING" });
    }
    const report = await auditTrendClassificationEquivalence(drizzle(pool));
    const counts = await pool.query<Record<string, string | number>>(`
      SELECT
        (SELECT count(*) FROM trend_term_link
          WHERE (role = 'member' AND kind <> 'theme')
             OR (role IN ('primary','secondary') AND kind <> 'category')) AS link_role_kind_mismatch,
        (SELECT count(*) FROM (SELECT trend_id FROM trend_term_link WHERE role = 'primary'
                                GROUP BY trend_id HAVING count(*) > 1) p) AS multiple_primary,
        (SELECT count(*) FROM trend_term_ownership o
          WHERE NOT EXISTS (SELECT 1 FROM trend t WHERE t.id = o.trend_id)) AS ownership_without_trend,
        (SELECT count(*) FROM trend_term_link l JOIN trend_term t ON t.id = l.term_id
          WHERE NOT t.is_visible) AS links_to_hidden_terms,
        (SELECT count(*) FROM trend_term_ownership o
          WHERE NOT EXISTS (SELECT 1 FROM trend_term_link l
                             WHERE l.trend_id = o.trend_id AND l.kind = 'category')) AS owned_uncategorized,
        (SELECT count(*) FROM trend_term_link) AS links_total,
        (SELECT count(*) FROM trend_term) AS terms_total`);
    const row = counts.rows[0] ?? {};
    const n = (key: string) => Number(row[key] ?? 0);
    const integrity: IntegrityCounts = {
      linkRoleKindMismatch: n("link_role_kind_mismatch"),
      multiplePrimary: n("multiple_primary"),
      ownershipWithoutTrend: n("ownership_without_trend"),
      linksToHiddenTerms: n("links_to_hidden_terms"),
      ownedUncategorized: n("owned_uncategorized"),
      linksTotal: n("links_total"),
      termsTotal: n("terms_total"),
    };
    const summary = summarize(report, integrity);
    process.stdout.write(`${JSON.stringify(summary)}\n`);
    process.exitCode = exitCodeFor(summary);
  } finally {
    await pool.end().catch(() => {});
  }
}

main().catch((error: unknown) => {
  const { kind, code } = classifyError(error);
  fail(kind, code);
});
