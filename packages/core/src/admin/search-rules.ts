/**
 * `/yonetim/sozluk/kurallar` (karar 0225): negatif eslesme kural seti — taslak duzenleme, yayin, geri alma,
 * aday kararlari, onizleme ve sayaclar. Yetki: `dictionary.write` (sozlukle ayni).
 *
 * Taslak tablolar istek yolunu etkilemez; yalniz `publishRuleSet` yeni, dogrulanmis bir surum yazar ve onu
 * etkinlestirir. Geri alma (`activateRuleSet`) onceki bir surumu (ya da 0 = yerlesik set) etkinlestirir.
 * Her yazim `admin_audit_event`'e (once/sonra) ayni islemde yazilir. Es zamanli duzenleme `row_version`
 * ile (iyimser kilit), es zamanli yayin danisma kilidiyle (`pg_advisory_xact_lock`) sira bekler.
 */
import {
  type Database,
  searchNegativeRule,
  searchRuleCandidate,
  searchRuleClass,
  searchRuleSet,
  searchRuleSurface,
  searchRuleType,
} from "@arilla/db";
import { and, desc, eq, sql } from "drizzle-orm";
import { BUILTIN_RULE_SNAPSHOT } from "../search/rules/builtin.ts";
import { titleOutcome } from "../search/rules/classify.ts";
import { SURFACE_TEXT } from "../search/rules/compile.ts";
import { planQuery } from "../search/rules/plan.ts";
import {
  checkPatternsInDb,
  draftSnapshot,
  fromCompiled,
  RuleSetValidationError,
  resetRuleSync,
  snapshotHash,
  toCompiled,
  validateSnapshot,
} from "../search/rules/repository.ts";
import {
  ACCESSORY_KINDS,
  type AccessoryKind,
  type QueryRulePlan,
  RULE_BEHAVIORS,
  RULE_LANGS,
  type RuleBehavior,
  type RuleLang,
  type RuleSnapshot,
  SURFACE_MATCHES,
  SURFACE_STRENGTHS,
  type SurfaceMatch,
  type SurfaceStrength,
  type TitleOutcome,
} from "../search/rules/types.ts";
import { foldForMatch } from "../search/text-match.ts";
import { isMissingTableError } from "./ai-quality.ts";
import { recordAdminEvent } from "./audit.ts";
import { type AdminActor, assertCapability } from "./capabilities.ts";

export { RuleSetValidationError } from "../search/rules/repository.ts";

export class RuleAdminError extends Error {
  readonly code: "invalid" | "not_found" | "conflict" | "unchanged" | "not_empty";
  constructor(code: RuleAdminError["code"], message: string) {
    super(message);
    this.name = "RuleAdminError";
    this.code = code;
  }
}

const ID = /^[a-z][a-z0-9_]{1,39}$/;
const NOTE_MAX = 200;
const PUBLISH_NOTE_MAX = 500;
const PUBLISH_LOCK = sql`SELECT pg_advisory_xact_lock(hashtext('search_rule_set'))`;

function requireId(value: unknown, label: string): string {
  if (typeof value !== "string" || !ID.test(value)) {
    throw new RuleAdminError("invalid", `${label}: küçük harf, rakam ve _ (2–40 karakter).`);
  }
  return value;
}

function optionalNote(value: unknown, max = NOTE_MAX): string | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || value.trim().length > max) {
    throw new RuleAdminError("invalid", `Not en fazla ${max} karakter.`);
  }
  return value.trim();
}

function requireOneOf<T extends string>(value: unknown, allowed: readonly T[], label: string): T {
  if (typeof value !== "string" || !(allowed as readonly string[]).includes(value)) {
    throw new RuleAdminError("invalid", `Geçersiz ${label}.`);
  }
  return value as T;
}

function requireRowVersion(value: unknown): number | undefined {
  if (value === undefined) return undefined;
  if (!Number.isSafeInteger(value) || (value as number) < 1) {
    throw new RuleAdminError("invalid", "Geçersiz satır sürümü.");
  }
  return value as number;
}

/** Yuzey katlanir ("Kılıf" -> "kilif"), bicim migration kisitiyla ayni. */
export function normalizeRuleSurface(raw: unknown): string {
  const text =
    typeof raw === "string"
      ? foldForMatch(raw.trim())
          .replace(/[^\p{L}\p{N} ]+/gu, " ")
          .replace(/\s+/g, " ")
          .trim()
      : "";
  if (!SURFACE_TEXT.test(text)) {
    throw new RuleAdminError("invalid", "Yüzey: 1–4 kelime, yalnız harf ve rakam.");
  }
  return text;
}

