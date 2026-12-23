/**
 * Aksesuar/negatif kural kapisi (karar 0225): arama yollarinin TEK giris noktasi.
 *
 * `SEARCH_RULES_MODE=off` (varsayilan): 0170/0197 davranisi birebir (`queryWantsAccessory`,
 * `looksLikeAccessory`, `accessoryTitleDemotionPattern`). `on`: kural seti plani; metin yolu `ruleSqlFor`,
 * anlamsal/hybrid yolu `accessoryGuardFor` kullanir; ikisi ayni desenlerden uretilir.
 */
import { type SQL, sql } from "drizzle-orm";
import { looksLikeAccessory, queryWantsAccessory } from "../semantic/accessory-guard.ts";
import { BUILTIN_RULE_SNAPSHOT } from "./builtin.ts";
import { stripPatternOf, titleOutcome } from "./classify.ts";
import { type SearchRulesMode, searchRulesMode, titleAuditMode } from "./config.ts";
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
  const key = `${snapshot.version}\u0000${options.role ?? ""}\u0000${options.demoteOtherClasses ? 1 : 0}${options.demoteBareDevice ? 1 : 0}\u0000${text}`;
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
  const plan = ruleplanFor(text, {
    role,
    // Karar 0299: bos cihaz kademesi kalite bayragiyla; "diger siniflar" ayri, varsayilan kapali
    // (uretim olcumu: "telefon tutucu" icin arac tutucularinin kendisini de asagi itti).
    demoteBareDevice: env.SEARCH_QUALITY_V2?.trim().toLowerCase() === "on",
    demoteOtherClasses: env.SEARCH_OTHER_CLASS_DEMOTION?.trim().toLowerCase() === "on",
  });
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

/**
 * Bas turu TAM CIHAZ olan sorgu turleri: denetim yalniz bunlarda ana urun testi sayilir (karar 0261).
 * "main" = bitmis cihazin kendisi; klavye/fare gibi cevre birimi turlerinde "main" anlamsizdir, o yuzden
 * onlar (ve olculmeyen turler) listeye girmez. Yeni tur eklemek once olcum ister.
 */
export const TITLE_AUDIT_DEVICE_TYPES: ReadonlySet<string> = new Set(["laptop"]);
/** Bu guvenin altindaki denetim sonucu yok sayilir. */
export const TITLE_AUDIT_MIN_CONFIDENCE = 0.8;

/**
 * Denetime gore ana urun degil (parca/aksesuar/diger) ise 2 (kosullu eleme kademesi), degilse 0.
 * Satir yoksa, baslik denetimden sonra degistiyse (md5) ya da guven dusukse 0: denetimsiz urun
 * davranisi degismez. `TITLE_AUDIT_MODE=on`, kural kipi `main` ve bas tur listedeyse; aksi halde null.
 */
export function titleAuditRankExpr(
  rules: RuleSql,
  env: Readonly<Record<string, string | undefined>> = process.env,
): SQL | null {
  if (titleAuditMode(env) !== "on") return null;
  if (rules.plan.mode !== "main" || rules.plan.headType === null) return null;
  if (!TITLE_AUDIT_DEVICE_TYPES.has(rules.plan.headType)) return null;
  return sql`(CASE WHEN EXISTS (
      SELECT 1 FROM product_title_type tt
      WHERE tt.product_id = p.id AND tt.product_role <> 'main'
        AND tt.type_confidence >= ${TITLE_AUDIT_MIN_CONFIDENCE}
        AND tt.title_hash = md5(p.title)
    ) THEN 2 ELSE 0 END)::int`;
}

/** Denetim kademe-2'sini eleyebilmek icin havuzda en az bu kadar ana urun (kural motoruyla ayni esik). */
export const TITLE_AUDIT_MIN_MAIN_IN_POOL = 10;
