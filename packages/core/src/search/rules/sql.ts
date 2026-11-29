/**
 * Kural planinin SQL karsiligi (karar 0225): `classify.ts` ile ayni desenler, ayni asil ad.
 */
import { type SQL, sql } from "drizzle-orm";
import { accessoryHeadExpr } from "../text-match.ts";
import type { RuleClause } from "./types.ts";

/** `ruleHead` (TS) karsiligi: 0197 asil adi + kural setinin sifat silme deseni. */
export function ruleHeadExpr(stripPattern: string | null): SQL {
  const head = accessoryHeadExpr();
  return stripPattern === null
    ? head
    : sql`regexp_replace(${head}, ${stripPattern}::text, ' ', 'g')`;
}

/** Kosullardan biri uyuyorsa TRUE; kosul yoksa null (cagiran hic uygulamaz). */
export function clausesPredicate(head: SQL, clauses: readonly RuleClause[]): SQL | null {
  if (clauses.length === 0) return null;
  const parts = clauses.map((c) =>
    c.unless === undefined
      ? sql`(${head} ~ ${c.match}::text)`
      : sql`(${head} ~ ${c.match}::text AND ${head} !~ ${c.unless}::text)`,
  );
  return sql`(${sql.join(parts, sql` OR `)})`;
}
