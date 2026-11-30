/**
 * Kural seti veritabani katmani (karar 0225, migration 0122).
 *
 * - Istek yolu yalniz `search_rule_set` etkin satirini okur (`syncRuleSnapshot`): en fazla
 *   `RULE_SYNC_INTERVAL_MS`'de bir tek satirlik surum sorgusu; surum degistiyse derlenmis anlik goruntu
 *   okunur ve `setCurrentRuleSnapshot` ile surec geneline yayilir. Tablo yoksa (migration oncesi), etkin
 *   surum yoksa ya da okuma hatasinda yerlesik set (surum 0) kalir; arama asla dusmez.
 * - Taslak tablolardan anlik goruntu (`draftSnapshot`), dogrulama (`validateSnapshot`) ve icerik ozeti
 *   (`snapshotHash`) yonetim yayinida kullanilir.
 * - Sayaclar (`countRulePlan`): surec icinde toplanir, en fazla dakikada bir `search_rule_day`'e eklenir;
 *   sorgu metni yazilmaz.
 */
import { createHash } from "node:crypto";
import {
  type Database,
  getDatabase,
  searchNegativeRule,
  searchRuleClass,
  searchRuleSet,
  searchRuleSurface,
  searchRuleType,
} from "@arilla/db";
import { eq, sql } from "drizzle-orm";
import { BUILTIN_RULE_SNAPSHOT } from "./builtin.ts";
import { stripPatternOf } from "./classify.ts";
import {
  anyClassClauses,
  B,
  E,
  globalClauses,
  SURFACE_TEXT,
  typeAtoms,
  typedClauses,
  typedClausesTagged,
} from "./compile.ts";
import { currentRuleSnapshot, setCurrentRuleSnapshot } from "./guard.ts";
import {
  ACCESSORY_KINDS,
  type AccessoryKind,
  type NegativeRule,
  type QueryRulePlan,
  RULE_BEHAVIORS,
  RULE_LANGS,
  type RuleBehavior,
  type RuleClass,
  type RuleSnapshot,
  type RuleSurface,
  type RuleType,
  SURFACE_MATCHES,
  SURFACE_STRENGTHS,
} from "./types.ts";

export const RULE_SYNC_INTERVAL_MS = 30_000;
const COUNTER_FLUSH_MS = 60_000;
const MAX_PATTERN_LENGTH = 8_000;

function isMissingTable(error: unknown): boolean {
  const code = (e: unknown) => (e as { code?: unknown } | null | undefined)?.code;
  return code(error) === "42P01" || code((error as { cause?: unknown } | null)?.cause) === "42P01";
}

// --- dogrulama --------------------------------------------------------------------------------

export class RuleSetValidationError extends Error {
  readonly issues: string[];
  constructor(issues: string[]) {
    super(`kural seti gecersiz: ${issues.slice(0, 5).join("; ")}`);
    this.name = "RuleSetValidationError";
    this.issues = issues;
  }
}

const ID = /^[a-z][a-z0-9_]{1,39}$/;

function isSurface(value: unknown, withStrength: boolean): boolean {
  const s = value as Partial<RuleSurface> | null;
  return (
    !!s &&
    typeof s.text === "string" &&
    SURFACE_TEXT.test(s.text) &&
    (RULE_LANGS as readonly string[]).includes(s.lang as string) &&
    (SURFACE_MATCHES as readonly string[]).includes(s.match as string) &&
    (s.match !== "suffix" || !s.text.includes(" ")) &&
    (!withStrength || (SURFACE_STRENGTHS as readonly string[]).includes(s.strength as string))
  );
}

/** Kural setinin butun olasi kosullari (yayin dogrulamasi ve POSIX denetimi icin). */
export function allClausePatterns(snapshot: RuleSnapshot): string[] {
  const classes = new Map(snapshot.classes.map((c) => [c.id, c]));
  const types = new Map(snapshot.types.map((t) => [t.id, t]));
  const out = new Set<string>();
  for (const cls of snapshot.classes) for (const c of anyClassClauses(cls)) out.add(c.match);
  for (const rule of snapshot.rules) {
    const cls = classes.get(rule.classId);
    if (!cls) continue;
    const type = rule.typeId === null ? null : types.get(rule.typeId);
    const clauses = type ? typedClauses(cls, type) : rule.typeId === null ? globalClauses(cls) : [];
    for (const c of clauses) {
      out.add(c.match);
      if (c.unless) out.add(c.unless);
    }
  }
  const strip = stripPatternOf(snapshot);
  if (strip) out.add(strip);
  return [...out];
}