// --- okuma --------------------------------------------------------------------------------------

export interface RuleSetVersionRow {
  version: number;
  state: "active" | "retired";
  contentHash: string;
  ruleCount: number;
  publishedAt: Date;
  note: string | null;
}

export interface RuleCounterRow {
  ruleId: string;
  path: string;
  outcome: string;
  n: number;
}

export interface RuleAdminView {
  schemaReady: boolean;
  types: (typeof searchRuleType.$inferSelect)[];
  classes: (typeof searchRuleClass.$inferSelect)[];
  surfaces: (typeof searchRuleSurface.$inferSelect)[];
  rules: (typeof searchNegativeRule.$inferSelect)[];
  versions: RuleSetVersionRow[];
  activeVersion: number;
  /** Taslak etkin surumden farkli mi (yayinlanacak degisiklik var). */
  draftChanged: boolean;
  draftIssues: string[];
  candidates: (typeof searchRuleCandidate.$inferSelect)[];
  counters: RuleCounterRow[];
}

const EMPTY_VIEW: RuleAdminView = {
  schemaReady: false,
  types: [],
  classes: [],
  surfaces: [],
  rules: [],
  versions: [],
  activeVersion: 0,
  draftChanged: false,
  draftIssues: [],
  candidates: [],
  counters: [],
};

export async function getRuleAdminView(db: Database, counterDays = 7): Promise<RuleAdminView> {
  try {
    const since = new Date(Date.now() - counterDays * 86_400_000).toISOString().slice(0, 10);
    const [types, classes, surfaces, rules, versions, candidates, counters] = await Promise.all([
      db.select().from(searchRuleType).orderBy(searchRuleType.id),
      db.select().from(searchRuleClass).orderBy(searchRuleClass.id),
      db.select().from(searchRuleSurface).orderBy(searchRuleSurface.id),
      db
        .select()
        .from(searchNegativeRule)
        .orderBy(searchNegativeRule.typeId, searchNegativeRule.classId),
      db
        .select({
          version: searchRuleSet.version,
          state: searchRuleSet.state,
          contentHash: searchRuleSet.contentHash,
          ruleCount: searchRuleSet.ruleCount,
          publishedAt: searchRuleSet.publishedAt,
          note: searchRuleSet.note,
        })
        .from(searchRuleSet)
        .orderBy(desc(searchRuleSet.version))
        .limit(30),
      db
        .select()
        .from(searchRuleCandidate)
        .where(eq(searchRuleCandidate.status, "proposed"))
        .orderBy(desc(searchRuleCandidate.score))
        .limit(50),
      db.execute<{ rule_id: string; path: string; outcome: string; n: string }>(sql`
        SELECT rule_id, path, outcome, sum(n)::text AS n FROM search_rule_day
        WHERE day >= ${since}::date GROUP BY 1, 2, 3 ORDER BY sum(n) DESC LIMIT 200`),
    ]);
    const active = versions.find((v) => v.state === "active");
    const draft = await draftSnapshot(db);
    const draftEmpty = draft.rules.length === 0;
    return {
      schemaReady: true,
      types,
      classes,
      surfaces,
      rules,
      versions,
      activeVersion: active?.version ?? 0,
      draftChanged: !draftEmpty && snapshotHash(draft) !== (active?.contentHash ?? ""),
      draftIssues: draftEmpty ? [] : validateSnapshot(draft),
      candidates,
      counters: counters.rows.map((r) => ({
        ruleId: r.rule_id,
        path: r.path,
        outcome: r.outcome,
        n: Number(r.n),
      })),
    };
  } catch (error) {
    if (isMissingTableError(error)) return EMPTY_VIEW;
    throw error;
  }
}

// --- onizleme (DB'siz) --------------------------------------------------------------------------

export interface RulePreview {
  plan: QueryRulePlan;
  titles: { title: string; outcome: TitleOutcome }[];
}

/** Sorgu plani ve ornek basliklarin sonucu (model yok, katalog sorgusu yok). */
export function previewRules(
  snapshot: RuleSnapshot,
  query: string,
  titles: readonly string[] = [],
): RulePreview {
  const plan = planQuery(query.slice(0, 200), snapshot);
  return {
    plan,
    titles: titles
      .slice(0, 20)
      .map((title) => title.slice(0, 300))
      .filter((title) => title.trim() !== "")
      .map((title) => ({ title, outcome: titleOutcome(title, plan, snapshot) })),
  };
}

