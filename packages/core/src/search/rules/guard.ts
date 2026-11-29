/**
 * Aksesuar/negatif kural kapisi (karar 0225): arama yollarinin TEK giris noktasi.
 *
 * `SEARCH_RULES_MODE=off` (varsayilan): 0170/0197 davranisi birebir (`queryWantsAccessory`,
 * `looksLikeAccessory`, `accessoryTitleDemotionPattern`). `on`: kural seti plani; metin yolu `ruleSqlFor`,
 * anlamsal/hybrid yolu `accessoryGuardFor` kullanir; ikisi ayni desenlerden uretilir.
 */
import type { SQL } from "drizzle-orm";
import { looksLikeAccessory, queryWantsAccessory } from "../semantic/accessory-guard.ts";
import { BUILTIN_RULE_SNAPSHOT } from "./builtin.ts";
import { stripPatternOf, titleOutcome } from "./classify.ts";
import { type SearchRulesMode, searchRulesMode } from "./config.ts";
import { type PlanOptions, planQuery } from "./plan.ts";
import { clausesPredicate, rankExpr, ruleHeadExpr } from "./sql.ts";
import type { QueryRulePlan, RuleSnapshot } from "./types.ts";

let current: RuleSnapshot = BUILTIN_RULE_SNAPSHOT;

/** Etkin kural seti (DB yukleyicisi gunceller; yoksa yerlesik set). */
export function currentRuleSnapshot(): RuleSnapshot {
  return current;
}

export function setCurrentRuleSnapshot(snapshot: RuleSnapshot): void {
  if (snapshot !== current) {
    current = snapshot;
    planCache.clear();
  }
}

const PLAN_CACHE_LIMIT = 1_000;
const planCache = new Map<string, QueryRulePlan>();

/** Sorgu plani (surec ici, surum anahtarli kucuk onbellek). */
export function ruleplanFor(text: string, options: PlanOptions = {}): QueryRulePlan {
  const snapshot = current;
  const key = `${snapshot.version}\u0000${options.role ?? ""}\u0000${text}`;
  const cached = planCache.get(key);
  if (cached) return cached;
  const plan = planQuery(text, snapshot, options);
  if (planCache.size >= PLAN_CACHE_LIMIT) planCache.clear();
  planCache.set(key, plan);
  return plan;
}

export interface AccessoryGuard {
  mode: SearchRulesMode;
  plan: QueryRulePlan | null;
  /** Koruma uygulanir mi (anlamsal-yalniz aday reddi, hybrid aşağı tasima). */
  guard: boolean;
  /** Baslik ana urun degil (kademe, kosullu ya da eleme). */
  isAccessoryTitle(title: string): boolean;
  /** Baslik kesin elenir (yalniz `on`). */
  isExcludedTitle(title: string): boolean;
}

export function accessoryGuardFor(
  text: string,
  role?: PlanOptions["role"],
  env: Readonly<Record<string, string | undefined>> = process.env,
): AccessoryGuard {
  const mode = searchRulesMode(env);
  if (mode !== "on") {
    const guard = !queryWantsAccessory(text) && role !== "accessory" && role !== "part";
    return {
      mode,
      plan: mode === "shadow" ? ruleplanFor(text, { role }) : null,
      guard,
      isAccessoryTitle: looksLikeAccessory,
      isExcludedTitle: () => false,
    };
  }
  const snapshot = current;
  const plan = ruleplanFor(text, { role });
  const active = plan.demote.length + plan.conditional.length + plan.exclude.length > 0;
  return {
    mode,
    plan,
    guard: active,
    isAccessoryTitle: (title) => titleOutcome(title, plan, snapshot) !== "main",
    isExcludedTitle: (title) => titleOutcome(title, plan, snapshot) === "exclude",
  };
}

export interface RuleSql {
  plan: QueryRulePlan;
  /** Asil ad ifadesi (kademe/eleme bununla denetlenir). */
  head: SQL;
  demote: SQL | null;
  conditional: SQL | null;
  exclude: SQL | null;
  minMainInPool: number | null;
}

/** Metin yolu: `on` degilse null (cagiran 0197 desenini kullanir). */
export function ruleSqlFor(
  text: string,
  role?: PlanOptions["role"],
  env: Readonly<Record<string, string | undefined>> = process.env,
): RuleSql | null {
  if (searchRulesMode(env) !== "on") return null;
  const snapshot = current;
  const plan = ruleplanFor(text, { role });
  const head = ruleHeadExpr(stripPatternOf(snapshot));
  return {
    plan,
    head,
    demote: clausesPredicate(head, plan.demote, plan.splitGate),
    conditional: clausesPredicate(head, plan.conditional, plan.splitGate),
    exclude: clausesPredicate(head, plan.exclude, plan.excludeGate),
    minMainInPool: plan.minMainInPool,
  };
}

/** Aday dali bolme kosulu: kademe ya da kosullu eleme adayi (ana dalin disinda tutulur). */
export function ruleSplitPredicate(rules: RuleSql): SQL | null {
  return clausesPredicate(
    rules.head,
    [...rules.plan.demote, ...rules.plan.conditional],
    rules.plan.splitGate,
  );
}

/** Kademe kolonu: 2 kosullu eleme adayi, 1 kademe, 0 ana urun. */
export function ruleRankExpr(rules: RuleSql): SQL {
  return rankExpr(rules.head, rules.plan.demote, rules.plan.conditional, rules.plan.splitGate);
}