/** Yapi + desen denetimi; hata listesi bossa gecerli. POSIX denetimi ayrica `checkPatternsInDb`. */
export function validateSnapshot(snapshot: RuleSnapshot): string[] {
  const issues: string[] = [];
  const typeIds = new Set<string>();
  for (const t of snapshot.types) {
    if (!ID.test(t.id)) issues.push(`tur kimligi: ${t.id}`);
    if (typeIds.has(t.id)) issues.push(`tur tekrar: ${t.id}`);
    typeIds.add(t.id);
    if (t.surfaces.length === 0) issues.push(`tur yuzeysiz: ${t.id}`);
    for (const s of t.surfaces)
      if (!isSurface(s, false)) issues.push(`tur yuzeyi: ${t.id}/${s.text}`);
  }
  const classIds = new Set<string>();
  for (const c of snapshot.classes) {
    if (!ID.test(c.id)) issues.push(`sinif kimligi: ${c.id}`);
    if (classIds.has(c.id)) issues.push(`sinif tekrar: ${c.id}`);
    classIds.add(c.id);
    if (!(ACCESSORY_KINDS as readonly string[]).includes(c.kind))
      issues.push(`sinif turu: ${c.id}`);
    if (c.surfaces.length === 0) issues.push(`sinif yuzeysiz: ${c.id}`);
    for (const s of c.surfaces)
      if (!isSurface(s, true)) issues.push(`sinif yuzeyi: ${c.id}/${s.text}`);
  }
  const pairs = new Set<string>();
  for (const r of snapshot.rules) {
    const key = `${r.typeId ?? "*"}:${r.classId}`;
    if (pairs.has(key)) issues.push(`kural tekrar: ${key}`);
    pairs.add(key);
    if (!classIds.has(r.classId)) issues.push(`kural sinifi yok: ${key}`);
    if (r.typeId !== null && !typeIds.has(r.typeId)) issues.push(`kural turu yok: ${key}`);
    if (!(RULE_BEHAVIORS as readonly string[]).includes(r.behavior))
      issues.push(`davranis: ${key}`);
    if (r.behavior === "conditional_exclude" && !(Number(r.minMainInPool) >= 1)) {
      issues.push(`kosullu kuralda esik yok: ${key}`);
    }
    if (r.typeId === null) {
      const cls = snapshot.classes.find((c) => c.id === r.classId);
      if (cls && !cls.surfaces.some((s) => s.strength === "strong")) {
        issues.push(`global kural guclu yuzey ister: ${key}`);
      }
    }
    // Cakisma: sinif yuzeyi turun kendi adiysa ("koltuk" turunde "koltuk" sinifi) her ana urun aksesuar olur.
    const type = snapshot.types.find((t) => t.id === r.typeId);
    const cls = snapshot.classes.find((c) => c.id === r.classId);
    if (type && cls) {
      const typeTexts = new Set(type.surfaces.map((s) => s.text));
      for (const s of cls.surfaces)
        if (typeTexts.has(s.text)) issues.push(`cakisma: ${key}/${s.text}`);
    }
  }
  if (issues.length > 0) return issues;
  for (const pattern of allClausePatterns(snapshot)) {
    if (pattern.length > MAX_PATTERN_LENGTH) issues.push(`desen cok uzun (${pattern.length})`);
    try {
      new RegExp(pattern);
    } catch {
      issues.push(`desen JS'de derlenmiyor: ${pattern.slice(0, 60)}`);
    }
  }
  return issues;
}

