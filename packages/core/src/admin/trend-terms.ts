/**
 * Trend kategori/tema yönetimi (karar 0317, F2): terim listeleme/oluşturma/etiket/gizleme/sıralama
 * ve koleksiyonun sınıflandırması (ana kategori, çoklu ikincil kategori, çoklu tema).
 *
 * Kurallar:
 * - Hepsi `trends.manage`; yazımlar gerekçe ister ve denetim satırı AYNI işlemde yazılır.
 * - Koleksiyon sınıflandırması: önce `trend` satırı `FOR UPDATE` ile kilitlenir (F1 sözleşmesi);
 *   `expected` istemcinin gördüğü şekildir, tutmazsa `conflict` ve hiçbir şey yazılmaz.
 * - Sahiplenme AÇIKÇA yazılır (`trend_term_ownership`), tetikleyiciye ya da bağlantı rolüne
 *   güvenilmez: bilinçli boş liste de koleksiyonu editörün yapar. Sahiplik ilişkilerden ÖNCE
 *   yazılır; böylece aynı işlemdeki `trend.category` güncellemesi eski-yazma eşlemesini tetiklese
 *   bile (0150) sahiplik görüp hiçbir şey yazmaz.
 * - Eski `trend.category` her sınıflandırma yazımında ilişkilerden DETERMİNİSTİK türetilir
 *   (`projectLegacyCategory`); temsil kaybı belgelenmiştir ve denetimde ayrı raporlanır.
 * - Terim silinmez: gizlenir. Gizli terim yeni atanamaz; mevcut atamalar korunur.
 * - Sıra: tür başına tüm terimlerin tam sıralı listesi; 10'ar aralıkla atomik yazılır.
 */
import type { Database } from "@arilla/db";
import { sql } from "drizzle-orm";
import { auditTrendClassificationEquivalence } from "../trends/trend-term-equivalence.ts";
import {
  projectLegacyCategory,
  SEASONAL_THEME_SLUG,
  termLabelProblem,
  termSlugProblem,
} from "../trends/trend-term-projection.ts";
import { type AuditValue, recordAdminEvent } from "./audit.ts";
import { type AdminActor, assertCapability } from "./capabilities.ts";
import { redactText } from "./redact.ts";
import { TREND_REASON_MAX, TREND_REASON_MIN, TrendValidationError } from "./trends-admin.ts";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Num = string | number | null;

export const TREND_TERM_KINDS = ["category", "theme"] as const;
export type TrendTermKind = (typeof TREND_TERM_KINDS)[number];
export const TERM_SORT_STEP = 10;

function requireKind(value: unknown): TrendTermKind {
  if (value === "category" || value === "theme") return value;
  throw new TrendValidationError("Geçersiz terim türü.");
}
function requireId(value: unknown, label = "Geçersiz kimlik."): number {
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) return value;
  throw new TrendValidationError(label);
}
function requireReason(value: unknown): string {
  const reason = typeof value === "string" ? value.trim() : "";
  if (reason.length < TREND_REASON_MIN || reason.length > TREND_REASON_MAX) {
    throw new TrendValidationError(
      `Gerekçe ${TREND_REASON_MIN}–${TREND_REASON_MAX} karakter olmalı.`,
    );
  }
  return redactText(reason, TREND_REASON_MAX) ?? reason;
}
function requireIdList(value: unknown, label: string): number[] {
  if (!Array.isArray(value)) throw new TrendValidationError(`${label} bir liste olmalı.`);
  const ids = value.map((v) => requireId(v, `${label}: geçersiz kimlik.`));
  if (new Set(ids).size !== ids.length)
    throw new TrendValidationError(`${label}: yinelenen terim.`);
  return ids;
}
const pgBigintArray = (ids: readonly number[]) => `{${ids.join(",")}}`;
const sameList = (a: readonly number[], b: readonly number[]) =>
  a.length === b.length && a.every((v, i) => v === b[i]);

// --- Terim listesi -------------------------------------------------------------------------------

export interface TrendTermRow {
  id: number;
  kind: TrendTermKind;
  slug: string;
  label: string;
  sortOrder: number;
  isVisible: boolean;
  /** Tekilleştirme önceliği (0152): küçük sayı = yüksek öncelik; yalnız temalarda anlamlı. */
  dedupeRank: number;
  /** Tema açıklaması (0154); NULL = yok. Yalnız temalarda kullanılır. */
  description: string | null;
  /** Bu terimle ilişkili koleksiyon sayısı (gizli olsa da). */
  trendCount: number;
}

