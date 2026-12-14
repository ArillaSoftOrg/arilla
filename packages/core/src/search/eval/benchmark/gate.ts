/**
 * Dondurulmus katalogla calisan PR kalite kapisi: hangi sorgular kapida, dondurulmus urun kaydi ve
 * bir benchmark kosusundan o kaydin cikarilmasi. Saf; veritabani yok.
 *
 * Canli katalog degisimi algoritma gerilemesiyle karismasin diye girdi SURUMLUDUR: urun seti
 * `fixtures/frozen-catalog.json`, beklenen sonuc `fixtures/gate-baseline.json`.
 */
import { type BenchmarkQuery, splitForQuery } from "./judge.ts";
import type { BenchmarkRun } from "./report.ts";

export interface FrozenProduct {
  title: string;
  merchant: string;
  priceKurus: number;
}

export interface FrozenCatalog {
  format: "arilla.frozen-catalog/v1";
  source: { codeRef: string; createdAt: string };
  products: FrozenProduct[];
}

/** Kategori basina (regresyon disi) kapida kosan sorgu sayisi. */
export const GATE_PER_CATEGORY = 4;

/** Butun dogrulanmis eski hatalar + her kategoriden sabit sayida dev sorgusu (holdout'a dokunulmaz). */
export function gateQueries(queries: readonly BenchmarkQuery[]): BenchmarkQuery[] {
  const taken = new Map<string, number>();
  return queries.filter((query) => {
    const split = splitForQuery(query);
    if (split === "regression") return true;
    if (split !== "dev" || query.absent) return false;
    const key = query.category ?? "";
    const n = taken.get(key) ?? 0;
    if (n >= GATE_PER_CATEGORY) return false;
    taken.set(key, n + 1);
    return true;
  });
}

/** Kosunun kapi sorgularinda dondurdugu urunler (basliga gore tekil, sirali: fark okunabilir kalsin). */
export function frozenCatalogFrom(
  run: BenchmarkRun,
  queries: readonly BenchmarkQuery[],
): FrozenCatalog {
  const wanted = new Set(gateQueries(queries).map((query) => query.id));
  const products = new Map<string, FrozenProduct>();
  for (const row of run.rows) {
    if (row.path !== "chat" || !wanted.has(row.id)) continue;
    for (const card of row.cards) {
      if (!card.title || !card.priceKurus || card.priceKurus <= 0) continue;
      products.set(card.title, {
        title: card.title,
        merchant: card.merchant ?? "bilinmeyen",
        priceKurus: card.priceKurus,
      });
    }
  }
  return {
    format: "arilla.frozen-catalog/v1",
    source: { codeRef: run.meta.codeRef, createdAt: run.meta.createdAt },
    products: [...products.values()].sort((a, b) => a.title.localeCompare(b.title, "en")),
  };
}