/** Desenlerin PostgreSQL'de (POSIX ERE) derlendigini dogrular; derlenmeyen varsa hata firlatir. */
export async function checkPatternsInDb(db: Database, snapshot: RuleSnapshot): Promise<void> {
  const patterns = allClausePatterns(snapshot);
  if (patterns.length === 0) return;
  await db.execute(sql`SELECT bool_and('' ~ p) FROM unnest(${sql.param(patterns)}::text[]) AS p`);
}

/** Kararli icerik ozeti: ayni kural seti ayni ozeti verir (surum ve kaynak haric). */
export function snapshotHash(snapshot: RuleSnapshot): string {
  const canonical = {
    types: [...snapshot.types]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((t) => ({
        id: t.id,
        surfaces: [...t.surfaces].map((s) => `${s.lang}|${s.match}|${s.text}`).sort(),
      })),
    classes: [...snapshot.classes]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((c) => ({
        id: c.id,
        kind: c.kind,
        surfaces: [...c.surfaces].map((s) => `${s.lang}|${s.match}|${s.strength}|${s.text}`).sort(),
      })),
    rules: [...snapshot.rules]
      .map((r) => `${r.typeId ?? "*"}|${r.classId}|${r.behavior}|${r.minMainInPool ?? ""}`)
      .sort(),
  };
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}

// --- anlik goruntu: derlenmis JSON <-> RuleSnapshot -------------------------------------------

/** `search_rule_set.compiled` icerigi (surum alani satirdan gelir). */
/**
 * `search_rule_set.compiled` icerigi (surum alani satirdan gelir). `product_role`: urun rolu toplu isinin
 * (Python, `services/ingest/search_rules`) kullandigi HAZIR desenler; Python derleyiciyi tekrar yazmaz.
 * Sorgusuz rol icin `no_type` kaniti KULLANILMAZ ("Deri Omuz Cantasi" laptop aksesuari degildir).
 */
export function toCompiled(snapshot: RuleSnapshot): Record<string, unknown> {
  const types = new Map(snapshot.types.map((t) => [t.id, t]));
  const classes = new Map(snapshot.classes.map((c) => [c.id, c]));
  const productRole = snapshot.rules.flatMap((rule) => {
    const cls = classes.get(rule.classId);
    if (!cls) return [];
    const type = rule.typeId === null ? null : types.get(rule.typeId);
    const clauses =
      rule.typeId === null
        ? globalClauses(cls).map((c) => ({ tag: "global", match: c.match }))
        : type
          ? typedClausesTagged(cls, type)
              .filter((c) => c.tag !== "no_type")
              .map((c) => ({ tag: c.tag, match: c.match }))
          : [];
    return clauses.length === 0
      ? []
      : [
          {
            rule_id: rule.id,
            type_id: rule.typeId,
            class_id: cls.id,
            class_kind: cls.kind,
            clauses,
          },
        ];
  });
  return {
    schema: 1,
    types: snapshot.types,
    classes: snapshot.classes,
    rules: snapshot.rules,
    product_role: {
      strip: stripPatternOf(snapshot),
      rules: productRole,
      // Madencilik (Python) tur basliklarini bu desenle secer; desen TS'de uretilir.
      types: snapshot.types.map((t) => ({
        type_id: t.id,
        pattern: `${B}(${typeAtoms(t).join("|")})${E}`,
      })),
    },
  };
}

export function fromCompiled(version: number, compiled: unknown): RuleSnapshot | null {
  const c = compiled as Partial<{
    schema: number;
    types: RuleType[];
    classes: RuleClass[];
    rules: NegativeRule[];
  }>;
  if (
    c?.schema !== 1 ||
    !Array.isArray(c.types) ||
    !Array.isArray(c.classes) ||
    !Array.isArray(c.rules)
  ) {
    return null;
  }
  const snapshot: RuleSnapshot = {
    version,
    source: "db",
    types: c.types,
    classes: c.classes,
    rules: c.rules,
  };
  return validateSnapshot(snapshot).length === 0 ? snapshot : null;
}

// --- taslak -------------------------------------------------------------------------------------

