/**
 * Baslik sinifi (karar 0225): plan + baslik -> ana / kademe / kosullu / eleme. Anlamsal-yalniz, hybrid ve
 * golge yollari bunu; metin yolu ayni desenlerin SQL karsiligini (`sql.ts`) kullanir.
 */
import { foldForMatch } from "../text-match.ts";
import { ruleHead, ruleHeadStripPattern } from "./title-head.ts";
import type { QueryRulePlan, RuleClause, RuleSnapshot, TitleOutcome } from "./types.ts";

const regexCache = new Map<string, RegExp>();
const REGEX_CACHE_LIMIT = 2_000;

function regex(pattern: string): RegExp {
  let re = regexCache.get(pattern);
  if (!re) {
    if (regexCache.size >= REGEX_CACHE_LIMIT) regexCache.clear();
    re = new RegExp(pattern);
    regexCache.set(pattern, re);
  }
  return re;
}

export function clausesMatch(head: string, clauses: readonly RuleClause[]): boolean {
  return clauses.some(
    (c) => regex(c.match).test(head) && (c.unless === undefined || !regex(c.unless).test(head)),
  );
}

const stripCache = new WeakMap<RuleSnapshot, string | null>();

/** Kural setinin Turkce sinif govdeleri -> sifat silme deseni (surum basina bir kez). */
export function stripPatternOf(snapshot: RuleSnapshot): string | null {
  if (stripCache.has(snapshot)) return stripCache.get(snapshot) ?? null;
  const stems = snapshot.classes.flatMap((c) =>
    c.surfaces
      .filter((s) => s.lang === "tr" && s.match === "stem" && !s.text.includes(" "))
      .map((s) => s.text),
  );
  const pattern = ruleHeadStripPattern(stems);
  stripCache.set(snapshot, pattern);
  return pattern;
}

export function titleOutcome(
  title: string,
  plan: QueryRulePlan,
  snapshot: RuleSnapshot,
): TitleOutcome {
  if (plan.exclude.length === 0 && plan.demote.length === 0 && plan.conditional.length === 0) {
    return "main";
  }
  // On suzgec (SQL ile ayni): sinif atomu yoksa asil ad hesaplanmaz.
  const folded = foldForMatch(title);
  const excludeOpen = plan.excludeGate === null || regex(plan.excludeGate).test(folded);
  const splitOpen = plan.splitGate === null || regex(plan.splitGate).test(folded);
  if (!excludeOpen && !splitOpen) return "main";
  const head = ruleHead(title, stripPatternOf(snapshot));
  if (excludeOpen && clausesMatch(head, plan.exclude)) return "exclude";
  if (splitOpen && clausesMatch(head, plan.conditional)) return "conditional";
  if (splitOpen && clausesMatch(head, plan.demote)) return "demote";
  return "main";
}