/** Onizleme icin taslak (bos/gecersizse null) ve etkin set. */
export async function previewSnapshots(
  db: Database,
): Promise<{ draft: RuleSnapshot | null; active: RuleSnapshot }> {
  try {
    const draft = await draftSnapshot(db);
    const rows = await db
      .select({ version: searchRuleSet.version, compiled: searchRuleSet.compiled })
      .from(searchRuleSet)
      .where(eq(searchRuleSet.state, "active"));
    const row = rows[0];
    const active = row
      ? (fromCompiled(row.version, row.compiled) ?? BUILTIN_RULE_SNAPSHOT)
      : BUILTIN_RULE_SNAPSHOT;
    const usable = draft.rules.length > 0 && validateSnapshot(draft).length === 0;
    return { draft: usable ? draft : null, active };
  } catch (error) {
    if (isMissingTableError(error)) return { draft: null, active: BUILTIN_RULE_SNAPSHOT };
    throw error;
  }
}

// --- yazim ----------------------------------------------------------------------------------------

/** Yerlesik seti taslaga kopyalar; yalniz taslak tamamen bossa (ustune yazmaz). */
export async function importBuiltinRules(
  db: Database,
  actor: AdminActor,
  input: { confirm: unknown },
): Promise<{ types: number; classes: number; surfaces: number; rules: number }> {
  assertCapability(actor, "dictionary.write");
  if (input.confirm !== "yerlesik") {
    throw new RuleAdminError("invalid", "Onay için 'yerlesik' yazın.");
  }
  const snapshot = BUILTIN_RULE_SNAPSHOT;
  return db.transaction(async (tx) => {
    await tx.execute(PUBLISH_LOCK);
    const by = actor.userId;
    // Yalniz eksikler eklenir: panelde degistirilen ya da kapatilan satira dokunulmaz.
    const types = await tx
      .insert(searchRuleType)
      .values(snapshot.types.map((t) => ({ id: t.id, updatedBy: by })))
      .onConflictDoNothing()
      .returning({ id: searchRuleType.id });
    const classes = await tx
      .insert(searchRuleClass)
      .values(snapshot.classes.map((c) => ({ id: c.id, kind: c.kind, updatedBy: by })))
      .onConflictDoNothing()
      .returning({ id: searchRuleClass.id });
    const surfaces = [
      ...snapshot.types.flatMap((t) =>
        t.surfaces.map((s) => ({
          typeId: t.id,
          lang: s.lang,
          surface: s.text,
          match: s.match,
          strength: "weak" as const,
          source: "builtin" as const,
        })),
      ),
      ...snapshot.classes.flatMap((c) =>
        c.surfaces.map((s) => ({
          classId: c.id,
          lang: s.lang,
          surface: s.text,
          match: s.match,
          strength: s.strength,
          source: "builtin" as const,
        })),
      ),
    ];
    const addedSurfaces = await tx
      .insert(searchRuleSurface)
      .values(surfaces)
      .onConflictDoNothing()
      .returning({ id: searchRuleSurface.id });
    const rules = await tx
      .insert(searchNegativeRule)
      .values(
        snapshot.rules.map((r) => ({
          typeId: r.typeId,
          classId: r.classId,
          behavior: r.behavior,
          minMainInPool: r.minMainInPool ?? null,
          source: "builtin" as const,
          updatedBy: by,
        })),
      )
      .onConflictDoNothing()
      .returning({ id: searchNegativeRule.id });
    const counts = {
      types: types.length,
      classes: classes.length,
      surfaces: addedSurfaces.length,
      rules: rules.length,
    };
    await recordAdminEvent(tx, {
      actor,
      action: "search_rules.import",
      targetType: "search_rule",
      targetId: "builtin",
      before: null,
      after: counts,
    });
    return counts;
  });
}

export interface SaveRuleTypeInput {
  id: unknown;
  enabled?: unknown;
  note?: unknown;
  rowVersion?: unknown;
}