/** Taslak tablolardan (yalniz etkin satirlar) anlik goruntu; surum 0, kaynak db. */
export async function draftSnapshot(db: Database): Promise<RuleSnapshot> {
  const [types, classes, surfaces, rules] = await Promise.all([
    db.select().from(searchRuleType).where(eq(searchRuleType.enabled, true)),
    db.select().from(searchRuleClass).where(eq(searchRuleClass.enabled, true)),
    db.select().from(searchRuleSurface).where(eq(searchRuleSurface.enabled, true)),
    db.select().from(searchNegativeRule).where(eq(searchNegativeRule.enabled, true)),
  ]);
  const typeIds = new Set(types.map((t) => t.id));
  const classIds = new Set(classes.map((c) => c.id));
  const outTypes: RuleType[] = types
    .map((t) => ({
      id: t.id,
      surfaces: surfaces
        .filter((s) => s.typeId === t.id)
        .map((s) => ({ text: s.surface, lang: s.lang, match: s.match })),
    }))
    .filter((t) => t.surfaces.length > 0)
    .sort((a, b) => a.id.localeCompare(b.id));
  const outClasses: RuleClass[] = classes
    .map((c) => ({
      id: c.id,
      kind: c.kind as AccessoryKind,
      surfaces: surfaces
        .filter((s) => s.classId === c.id)
        .map((s) => ({ text: s.surface, lang: s.lang, match: s.match, strength: s.strength })),
    }))
    .filter((c) => c.surfaces.length > 0)
    .sort((a, b) => a.id.localeCompare(b.id));
  const liveTypes = new Set(outTypes.map((t) => t.id));
  const liveClasses = new Set(outClasses.map((c) => c.id));
  const outRules: NegativeRule[] = rules
    .filter(
      (r) =>
        classIds.has(r.classId) &&
        liveClasses.has(r.classId) &&
        (r.typeId === null || (typeIds.has(r.typeId) && liveTypes.has(r.typeId))),
    )
    .map((r) => ({
      id: `db:${r.id}`,
      typeId: r.typeId,
      classId: r.classId,
      behavior: r.behavior as RuleBehavior,
      minMainInPool: r.minMainInPool,
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
  return { version: 0, source: "db", types: outTypes, classes: outClasses, rules: outRules };
}

// --- istek yolu: etkin surum -------------------------------------------------------------------

let lastCheck = 0;
let inflight: Promise<void> | null = null;

/** Etkin surumu en fazla `RULE_SYNC_INTERVAL_MS`'de bir denetler; hata/tablo yok -> mevcut set kalir. */
export async function syncRuleSnapshot(db: Database, now: () => number = Date.now): Promise<void> {
  if (now() - lastCheck < RULE_SYNC_INTERVAL_MS) return;
  if (inflight) return inflight;
  lastCheck = now();
  inflight = (async () => {
    try {
      const head = await db.execute<{ version: number }>(
        sql`SELECT version FROM search_rule_set WHERE state = 'active' LIMIT 1`,
      );
      const version = head.rows[0] ? Number(head.rows[0].version) : null;
      if (version === null) {
        // Etkin surum geri alindi: DB'den gelen set yerlesige doner (kod ici set korunur).
        if (currentRuleSnapshot().source === "db") setCurrentRuleSnapshot(BUILTIN_RULE_SNAPSHOT);
      } else if (version !== currentRuleSnapshot().version) {
        const rows = await db
          .select({ compiled: searchRuleSet.compiled })
          .from(searchRuleSet)
          .where(eq(searchRuleSet.version, version));
        const snapshot = rows[0] ? fromCompiled(version, rows[0].compiled) : null;
        // Bozuk derlenmis icerik: yerlesik sete dus (yayin dogrulamasi bunu engeller; savunma).
        setCurrentRuleSnapshot(snapshot ?? BUILTIN_RULE_SNAPSHOT);
      }
    } catch (error) {
      if (!isMissingTable(error)) {
        console.warn("[rules] etkin kural seti okunamadi; mevcut set kullaniliyor");
      }
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

/** Testler ve yayin sonrasi: bir sonraki aramada surum hemen denetlensin. */
export function resetRuleSync(): void {
  lastCheck = 0;
}

// --- sayaclar -----------------------------------------------------------------------------------

export type RulePath = "text" | "semantic" | "hybrid" | "shadow";

const counters = new Map<string, number>();
let lastFlush = Date.now();
let flushTimer: ReturnType<typeof setTimeout> | null = null;
/**
 * Sayac yazimi HAVUZ baglantisiyla, aramanin baglantisi/islemi ile ASLA: arama cogu yolda bir islem
 * icinde calisir (sohbet/fallback saglayicisi `tx` verir). Islem tutamaci saklaninca zamanlayici kapanmis
 * isleme yaziyordu ("sayaclar yazilamadi", uretim 30 Kas); islem icinde yazim hatasi ise aramanin
 * islemini bozabilirdi. Testler `setRuleCounterDatabase` ile degistirir.
 */
let counterDatabase: () => Database = getDatabase;

export function setRuleCounterDatabase(provider: () => Database): void {
  counterDatabase = provider;
}

/**
 * Sayac varken en gec `COUNTER_FLUSH_MS` sonra yazim (zamanlayici; arama istegi beklemez, az trafikte ve
 * yeniden baslatmada sayac kaybi en fazla bir pencere). `unref`: surecin kapanmasini engellemez.
 */
function scheduleFlush(): void {
  if (flushTimer !== null) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    try {
      void flushRuleCounters(counterDatabase(), true).catch(() => undefined);
    } catch {
      // Veritabani yapilandirmasi yok (or. birim testi): sayac bellekte kalir.
    }
  }, COUNTER_FLUSH_MS);
  flushTimer.unref?.();
}

function bump(key: string): void {
  counters.set(key, (counters.get(key) ?? 0) + 1);
}

/** Plan basina: kip, olumsuzluk/ozellik/istek ve uygulanan her kural (sorgu metni yok). */
export function countRulePlan(plan: QueryRulePlan, path: RulePath): void {
  const v = plan.snapshotVersion;
  bump(`${v}\u0000\u0000${path}\u0000mode_${plan.mode}`);
  if (plan.negated.length > 0) bump(`${v}\u0000\u0000${path}\u0000negated`);
  if (plan.feature.length > 0) bump(`${v}\u0000\u0000${path}\u0000feature_mention`);
  if (plan.requested.length > 0) bump(`${v}\u0000\u0000${path}\u0000requested`);
  for (const id of plan.ruleIds) bump(`${v}\u0000${id}\u0000${path}\u0000applied`);
  scheduleFlush();
}

export async function flushRuleCounters(db: Database, force = false): Promise<number> {
  if (counters.size === 0) return 0;
  if (!force && Date.now() - lastFlush < COUNTER_FLUSH_MS) return 0;
  const entries = [...counters.entries()];
  counters.clear();
  lastFlush = Date.now();
  const versions: number[] = [];
  const ruleIds: string[] = [];
  const paths: string[] = [];
  const outcomes: string[] = [];
  const counts: number[] = [];
  for (const [key, n] of entries) {
    const [version, ruleId, path, outcome] = key.split("\u0000") as [
      string,
      string,
      string,
      string,
    ];
    versions.push(Number(version));
    ruleIds.push(ruleId.slice(0, 80));
    paths.push(path);
    outcomes.push(outcome);
    counts.push(n);
  }
  try {
    await db.execute(sql`
      INSERT INTO search_rule_day (day, rule_set_version, rule_id, path, outcome, n)
      SELECT (now() AT TIME ZONE 'UTC')::date, v, r, p, o, n
      FROM unnest(${sql.param(versions)}::int[], ${sql.param(ruleIds)}::text[], ${sql.param(paths)}::text[],
                  ${sql.param(outcomes)}::text[], ${sql.param(counts)}::bigint[]) AS u(v, r, p, o, n)
      ON CONFLICT (day, rule_set_version, rule_id, path, outcome)
      DO UPDATE SET n = search_rule_day.n + EXCLUDED.n`);
  } catch (error) {
    if (!isMissingTable(error)) console.warn("[rules] sayaclar yazilamadi");
  }
  return entries.length;
}