/** Yönetim listesi: gizli terimler dahil; sıra `sort_order`, eşitlikte `id`. */
export async function listTrendTerms(
  db: Database,
  actor: AdminActor,
  input: { kind?: unknown } = {},
): Promise<TrendTermRow[]> {
  assertCapability(actor, "trends.manage");
  const kind = input.kind === undefined ? null : requireKind(input.kind);
  const result = await db.execute<{
    id: Num;
    kind: TrendTermKind;
    slug: string;
    label: string;
    sort_order: Num;
    is_visible: boolean;
    dedupe_rank: Num;
    description: string | null;
    trend_count: Num;
  }>(sql`
    SELECT t.id, t.kind, t.slug, t.label, t.sort_order, t.is_visible, t.dedupe_rank, t.description,
           (SELECT count(*) FROM trend_term_link l WHERE l.term_id = t.id) AS trend_count
      FROM trend_term t
     WHERE (${kind}::text IS NULL OR t.kind = ${kind})
     ORDER BY t.kind, t.sort_order, t.id
  `);
  return result.rows.map((r) => ({
    id: Number(r.id),
    kind: r.kind,
    slug: r.slug,
    label: r.label,
    sortOrder: Number(r.sort_order),
    isVisible: r.is_visible,
    dedupeRank: Number(r.dedupe_rank),
    description: r.description,
    trendCount: Number(r.trend_count),
  }));
}

// --- Terim oluşturma / etiket / gizleme / sıra -----------------------------------------------------

export const TERM_DESCRIPTION_MAX = 200;

/**
 * Açıklama girdisi: yok/boş → `null`; tek satıra indirilir (boşluk dizileri tek boşluk), kırpılır;
 * en çok 200 karakter (veritabanı CHECK'iyle aynı sınır).
 */
export function normalizeDescription(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") throw new TrendValidationError("Geçersiz açıklama.");
  const text = value.replace(/\s+/g, " ").trim();
  if (text === "") return null;
  if ([...text].length > TERM_DESCRIPTION_MAX) {
    throw new TrendValidationError(`Açıklama en çok ${TERM_DESCRIPTION_MAX} karakter olabilir.`);
  }
  return text;
}

export type TermCreateResult = { status: "created"; termId: number } | { status: "slug_taken" };