export async function saveRuleType(
  db: Database,
  actor: AdminActor,
  input: SaveRuleTypeInput,
): Promise<void> {
  assertCapability(actor, "dictionary.write");
  const id = requireId(input.id, "Tür");
  const enabled = input.enabled === undefined ? true : input.enabled === true;
  const note = optionalNote(input.note);
  const rowVersion = requireRowVersion(input.rowVersion);
  await db.transaction(async (tx) => {
    const before = (
      await tx.select().from(searchRuleType).where(eq(searchRuleType.id, id)).for("update")
    )[0];
    if (before && rowVersion !== undefined && before.rowVersion !== rowVersion) {
      throw new RuleAdminError("conflict", "Satır başka bir sekmede değişti; sayfayı yenile.");
    }
    if (before) {
      await tx
        .update(searchRuleType)
        .set({
          enabled,
          note,
          rowVersion: before.rowVersion + 1,
          updatedBy: actor.userId,
          updatedAt: new Date(),
        })
        .where(eq(searchRuleType.id, id));
    } else {
      await tx.insert(searchRuleType).values({ id, enabled, note, updatedBy: actor.userId });
    }
    await recordAdminEvent(tx, {
      actor,
      action: "search_rules.save",
      targetType: "search_rule",
      targetId: `type:${id}`,
      before: before ? { enabled: before.enabled, note: before.note } : null,
      after: { enabled, note },
    });
  });
}

export interface SaveRuleClassInput extends SaveRuleTypeInput {
  kind: unknown;
}

export async function saveRuleClass(
  db: Database,
  actor: AdminActor,
  input: SaveRuleClassInput,
): Promise<void> {
  assertCapability(actor, "dictionary.write");
  const id = requireId(input.id, "Sınıf");
  const kind = requireOneOf<AccessoryKind>(input.kind, ACCESSORY_KINDS, "sınıf türü");
  const enabled = input.enabled === undefined ? true : input.enabled === true;
  const note = optionalNote(input.note);
  const rowVersion = requireRowVersion(input.rowVersion);
  await db.transaction(async (tx) => {
    const before = (
      await tx.select().from(searchRuleClass).where(eq(searchRuleClass.id, id)).for("update")
    )[0];
    if (before && rowVersion !== undefined && before.rowVersion !== rowVersion) {
      throw new RuleAdminError("conflict", "Satır başka bir sekmede değişti; sayfayı yenile.");
    }
    if (before) {
      await tx
        .update(searchRuleClass)
        .set({
          kind,
          enabled,
          note,
          rowVersion: before.rowVersion + 1,
          updatedBy: actor.userId,
          updatedAt: new Date(),
        })
        .where(eq(searchRuleClass.id, id));
    } else {
      await tx.insert(searchRuleClass).values({ id, kind, enabled, note, updatedBy: actor.userId });
    }
    await recordAdminEvent(tx, {
      actor,
      action: "search_rules.save",
      targetType: "search_rule",
      targetId: `class:${id}`,
      before: before ? { kind: before.kind, enabled: before.enabled, note: before.note } : null,
      after: { kind, enabled, note },
    });
  });
}

export interface AddRuleSurfaceInput {
  owner: unknown;
  ownerId: unknown;
  lang: unknown;
  surface: unknown;
  match: unknown;
  strength?: unknown;
}

export async function addRuleSurface(
  db: Database,
  actor: AdminActor,
  input: AddRuleSurfaceInput,
): Promise<{ id: number }> {
  assertCapability(actor, "dictionary.write");
  const owner = requireOneOf(input.owner, ["type", "class"] as const, "sahip");
  const ownerId = requireId(input.ownerId, owner === "type" ? "Tür" : "Sınıf");
  const lang = requireOneOf<RuleLang>(input.lang, RULE_LANGS, "dil");
  const match = requireOneOf<SurfaceMatch>(input.match, SURFACE_MATCHES, "eşleşme");
  const strength = requireOneOf<SurfaceStrength>(
    input.strength ?? "weak",
    SURFACE_STRENGTHS,
    "güç",
  );
  const surface = normalizeRuleSurface(input.surface);
  if (match === "suffix" && surface.includes(" ")) {
    throw new RuleAdminError("invalid", "Sonek eşleşmesi tek kelime olmalı.");
  }
  return db.transaction(async (tx) => {
    const exists =
      owner === "type"
        ? await tx
            .select({ id: searchRuleType.id })
            .from(searchRuleType)
            .where(eq(searchRuleType.id, ownerId))
        : await tx
            .select({ id: searchRuleClass.id })
            .from(searchRuleClass)
            .where(eq(searchRuleClass.id, ownerId));
    if (exists.length === 0) throw new RuleAdminError("not_found", "Tür/sınıf bulunamadı.");
    const inserted = await tx
      .insert(searchRuleSurface)
      .values({
        ...(owner === "type" ? { typeId: ownerId } : { classId: ownerId }),
        lang,
        surface,
        match,
        strength,
        source: "manual",
      })
      .onConflictDoNothing()
      .returning({ id: searchRuleSurface.id });
    const row = inserted[0];
    if (!row) throw new RuleAdminError("conflict", "Bu yüzey zaten var.");
    await recordAdminEvent(tx, {
      actor,
      action: "search_rules.save",
      targetType: "search_rule",
      targetId: `surface:${row.id}`,
      before: null,
      after: { owner, ownerId, lang, surface, match, strength },
    });
    return { id: row.id };
  });
}

