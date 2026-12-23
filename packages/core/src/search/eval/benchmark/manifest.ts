/**
 * Kosu manifesti (karar 0304): bir sonucu yeniden yorumlayabilmek icin hangi girdilerle olculdugu.
 * Yalniz okur; gizli deger, kullanici kimligi ve sorgu gecmisi tasimaz.
 */
import { createHash } from "node:crypto";
import type { Database } from "@arilla/db";
import { sql } from "drizzle-orm";
import { CHAT_RESULT_LIMIT, INTENT_SEARCH_TIMEOUT_MS } from "../../../chat/search-adapter.ts";
import { loadLexicon } from "../../lexicon-repository.ts";
import {
  FOREIGN_OFFER_TRUST_FACTOR,
  FOREIGN_OFFER_TRUST_FACTOR_V2,
  LOWEST_PRICE_RELEVANCE_FLOOR,
} from "../../search-sql.ts";
import { resolveSemanticIndex } from "../../semantic/active-index.ts";

export interface BenchmarkManifest {
  /** `live`: degisen uretim katalogu; `frozen`: surumlu etiketli katalog (tekrarlanabilir). */
  kind: "live" | "frozen";
  gitCommit: string;
  catalog: { fixtureSha256: string | null; publishedProducts: number | null };
  queriesSha256: string;
  lexicon: { rows: number; sha256: string };
  ruleSet: { version: number; contentHash: string } | null;
  semantic: { mode: string; modelVersion: string | null; table: string | null };
  search: Record<string, number>;
}

export const sha256 = (value: unknown): string =>
  createHash("sha256")
    .update(typeof value === "string" ? value : JSON.stringify(value))
    .digest("hex");

export async function readManifest(
  db: Database,
  input: Pick<BenchmarkManifest, "kind" | "gitCommit" | "catalog" | "queriesSha256">,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<BenchmarkManifest> {
  const lexicon = (await loadLexicon(db))
    .map((row) => `${row.kind}|${row.surface}|${row.normalized}|${row.weight}`)
    .sort();
  const rules = await db.execute<{ version: number; content_hash: string }>(
    sql`SELECT version, content_hash FROM search_rule_set WHERE state = 'active' LIMIT 1`,
  );
  const semantic = await resolveSemanticIndex(db);
  const rule = rules.rows[0];
  return {
    ...input,
    lexicon: { rows: lexicon.length, sha256: sha256(lexicon.join("\n")) },
    ruleSet: rule ? { version: Number(rule.version), contentHash: rule.content_hash } : null,
    semantic: {
      mode: env.SEMANTIC_SEARCH_MODE?.trim() || "off",
      modelVersion: semantic.index?.modelVersion ?? null,
      table: semantic.index?.table ?? null,
    },
    search: {
      chatResultLimit: CHAT_RESULT_LIMIT,
      intentTimeoutMs: INTENT_SEARCH_TIMEOUT_MS,
      foreignTrustFactor: FOREIGN_OFFER_TRUST_FACTOR,
      foreignTrustFactorV2: FOREIGN_OFFER_TRUST_FACTOR_V2,
      lowestPriceRelevanceFloor: LOWEST_PRICE_RELEVANCE_FLOOR,
    },
  };
}