/** Tür başına sıra yazımlarını (oluşturma, yeniden sıralama) birbirine sıralar. */
async function lockTermOrdering(tx: Tx, kind: TrendTermKind) {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`trend_term_order:${kind}`}))`);
}

export async function createTrendTerm(
  db: Database,
  actor: AdminActor,
  input: {
    kind: unknown;
    slug: unknown;
    label: unknown;
    description?: unknown;
    reason: unknown;
  },
): Promise<TermCreateResult> {
  assertCapability(actor, "trends.manage");
  const kind = requireKind(input.kind);
  const slug = typeof input.slug === "string" ? input.slug : "";
  const label = typeof input.label === "string" ? input.label.replace(/\s+/g, " ").trim() : "";
  const slugProblem = termSlugProblem(kind, slug);
  if (slugProblem) throw new TrendValidationError(slugProblem);
  const labelProblem = termLabelProblem(label);
  if (labelProblem) throw new TrendValidationError(labelProblem);
  const description = normalizeDescription(input.description);
  if (description !== null && kind !== "theme") {
    throw new TrendValidationError("Açıklama yalnız temalarda kullanılır.");
  }
  const reason = requireReason(input.reason);

  return db.transaction(async (tx) => {
    await lockTermOrdering(tx, kind);
    const inserted = await tx.execute<{ id: Num }>(sql`
      INSERT INTO trend_term (kind, slug, label, description, sort_order)
      SELECT ${kind}, ${slug}, ${label}, ${description},
             COALESCE((SELECT max(sort_order) FROM trend_term WHERE kind = ${kind}), 0) + ${TERM_SORT_STEP}
      ON CONFLICT (slug) DO NOTHING
      RETURNING id
    `);
    const row = inserted.rows[0];
    if (!row) return { status: "slug_taken" };
    const termId = Number(row.id);
    await recordAdminEvent(tx, {
      actor,
      action: "trend_terms.create",
      targetType: "trend_term",
      targetId: termId,
      before: null,
      after: { kind, slug, label, description },
      reason,
    });
    return { status: "created", termId };
  });
}

export type TermEditResult =
  | { status: "updated" }
  | { status: "unchanged" }
  | { status: "not_found" }
  | { status: "conflict" };

async function lockTerm(tx: Tx, id: number) {
  const rows = await tx.execute<{
    id: Num;
    kind: TrendTermKind;
    slug: string;
    label: string;
    is_visible: boolean;
  }>(sql`SELECT id, kind, slug, label, is_visible FROM trend_term WHERE id = ${id} FOR UPDATE`);
  return rows.rows[0];
}

export async function renameTrendTerm(
  db: Database,
  actor: AdminActor,
  input: { termId: unknown; expectedLabel: unknown; label: unknown; reason: unknown },
): Promise<TermEditResult> {
  assertCapability(actor, "trends.manage");
  const id = requireId(input.termId);
  const label = typeof input.label === "string" ? input.label.replace(/\s+/g, " ").trim() : "";
  const problem = termLabelProblem(label);
  if (problem) throw new TrendValidationError(problem);
  if (typeof input.expectedLabel !== "string") throw new TrendValidationError("Geçersiz etiket.");
  const expectedLabel = input.expectedLabel;
  const reason = requireReason(input.reason);
  return db.transaction(async (tx) => {
    const current = await lockTerm(tx, id);
    if (!current) return { status: "not_found" };
    if (current.label !== expectedLabel) return { status: "conflict" };
    if (current.label === label) return { status: "unchanged" };
    await tx.execute(
      sql`UPDATE trend_term SET label = ${label}, updated_at = now() WHERE id = ${id}`,
    );
    await recordAdminEvent(tx, {
      actor,
      action: "trend_terms.update",
      targetType: "trend_term",
      targetId: id,
      before: { slug: current.slug, label: current.label },
      after: { label },
      reason,
    });
    return { status: "updated" };
  });
}

export async function setTrendTermVisibility(
  db: Database,
  actor: AdminActor,
  input: { termId: unknown; expectedVisible: unknown; visible: unknown; reason: unknown },
): Promise<TermEditResult> {
  assertCapability(actor, "trends.manage");
  const id = requireId(input.termId);
  if (typeof input.visible !== "boolean" || typeof input.expectedVisible !== "boolean") {
    throw new TrendValidationError("Geçersiz değer.");
  }
  const { visible, expectedVisible } = input;
  const reason = requireReason(input.reason);
  return db.transaction(async (tx) => {
    const current = await lockTerm(tx, id);
    if (!current) return { status: "not_found" };
    if (current.is_visible !== expectedVisible) return { status: "conflict" };
    if (current.is_visible === visible) return { status: "unchanged" };
    await tx.execute(
      sql`UPDATE trend_term SET is_visible = ${visible}, updated_at = now() WHERE id = ${id}`,
    );
    await recordAdminEvent(tx, {
      actor,
      action: "trend_terms.visibility",
      targetType: "trend_term",
      targetId: id,
      before: { slug: current.slug, isVisible: current.is_visible },
      after: { isVisible: visible },
      reason,
    });
    return { status: "updated" };
  });
}

export const DEDUPE_RANK_MAX = 9999;

/**
 * Tema tekilleştirme önceliği (karar 0317, 0152). YALNIZ temalar; küçük sayı = yüksek öncelik.
 * `sort_order`a dokunmaz. `expectedRank` bayatsa `conflict`.
 */
export async function setTrendTermPriority(
  db: Database,
  actor: AdminActor,
  input: { termId: unknown; expectedRank: unknown; rank: unknown; reason: unknown },
): Promise<TermEditResult> {
  assertCapability(actor, "trends.manage");
  const id = requireId(input.termId);
  const isRank = (v: unknown): v is number =>
    typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= DEDUPE_RANK_MAX;
  if (!isRank(input.rank)) {
    throw new TrendValidationError(`Öncelik 0–${DEDUPE_RANK_MAX} arasında bir tam sayı olmalı.`);
  }
  if (!isRank(input.expectedRank)) throw new TrendValidationError("Geçersiz değer.");
  const { rank, expectedRank } = input;
  const reason = requireReason(input.reason);
  return db.transaction(async (tx) => {
    const rows = await tx.execute<{ kind: TrendTermKind; slug: string; dedupe_rank: Num }>(
      sql`SELECT kind, slug, dedupe_rank FROM trend_term WHERE id = ${id} FOR UPDATE`,
    );
    const current = rows.rows[0];
    if (!current) return { status: "not_found" };
    if (current.kind !== "theme") {
      throw new TrendValidationError("Tekilleştirme önceliği yalnız temalarda kullanılır.");
    }
    if (Number(current.dedupe_rank) !== expectedRank) return { status: "conflict" };
    if (expectedRank === rank) return { status: "unchanged" };
    await tx.execute(
      sql`UPDATE trend_term SET dedupe_rank = ${rank}, updated_at = now() WHERE id = ${id}`,
    );
    await recordAdminEvent(tx, {
      actor,
      action: "trend_terms.priority",
      targetType: "trend_term",
      targetId: id,
      before: { slug: current.slug, dedupeRank: expectedRank },
      after: { dedupeRank: rank },
      reason,
    });
    return { status: "updated" };
  });
}

/**
 * Tema açıklaması (karar 0317, 0154). YALNIZ temalar; boş/yok → NULL. `expectedDescription`
 * (null = yoktu) bayatsa `conflict`. Denetim `trend_terms.description`, aynı işlemde.
 */
export async function setTrendTermDescription(
  db: Database,
  actor: AdminActor,
  input: {
    termId: unknown;
    expectedDescription: unknown;
    description: unknown;
    reason: unknown;
  },
): Promise<TermEditResult> {
  assertCapability(actor, "trends.manage");
  const id = requireId(input.termId);
  const next = normalizeDescription(input.description);
  if (input.expectedDescription !== null && typeof input.expectedDescription !== "string") {
    throw new TrendValidationError("Geçersiz değer.");
  }
  const expected = input.expectedDescription === "" ? null : input.expectedDescription;
  const reason = requireReason(input.reason);
  return db.transaction(async (tx) => {
    const rows = await tx.execute<{
      kind: TrendTermKind;
      slug: string;
      description: string | null;
    }>(sql`SELECT kind, slug, description FROM trend_term WHERE id = ${id} FOR UPDATE`);
    const current = rows.rows[0];
    if (!current) return { status: "not_found" };
    if (current.kind !== "theme") {
      throw new TrendValidationError("Açıklama yalnız temalarda kullanılır.");
    }
    if ((current.description ?? null) !== expected) return { status: "conflict" };
    if (current.description === next) return { status: "unchanged" };
    await tx.execute(
      sql`UPDATE trend_term SET description = ${next}, updated_at = now() WHERE id = ${id}`,
    );
    await recordAdminEvent(tx, {
      actor,
      action: "trend_terms.description",
      targetType: "trend_term",
      targetId: id,
      before: { slug: current.slug, description: current.description },
      after: { description: next },
      reason,
    });
    return { status: "updated" };
  });
}

export type TermReorderResult =
  | { status: "updated" }
  | { status: "unchanged" }
  | { status: "conflict" }
  /** Liste, türdeki tüm terimlerin tam permütasyonu değil. */
  | { status: "invalid_set" };

/**
 * Türdeki TÜM terimlerin (gizliler dahil) yeni sırası; `expectedIds` istemcinin gördüğü sıra.
 * Tek `UPDATE` ile 10'ar aralıkla yazılır: yarım sıra oluşmaz.
 */
export async function reorderTrendTerms(
  db: Database,
  actor: AdminActor,
  input: { kind: unknown; orderedIds: unknown; expectedIds: unknown; reason: unknown },
): Promise<TermReorderResult> {
  assertCapability(actor, "trends.manage");
  const kind = requireKind(input.kind);
  const ordered = requireIdList(input.orderedIds, "Sıra listesi");
  const expected = requireIdList(input.expectedIds, "Beklenen sıra");
  const reason = requireReason(input.reason);
  return db.transaction(async (tx) => {
    await lockTermOrdering(tx, kind);
    const rows = await tx.execute<{ id: Num; slug: string }>(sql`
      SELECT id, slug FROM trend_term WHERE kind = ${kind} ORDER BY sort_order, id FOR UPDATE
    `);
    const now = rows.rows.map((r) => Number(r.id));
    if (!sameList(now, expected)) return { status: "conflict" };
    const sortedNow = [...now].sort((a, b) => a - b);
    const sortedNext = [...ordered].sort((a, b) => a - b);
    if (!sameList(sortedNow, sortedNext)) return { status: "invalid_set" };
    if (sameList(now, ordered)) return { status: "unchanged" };
    await tx.execute(sql`
      UPDATE trend_term t
         SET sort_order = k.ord * ${TERM_SORT_STEP}, updated_at = now()
        FROM unnest(${pgBigintArray(ordered)}::bigint[]) WITH ORDINALITY AS k(id, ord)
       WHERE t.id = k.id
    `);
    const slugOf = new Map(rows.rows.map((r) => [Number(r.id), r.slug]));
    await recordAdminEvent(tx, {
      actor,
      action: "trend_terms.reorder",
      targetType: "trend_term",
      targetId: kind,
      before: { kind, order: now.map((id) => slugOf.get(id) ?? "") },
      after: { order: ordered.map((id) => slugOf.get(id) ?? "") },
      reason,
    });
    return { status: "updated" };
  });
}

// --- Koleksiyon sınıflandırması --------------------------------------------------------------------

export interface TrendClassification {
  primaryTermId: number | null;
  secondaryTermIds: number[];
  themeTermIds: number[];
}

export interface TrendClassificationState extends TrendClassification {
  trendId: number;
  /** Editör devri alındı mı (`trend_term_ownership`). */
  owned: boolean;
  /** Şu anki eski kolon. */
  legacyCategory: string;
}

type LinkRow = {
  term_id: Num;
  slug: string;
  role: "primary" | "secondary" | "member";
  kind: TrendTermKind;
  is_visible: boolean;
};

export async function readLinks(tx: Tx, trendId: number): Promise<LinkRow[]> {
  const rows = await tx.execute<LinkRow>(sql`
    SELECT l.term_id, t.slug, l.role, l.kind, t.is_visible
      FROM trend_term_link l JOIN trend_term t ON t.id = l.term_id
     WHERE l.trend_id = ${trendId}
     ORDER BY l.role, l.sort_order, l.term_id
  `);
  return rows.rows;
}

export function shapeOf(links: readonly LinkRow[]): TrendClassification {
  return {
    primaryTermId: Number(links.find((l) => l.role === "primary")?.term_id ?? 0) || null,
    secondaryTermIds: links.filter((l) => l.role === "secondary").map((l) => Number(l.term_id)),
    themeTermIds: links.filter((l) => l.role === "member").map((l) => Number(l.term_id)),
  };
}

export const sameShape = (a: TrendClassification, b: TrendClassification) =>
  a.primaryTermId === b.primaryTermId &&
  sameList(a.secondaryTermIds, b.secondaryTermIds) &&
  sameList(a.themeTermIds, b.themeTermIds);

function parseClassification(raw: unknown, label: string): TrendClassification {
  if (typeof raw !== "object" || raw === null) {
    throw new TrendValidationError(`${label} geçersiz.`);
  }
  const o = raw as Record<string, unknown>;
  const primary =
    o.primaryTermId === null
      ? null
      : requireId(o.primaryTermId, `${label}: ana kategori geçersiz.`);
  const secondary = requireIdList(o.secondaryTermIds ?? [], `${label}: ikincil kategoriler`);
  const themes = requireIdList(o.themeTermIds ?? [], `${label}: temalar`);
  if (primary !== null && secondary.includes(primary)) {
    throw new TrendValidationError("Ana kategori aynı zamanda ikincil olamaz.");
  }
  return { primaryTermId: primary, secondaryTermIds: secondary, themeTermIds: themes };
}

async function lockTrendRow(tx: Tx, id: number) {
  const rows = await tx.execute<{ id: Num; slug: string; category: string }>(
    sql`SELECT id, slug, category FROM trend WHERE id = ${id} FOR UPDATE`,
  );
  return rows.rows[0];
}

export async function isOwned(tx: Tx, trendId: number): Promise<boolean> {
  const rows = await tx.execute(
    sql`SELECT 1 FROM trend_term_ownership WHERE trend_id = ${trendId}`,
  );
  return rows.rows.length > 0;
}

export async function getTrendClassification(
  db: Database,
  actor: AdminActor,
  trendIdRaw: unknown,
): Promise<TrendClassificationState | null> {
  assertCapability(actor, "trends.manage");
  const trendId = requireId(trendIdRaw, "Geçersiz trend.");
  return db.transaction(async (tx) => {
    const row = await tx.execute<{ category: string }>(
      sql`SELECT category FROM trend WHERE id = ${trendId}`,
    );
    const trend = row.rows[0];
    if (!trend) return null;
    return {
      trendId,
      owned: await isOwned(tx, trendId),
      legacyCategory: trend.category,
      ...shapeOf(await readLinks(tx, trendId)),
    };
  });
}

export type ClassificationResult =
  | { status: "updated"; legacyCategory: string }
  | { status: "unchanged" }
  | { status: "not_found" }
  | { status: "conflict" }
  /** Yok, türü uyumsuz ya da gizli (ve zaten atanmamış) terimler. */
  | { status: "invalid_terms"; termIds: number[] };

export interface ApplyOutcome {
  status: "applied" | "unchanged" | "invalid_terms";
  termIds?: number[];
  legacyCategory?: string;
  before?: Record<string, AuditValue>;
  after?: Record<string, AuditValue>;
}

/**
 * `trend` satırı çağıran tarafından KİLİTLENMİŞ olmalıdır. Sahiplik → ilişkiler → eski kolon sırası.
 * `force`: sahiplenilmemiş koleksiyonda şekil aynı olsa da sahiplenir (bilinçli boş liste dahil).
 */
export async function applyClassificationInTx(
  tx: Tx,
  trendId: number,
  currentCategory: string,
  next: TrendClassification,
): Promise<ApplyOutcome> {
  const links = await readLinks(tx, trendId);
  const now = shapeOf(links);
  const owned = await isOwned(tx, trendId);
  if (owned && sameShape(now, next)) return { status: "unchanged" };

  // Terimler: var olmalı, doğru türde olmalı, gizliyse zaten atanmış olmalı.
  const wanted = [
    ...(next.primaryTermId ? [[next.primaryTermId, "category"] as const] : []),
    ...next.secondaryTermIds.map((id) => [id, "category"] as const),
    ...next.themeTermIds.map((id) => [id, "theme"] as const),
  ];
  const terms = await tx.execute<{
    id: Num;
    kind: TrendTermKind;
    slug: string;
    is_visible: boolean;
  }>(
    sql`SELECT id, kind, slug, is_visible FROM trend_term
         WHERE id = ANY(${pgBigintArray(wanted.map(([id]) => id))}::bigint[]) FOR KEY SHARE`,
  );
  const byId = new Map(terms.rows.map((t) => [Number(t.id), t]));
  const already = new Set(links.map((l) => Number(l.term_id)));
  const invalid = wanted
    .filter(([id, kind]) => {
      const t = byId.get(id);
      return !t || t.kind !== kind || (!t.is_visible && !already.has(id));
    })
    .map(([id]) => id);
  if (invalid.length > 0) return { status: "invalid_terms", termIds: invalid };

  const slugOf = (id: number | null) => (id === null ? null : (byId.get(id)?.slug ?? null));
  const primarySlug = slugOf(next.primaryTermId);
  const themeSlugs = next.themeTermIds.map((id) => slugOf(id) ?? "");
  const projected = projectLegacyCategory({ primarySlug, themeSlugs });

  const before: Record<string, AuditValue> = {
    owned,
    category: currentCategory,
    primary: links.find((l) => l.role === "primary")?.slug ?? null,
    secondary: links.filter((l) => l.role === "secondary").map((l) => l.slug),
    themes: links.filter((l) => l.role === "member").map((l) => l.slug),
  };

  // 1) sahiplik (ilişkilerden ÖNCE), 2) ilişkiler, 3) eski kolon.
  await tx.execute(
    sql`INSERT INTO trend_term_ownership (trend_id) VALUES (${trendId}) ON CONFLICT DO NOTHING`,
  );
  // Devralınan atamalar artık editörün: kaynak etiketi de öyle olsun (filtreler yanıltmasın).
  await tx.execute(
    sql`UPDATE trend_term_link SET source = 'editor' WHERE trend_id = ${trendId} AND source <> 'editor'`,
  );
  if (!sameShape(now, next)) {
    // Vitrin içi sıra (karar 0359) silip yeniden yazmada korunur.
    const positions = await tx.execute<{ term_id: Num; showcase_position: number }>(sql`
      SELECT term_id, showcase_position FROM trend_term_link
       WHERE trend_id = ${trendId} AND showcase_position IS NOT NULL`);
    await tx.execute(sql`DELETE FROM trend_term_link WHERE trend_id = ${trendId}`);
    const rows: { id: number; kind: TrendTermKind; role: string; ord: number }[] = [];
    if (next.primaryTermId)
      rows.push({ id: next.primaryTermId, kind: "category", role: "primary", ord: 0 });
    for (const [i, id] of next.secondaryTermIds.entries()) {
      rows.push({ id, kind: "category", role: "secondary", ord: i });
    }
    for (const [i, id] of next.themeTermIds.entries()) {
      rows.push({ id, kind: "theme", role: "member", ord: i });
    }
    for (const r of rows) {
      await tx.execute(sql`
        INSERT INTO trend_term_link (trend_id, term_id, kind, role, sort_order, source)
        VALUES (${trendId}, ${r.id}, ${r.kind}, ${r.role}, ${r.ord}, 'editor')
      `);
    }
    for (const kept of positions.rows) {
      await tx.execute(sql`
        UPDATE trend_term_link SET showcase_position = ${kept.showcase_position}
         WHERE trend_id = ${trendId} AND term_id = ${Number(kept.term_id)} AND kind = 'theme'`);
    }
  }
  await tx.execute(
    projected === currentCategory
      ? sql`UPDATE trend SET updated_at = now() WHERE id = ${trendId}`
      : sql`UPDATE trend SET category = ${projected}, updated_at = now() WHERE id = ${trendId}`,
  );
  return {
    status: "applied",
    legacyCategory: projected,
    before,
    after: {
      owned: true,
      category: projected,
      primary: primarySlug,
      secondary: next.secondaryTermIds.map((id) => slugOf(id) ?? ""),
      themes: themeSlugs,
    },
  };
}

/**
 * Koleksiyonun ana kategorisi, ikincil kategorileri ve temaları (tam liste; boş liste geçerli ve
 * bilinçlidir). Aynı işlemde: sahiplenme + ilişkiler + eski kolon türetimi + denetim satırı.
 */
export async function setTrendClassification(
  db: Database,
  actor: AdminActor,
  input: { trendId: unknown; expected: unknown; next: unknown; reason: unknown },
): Promise<ClassificationResult> {
  assertCapability(actor, "trends.manage");
  const trendId = requireId(input.trendId, "Geçersiz trend.");
  const expected = parseClassification(input.expected, "Beklenen sınıflandırma");
  const next = parseClassification(input.next, "Yeni sınıflandırma");
  const reason = requireReason(input.reason);

  return db.transaction(async (tx) => {
    const trend = await lockTrendRow(tx, trendId);
    if (!trend) return { status: "not_found" };
    const current = shapeOf(await readLinks(tx, trendId));
    if (!sameShape(current, expected)) return { status: "conflict" };
    const outcome = await applyClassificationInTx(tx, trendId, trend.category, next);
    if (outcome.status === "unchanged") return { status: "unchanged" };
    if (outcome.status === "invalid_terms") {
      return { status: "invalid_terms", termIds: outcome.termIds ?? [] };
    }
    await recordAdminEvent(tx, {
      actor,
      action: "trends.classify",
      targetType: "trend",
      targetId: trendId,
      before: { slug: trend.slug, ...outcome.before },
      after: outcome.after ?? null,
      reason,
    });
    return { status: "updated", legacyCategory: outcome.legacyCategory ?? trend.category };
  });
}

/**
 * `createTrend` için: koleksiyon yeni eklenmiş ve kilitlidir (aynı işlem). `category` sütunu eklemede
 * zaten türetilmiş değerle yazılır; burada sahiplik ve ilişkiler eklenir. Denetim `trends.create`
 * satırının `after`ına çağıran tarafından eklenir.
 */
export async function applyClassificationOnCreate(
  tx: Tx,
  trendId: number,
  category: string,
  next: TrendClassification,
): Promise<{ invalidTermIds: number[]; summary: Record<string, AuditValue> | null }> {
  // Ekleme eski-yazma eşlemesini tetikledi (sahipsiz); editör ilişkileri onu yerine geçirir.
  const outcome = await applyClassificationInTx(tx, trendId, category, next);
  if (outcome.status === "invalid_terms") {
    return { invalidTermIds: outcome.termIds ?? [], summary: null };
  }
  return { invalidTermIds: [], summary: outcome.after ?? null };
}

/** Oluşturmadan ÖNCE eski kolon değerini hesaplamak için terim kayıtlarını okur. */
export async function projectCategoryForTerms(
  tx: Tx,
  next: TrendClassification,
): Promise<{ category: ReturnType<typeof projectLegacyCategory>; seasonalTheme: boolean }> {
  const ids = [...(next.primaryTermId ? [next.primaryTermId] : []), ...next.themeTermIds];
  const rows = await tx.execute<{ id: Num; slug: string }>(
    sql`SELECT id, slug FROM trend_term WHERE id = ANY(${pgBigintArray(ids)}::bigint[])`,
  );
  const slug = new Map(rows.rows.map((r) => [Number(r.id), r.slug]));
  const themeSlugs = next.themeTermIds.map((id) => slug.get(id) ?? "");
  return {
    category: projectLegacyCategory({
      primarySlug: next.primaryTermId ? (slug.get(next.primaryTermId) ?? null) : null,
      themeSlugs,
    }),
    seasonalTheme: themeSlugs.includes(SEASONAL_THEME_SLUG),
  };
}

export { parseClassification as parseTrendClassification };

// --- Yönetim listesi ve denetim yüzeyi -----------------------------------------------------------

export type ClassificationFilter = "primary" | "secondary_only" | "uncategorized";
export type OwnershipFilter = "editor" | "migration";

export interface TrendClassificationSummary {
  trendId: number;
  state: ClassificationFilter;
  /** Editör devri alındı mı. Değilse atamalar geri doldurma/eski yazma kaynaklıdır. */
  owned: boolean;
  primaryLabel: string | null;
  secondaryLabels: string[];
  themeLabels: string[];
}

/** Her koleksiyonun sınıflandırma özeti (yönetim listesi ve filtreleri için). */
export async function listTrendClassifications(
  db: Database,
  actor: AdminActor,
): Promise<TrendClassificationSummary[]> {
  assertCapability(actor, "trends.manage");
  const result = await db.execute<{
    trend_id: Num;
    category_state: ClassificationFilter;
    editor_owned: boolean;
    primary_label: string | null;
    secondary_labels: string[];
    theme_labels: string[];
  }>(sql`
    SELECT c.trend_id, c.category_state, c.editor_owned,
           (SELECT t.label FROM trend_term_link l JOIN trend_term t ON t.id = l.term_id
             WHERE l.trend_id = c.trend_id AND l.role = 'primary') AS primary_label,
           COALESCE(ARRAY(SELECT t.label FROM trend_term_link l JOIN trend_term t ON t.id = l.term_id
                           WHERE l.trend_id = c.trend_id AND l.role = 'secondary'
                           ORDER BY l.sort_order, l.term_id), '{}')::text[] AS secondary_labels,
           COALESCE(ARRAY(SELECT t.label FROM trend_term_link l JOIN trend_term t ON t.id = l.term_id
                           WHERE l.trend_id = c.trend_id AND l.role = 'member'
                           ORDER BY l.sort_order, l.term_id), '{}')::text[] AS theme_labels
      FROM trend_classification c
     ORDER BY c.trend_id
  `);
  return result.rows.map((r) => ({
    trendId: Number(r.trend_id),
    state: r.category_state,
    owned: r.editor_owned,
    primaryLabel: r.primary_label,
    secondaryLabels: r.secondary_labels,
    themeLabels: r.theme_labels,
  }));
}

/** Eşdeğerlik denetimi (salt okunur); yalnızca `trends.manage`. */
export async function getTrendEquivalenceReport(db: Database, actor: AdminActor) {
  assertCapability(actor, "trends.manage");
  return auditTrendClassificationEquivalence(db);
}