export async function setRuleSurfaceEnabled(
  db: Database,
  actor: AdminActor,
  input: { id: unknown; enabled: unknown },
): Promise<void> {
  assertCapability(actor, "dictionary.write");
  if (!Number.isSafeInteger(input.id) || (input.id as number) < 1) {
    throw new RuleAdminError("invalid", "Geçersiz yüzey.");
  }
  const id = input.id as number;
  const enabled = input.enabled === true;
  await db.transaction(async (tx) => {
    const updated = await tx
      .update(searchRuleSurface)
      .set({ enabled })
      .where(eq(searchRuleSurface.id, id))
      .returning({ surface: searchRuleSurface.surface });
    if (!updated[0]) throw new RuleAdminError("not_found", "Yüzey bulunamadı.");
    await recordAdminEvent(tx, {
      actor,
      action: "search_rules.save",
      targetType: "search_rule",
      targetId: `surface:${id}`,
      before: { enabled: !enabled },
      after: { enabled, surface: updated[0].surface },
    });
  });
}

export interface SaveNegativeRuleInput {
  typeId: unknown;
  classId: unknown;
  behavior: unknown;
  minMainInPool?: unknown;
  enabled?: unknown;
  rowVersion?: unknown;
}

/** Tur x sinif kurali ekle/duzenle (typeId null = global). */
export async function saveNegativeRule(
  db: Database,
  actor: AdminActor,
  input: SaveNegativeRuleInput,
): Promise<void> {
  assertCapability(actor, "dictionary.write");
  const typeId =
    input.typeId === null || input.typeId === "" ? null : requireId(input.typeId, "Tür");
  const classId = requireId(input.classId, "Sınıf");
  const behavior = requireOneOf<RuleBehavior>(input.behavior, RULE_BEHAVIORS, "davranış");
  let minMainInPool: number | null = null;
  if (behavior === "conditional_exclude") {
    const k = Number(input.minMainInPool);
    if (!Number.isInteger(k) || k < 1 || k > 100) {
      throw new RuleAdminError("invalid", "Koşullu eleme için ana ürün eşiği 1–100.");
    }
    minMainInPool = k;
  }
  const enabled = input.enabled === undefined ? true : input.enabled === true;
  const rowVersion = requireRowVersion(input.rowVersion);
  await db.transaction(async (tx) => {
    const cls = await tx
      .select({ id: searchRuleClass.id })
      .from(searchRuleClass)
      .where(eq(searchRuleClass.id, classId));
    if (cls.length === 0) throw new RuleAdminError("not_found", "Sınıf bulunamadı.");
    if (typeId !== null) {
      const type = await tx
        .select({ id: searchRuleType.id })
        .from(searchRuleType)
        .where(eq(searchRuleType.id, typeId));
      if (type.length === 0) throw new RuleAdminError("not_found", "Tür bulunamadı.");
    }
    const match =
      typeId === null
        ? sql`${searchNegativeRule.typeId} IS NULL`
        : eq(searchNegativeRule.typeId, typeId);
    const before = (
      await tx
        .select()
        .from(searchNegativeRule)
        .where(and(match, eq(searchNegativeRule.classId, classId)))
        .for("update")
    )[0];
    if (before && rowVersion !== undefined && before.rowVersion !== rowVersion) {
      throw new RuleAdminError("conflict", "Kural başka bir sekmede değişti; sayfayı yenile.");
    }
    if (before) {
      await tx
        .update(searchNegativeRule)
        .set({
          behavior,
          minMainInPool,
          enabled,
          rowVersion: before.rowVersion + 1,
          updatedBy: actor.userId,
          updatedAt: new Date(),
        })
        .where(eq(searchNegativeRule.id, before.id));
    } else {
      await tx.insert(searchNegativeRule).values({
        typeId,
        classId,
        behavior,
        minMainInPool,
        enabled,
        source: "manual",
        updatedBy: actor.userId,
      });
    }
    await recordAdminEvent(tx, {
      actor,
      action: "search_rules.save",
      targetType: "search_rule",
      targetId: `rule:${typeId ?? "*"}:${classId}`,
      before: before
        ? {
            behavior: before.behavior,
            minMainInPool: before.minMainInPool,
            enabled: before.enabled,
          }
        : null,
      after: { behavior, minMainInPool, enabled },
    });
  });
}

