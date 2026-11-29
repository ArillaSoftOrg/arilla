/**
 * Kural planinin SQL karsiligi (karar 0225): `classify.ts` ile ayni desenler, ayni asil ad.
 */
import { type SQL, sql } from "drizzle-orm";
import { accessoryHeadExpr, foldedTitleExpr } from "../text-match.ts";
import type { RuleClause } from "./types.ts";

/** `ruleHead` (TS) karsiligi: 0197 asil adi + kural setinin sifat silme deseni. */
export function ruleHeadExpr(stripPattern: string | null): SQL {
  const head = accessoryHeadExpr();
  return stripPattern === null
    ? head
    : sql`regexp_replace(${head}, ${stripPattern}::text, ' ', 'g')`;
}

function clausesOn(h: SQL, clauses: readonly RuleClause[]): SQL {
  const parts = clauses.map((c) =>
    c.unless === undefined
      ? sql`(${h} ~ ${c.match}::text)`
      : sql`(${h} ~ ${c.match}::text AND ${h} !~ ${c.unless}::text)`,
  );
  return sql`(${sql.join(parts, sql` OR `)})`;
}

/**
 * Kosullardan biri uyuyorsa TRUE; kosul yoksa null (cagiran hic uygulamaz). Asil ad satir basina BIR KEZ
 * hesaplanir (alt sorgu): PostgreSQL ayni ifadeyi kosul basina yeniden hesaplar (ortak ifade paylasimi yok).
 */
export function clausesPredicate(
  head: SQL,
  clauses: readonly RuleClause[],
  gate: string | null = null,
): SQL | null {
  if (clauses.length === 0) return null;
  const full = sql`(SELECT ${clausesOn(sql`x.h`, clauses)} FROM (SELECT ${head} AS h) x)`;
  // CASE kisa devre garantisi verir (AND'in degerlendirme sirasi planlayiciya kalir).
  return gate === null
    ? full
    : sql`(CASE WHEN ${foldedTitleExpr(sql`p.title`)} ~ ${gate}::text THEN ${full} ELSE FALSE END)`;
}

/** Kademe kolonu (2 kosullu, 1 kademe, 0 ana urun); asil ad satir basina bir kez. */
export function rankExpr(
  head: SQL,
  demote: readonly RuleClause[],
  conditional: readonly RuleClause[],
  gate: string | null = null,
): SQL {
  const arms: SQL[] = [];
  if (conditional.length > 0) arms.push(sql`WHEN ${clausesOn(sql`x.h`, conditional)} THEN 2`);
  if (demote.length > 0) arms.push(sql`WHEN ${clausesOn(sql`x.h`, demote)} THEN 1`);
  if (arms.length === 0) return sql`0::int`;
  const full = sql`(SELECT (CASE ${sql.join(arms, sql` `)} ELSE 0 END)::int FROM (SELECT ${head} AS h) x)`;
  return gate === null
    ? full
    : sql`(CASE WHEN ${foldedTitleExpr(sql`p.title`)} ~ ${gate}::text THEN ${full} ELSE 0 END)`;
}