/** Taslagi dogrular, derler ve yeni etkin surum olarak yayinlar. */
export async function publishRuleSet(
  db: Database,
  actor: AdminActor,
  input: { note?: unknown },
): Promise<{ version: number; ruleCount: number }> {
  assertCapability(actor, "dictionary.write");
  const note = optionalNote(input.note, PUBLISH_NOTE_MAX);
  const result = await db.transaction(async (tx) => {
    await tx.execute(PUBLISH_LOCK);
    const draft = await draftSnapshot(tx as unknown as Database);
    if (draft.rules.length === 0) throw new RuleAdminError("invalid", "Taslakta etkin kural yok.");
    const issues = validateSnapshot(draft);
    if (issues.length > 0) throw new RuleSetValidationError(issues);
    await checkPatternsInDb(tx as unknown as Database, draft);
    const hash = snapshotHash(draft);
    const active = (
      await tx
        .select({ version: searchRuleSet.version, contentHash: searchRuleSet.contentHash })
        .from(searchRuleSet)
        .where(eq(searchRuleSet.state, "active"))
    )[0];
    if (active?.contentHash === hash)
      throw new RuleAdminError("unchanged", "Taslak etkin sürümle aynı.");
    const max = await tx.execute<{ v: number | null }>(
      sql`SELECT max(version) AS v FROM search_rule_set`,
    );
    const version = Number(max.rows[0]?.v ?? 0) + 1;
    await tx
      .update(searchRuleSet)
      .set({ state: "retired" })
      .where(eq(searchRuleSet.state, "active"));
    await tx.insert(searchRuleSet).values({
      version,
      state: "active",
      compiled: toCompiled({ ...draft, version }),
      contentHash: hash,
      ruleCount: draft.rules.length,
      publishedBy: actor.userId,
      note,
    });
    await recordAdminEvent(tx, {
      actor,
      action: "search_rules.publish",
      targetType: "search_rule_set",
      targetId: version,
      before: active ? { version: active.version, hash: active.contentHash } : null,
      after: { version, hash, rules: draft.rules.length },
      reason: note,
    });
    return { version, ruleCount: draft.rules.length };
  });
  resetRuleSync();
  return result;
}

/** Geri alma: verilen surumu etkinlestirir; 0 = etkin surum yok (yerlesik set). */
export async function activateRuleSet(
  db: Database,
  actor: AdminActor,
  input: { version: unknown; reason?: unknown },
): Promise<void> {
  assertCapability(actor, "dictionary.write");
  if (!Number.isSafeInteger(input.version) || (input.version as number) < 0) {
    throw new RuleAdminError("invalid", "Geçersiz sürüm.");
  }
  const version = input.version as number;
  const reason = optionalNote(input.reason, PUBLISH_NOTE_MAX);
  await db.transaction(async (tx) => {
    await tx.execute(PUBLISH_LOCK);
    const active = (
      await tx
        .select({ version: searchRuleSet.version })
        .from(searchRuleSet)
        .where(eq(searchRuleSet.state, "active"))
    )[0];
    if ((active?.version ?? 0) === version)
      throw new RuleAdminError("unchanged", "Bu sürüm zaten etkin.");
    if (version > 0) {
      const target = (
        await tx
          .select({ version: searchRuleSet.version, compiled: searchRuleSet.compiled })
          .from(searchRuleSet)
          .where(eq(searchRuleSet.version, version))
      )[0];
      if (!target) throw new RuleAdminError("not_found", "Sürüm bulunamadı.");
      if (!fromCompiled(version, target.compiled)) {
        throw new RuleAdminError("invalid", "Sürüm içeriği bu uygulama sürümüyle okunamıyor.");
      }
    }
    await tx
      .update(searchRuleSet)
      .set({ state: "retired" })
      .where(eq(searchRuleSet.state, "active"));
    if (version > 0) {
      await tx
        .update(searchRuleSet)
        .set({ state: "active" })
        .where(eq(searchRuleSet.version, version));
    }
    await recordAdminEvent(tx, {
      actor,
      action: "search_rules.activate",
      targetType: "search_rule_set",
      targetId: version,
      before: { version: active?.version ?? 0 },
      after: { version },
      reason,
    });
  });
  resetRuleSync();
}

/** Aday karari: kabul -> sinifa `mined` yuzey (+ yoksa tur x sinif yumusak kurali); ret -> durum. */
export async function decideRuleCandidate(
  db: Database,
  actor: AdminActor,
  input: { id: unknown; decision: unknown; classId?: unknown },
): Promise<void> {
  assertCapability(actor, "dictionary.write");
  if (!Number.isSafeInteger(input.id) || (input.id as number) < 1) {
    throw new RuleAdminError("invalid", "Geçersiz aday.");
  }
  const id = input.id as number;
  const decision = requireOneOf(input.decision, ["accept", "reject"] as const, "karar");
  await db.transaction(async (tx) => {
    const candidate = (
      await tx
        .select()
        .from(searchRuleCandidate)
        .where(eq(searchRuleCandidate.id, id))
        .for("update")
    )[0];
    if (!candidate) throw new RuleAdminError("not_found", "Aday bulunamadı.");
    if (candidate.status !== "proposed")
      throw new RuleAdminError("conflict", "Aday zaten karara bağlanmış.");
    let classId: string | null = null;
    if (decision === "accept") {
      classId = requireId(input.classId ?? candidate.classId, "Sınıf");
      const cls = await tx
        .select({ id: searchRuleClass.id })
        .from(searchRuleClass)
        .where(eq(searchRuleClass.id, classId));
      if (cls.length === 0) throw new RuleAdminError("not_found", "Sınıf bulunamadı.");
      const type = await tx
        .select({ id: searchRuleType.id })
        .from(searchRuleType)
        .where(eq(searchRuleType.id, candidate.typeId));
      if (type.length === 0) throw new RuleAdminError("not_found", "Tür bulunamadı.");
      const match = (candidate.stats as { match?: unknown }).match;
      await tx
        .insert(searchRuleSurface)
        .values({
          classId,
          lang: candidate.lang,
          surface: candidate.surface,
          match: (SURFACE_MATCHES as readonly unknown[]).includes(match)
            ? (match as SurfaceMatch)
            : "word",
          strength: "weak",
          source: "mined",
        })
        .onConflictDoNothing();
      await tx
        .insert(searchNegativeRule)
        .values({
          typeId: candidate.typeId,
          classId,
          behavior: "soft_penalty",
          source: "mined",
          evidence: { candidateId: id, score: candidate.score },
          updatedBy: actor.userId,
        })
        .onConflictDoNothing();
    }
    await tx
      .update(searchRuleCandidate)
      .set({
        status: decision === "accept" ? "accepted" : "rejected",
        classId: classId ?? candidate.classId,
        decidedBy: actor.userId,
        decidedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(searchRuleCandidate.id, id));
    await recordAdminEvent(tx, {
      actor,
      action: "search_rules.candidate",
      targetType: "search_rule",
      targetId: `candidate:${id}`,
      before: { status: "proposed" },
      after: {
        status: decision === "accept" ? "accepted" : "rejected",
        classId,
        surface: candidate.surface,
      },
    });
  });
}

/** Son N gunun sayaclari (yonetim ozeti). */
export async function ruleCountersSince(db: Database, since: Date): Promise<RuleCounterRow[]> {
  try {
    const rows = await db.execute<{
      rule_id: string;
      path: string;
      outcome: string;
      n: string;
    }>(sql`
      SELECT rule_id, path, outcome, sum(n)::text AS n FROM search_rule_day
      WHERE day >= ${since.toISOString().slice(0, 10)}::date GROUP BY 1, 2, 3 ORDER BY sum(n) DESC LIMIT 200`);
    return rows.rows.map((r) => ({
      ruleId: r.rule_id,
      path: r.path,
      outcome: r.outcome,
      n: Number(r.n),
    }));
  } catch (error) {
    if (isMissingTableError(error)) return [];
    throw error;
  }
}
