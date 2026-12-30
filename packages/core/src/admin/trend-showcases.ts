/**
 * Tematik vitrin yönetimi (karar 0359). Vitrin bir temadır: oluşturma, başlık, açıklama ve vitrinler
 * arası sıra mevcut terim servisindedir (`trend-terms.ts`). Burada yalnız yayın, takvim, arşiv,
 * koleksiyon üyeliği/sırası ve görünen vitrin sınırı vardır.
 *
 * Hepsi `trends.manage`; her yazım gerekçe ister ve denetim satırı AYNI işlemdedir. Üyelik,
 * koleksiyon sınıflandırmasının tek yazım yolundan (`applyClassificationInTx`) geçer: sahiplenme ve
 * eski `category` türetimi ayrı bir kuralla tekrarlanmaz. Koleksiyon ya da ürün silinmez.
 */
import type { Database, TrendType } from "@arilla/db";
import { sql } from "drizzle-orm";
import { getPublicTrends, TREND_SHOWABLE_PRODUCT_SQL } from "../trends/get-trends.ts";
import { istanbulDaysFromWindow, istanbulWindowFromDays, trendPhase } from "../trends/schedule.ts";
import {
  orderShowcaseMembers,
  type PublicShowcase,
  previewShowcaseSelection,
  SHOWCASE_DEFAULT_MAX_VISIBLE,
  SHOWCASE_MAX_VISIBLE_CEILING,
  type ShowcaseCandidate,
  type ShowcasePhase,
  showcasePhase,
} from "../trends/showcases.ts";
import { MIN_PUBLIC_TREND_PRODUCTS } from "../trends/types.ts";
import { type AuditValue, recordAdminEvent } from "./audit.ts";
import { type AdminActor, assertCapability } from "./capabilities.ts";
import { redactText } from "./redact.ts";
import { applyClassificationInTx, readLinks, shapeOf } from "./trend-terms.ts";
import { TREND_REASON_MAX, TREND_REASON_MIN, TrendValidationError } from "./trends-admin.ts";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Num = string | number;
type Stamp = Date | string | null;

export interface ShowcaseAdminRow {
  id: number;
  slug: string;
  label: string;
  description: string | null;
  sortOrder: number;
  isVisible: boolean;
  published: boolean;
  /** Europe/Istanbul günleri (`YYYY-MM-DD`), bitiş günü DAHİL. */
  firstDay: string | null;
  lastDay: string | null;
  phase: ShowcasePhase;
  memberCount: number;
  /** Kamuya açık (yayında, yeterli ürünlü, takvime uygun) üye sayısı. */
  liveMemberCount: number;
  /** Şu anda `/trendler`de görünüyor mu (sınır ve boşluk dahil). */
  shown: boolean;
}

export interface ShowcaseMember {
  trendId: number;
  slug: string;
  title: string;
  status: string;
  /** Kamuya açık değilse neden; `null` = sayfaya aday. */
  hidden: ShowcaseHiddenReason | null;
}

export type ShowcaseHiddenReason =
  | { kind: "status" }
  | { kind: "products"; showable: number; linked: number; required: number }
  | { kind: "schedule"; phase: "upcoming" | "ended" };

export interface ShowcaseDetail extends ShowcaseAdminRow {
  members: ShowcaseMember[];
  /** Vitrinde olmayan, arşivlenmemiş koleksiyonlar. */
  candidates: { trendId: number; title: string; status: string }[];
}

export type ShowcaseWriteResult =
  | { status: "updated" }
  | { status: "unchanged" }
  | { status: "not_found" }
  | { status: "conflict" }
  | { status: "archived" }
  | { status: "invalid_terms" };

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
function requireBoolean(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  throw new TrendValidationError("Geçersiz değer.");
}
function optionalDay(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const parsed = new Date(`${value}T00:00:00Z`);
    if (!Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value)) return value;
  }
  throw new TrendValidationError("Geçersiz tarih.");
}
const toDate = (value: Stamp) => (value === null ? null : new Date(value));

interface TermRow {
  id: Num;
  slug: string;
  label: string;
  description: string | null;
  sort_order: number;
  is_visible: boolean;
  showcase_published: boolean;
  showcase_from: Stamp;
  showcase_until: Stamp;
  showcase_archived_at: Stamp;
}

async function readLimit(db: Database | Tx): Promise<number> {
  const rows = (await db.execute(sql`SELECT max_visible FROM trend_showcase_setting`)).rows as {
    max_visible: number;
  }[];
  return rows[0]?.max_visible ?? SHOWCASE_DEFAULT_MAX_VISIBLE;
}

async function loadRows(db: Database, now: Date) {
  const terms = (
    await db.execute(sql`
      SELECT id, slug, label, description, sort_order, is_visible, showcase_published,
             showcase_from, showcase_until, showcase_archived_at
        FROM trend_term WHERE kind = 'theme' ORDER BY sort_order, id`)
  ).rows as unknown as TermRow[];
  const links = (
    await db.execute(sql`
      SELECT term_id, trend_id, showcase_position FROM trend_term_link WHERE kind = 'theme'`)
  ).rows as unknown as { term_id: Num; trend_id: Num; showcase_position: number | null }[];
  const listed = await getPublicTrends(db, now);
  const listedIds = listed.map((t) => t.id);
  const limit = await readLimit(db);
  let shownCount = 0;
  const rows = terms.map((t) => {
    const members = links
      .filter((l) => Number(l.term_id) === Number(t.id))
      .map((l) => ({ trendId: Number(l.trend_id), position: l.showcase_position }));
    const from = toDate(t.showcase_from);
    const until = toDate(t.showcase_until);
    const candidate: ShowcaseCandidate = {
      id: Number(t.id),
      slug: t.slug,
      label: t.label,
      description: t.description,
      sortOrder: Number(t.sort_order),
      isVisible: t.is_visible,
      published: t.showcase_published,
      from,
      until,
      archivedAt: toDate(t.showcase_archived_at),
      members,
    };
    const phase = showcasePhase(candidate, now);
    const liveMemberCount = orderShowcaseMembers(members, listedIds).length;
    const eligible = t.is_visible && phase === "live" && liveMemberCount > 0;
    const shown = eligible && shownCount < limit;
    if (shown) shownCount += 1;
    const days = istanbulDaysFromWindow({ activeFrom: from, activeUntil: until });
    const row: ShowcaseAdminRow = {
      id: Number(t.id),
      slug: t.slug,
      label: t.label,
      description: t.description,
      sortOrder: Number(t.sort_order),
      isVisible: t.is_visible,
      published: t.showcase_published,
      firstDay: days.firstDay,
      lastDay: days.lastDay,
      phase,
      memberCount: members.length,
      liveMemberCount,
      shown,
    };
    return { row, members, candidate };
  });
  return { rows, listed, limit, listedIds };
}

export async function listTrendShowcases(
  db: Database,
  actor: AdminActor,
  now: Date = new Date(),
): Promise<{ limit: number; rows: ShowcaseAdminRow[] }> {
  assertCapability(actor, "trends.manage");
  const { rows, limit } = await loadRows(db, now);
  return { limit, rows: rows.map((r) => r.row) };
}

/** Vitrin ayrıntısı + yayın öncesi önizleme seçimi (taslakta da üretilir). */
export async function getTrendShowcase(
  db: Database,
  actor: AdminActor,
  termId: unknown,
  now: Date = new Date(),
): Promise<{ showcase: ShowcaseDetail; preview: PublicShowcase[] } | null> {
  assertCapability(actor, "trends.manage");
  const id = requireId(termId);
  const { rows, listed, limit, listedIds: publicIds } = await loadRows(db, now);
  const found = rows.find((r) => r.row.id === id);
  if (!found) return null;
  const trends = (
    await db.execute(sql`
      SELECT t.id, t.slug, t.title, t.status, t.trend_type, t.active_from, t.active_until,
             count(tp.product_id) AS linked, count(p.id) AS showable
        FROM trend t
        LEFT JOIN trend_product tp ON tp.trend_id = t.id
        LEFT JOIN product p ON p.id = tp.product_id AND ${TREND_SHOWABLE_PRODUCT_SQL}
       GROUP BY t.id
       ORDER BY t.sort_order, t.id`)
  ).rows as unknown as MemberRow[];
  const listedIds = new Set(listed.map((t) => t.id));
  const byId = new Map(trends.map((t) => [Number(t.id), t]));
  // Yönetim sırası: konumu olanlar önce, kalanlar genel sırada (kamuya kapalı üyeler dahil).
  const ordered = orderShowcaseMembers(
    found.members,
    trends.map((t) => Number(t.id)),
  );
  const members = ordered.flatMap((trendId) => {
    const t = byId.get(trendId);
    return t
      ? [
          {
            trendId,
            slug: t.slug,
            title: t.title,
            status: t.status,
            hidden: listedIds.has(trendId) ? null : hiddenReason(t, now),
          },
        ]
      : [];
  });
  const inShowcase = new Set(ordered);
  const candidates = trends
    .filter((t) => !inShowcase.has(Number(t.id)) && t.status !== "archived")
    .map((t) => ({ trendId: Number(t.id), title: t.title, status: t.status }));
  const preview = previewShowcaseSelection(
    rows.map((r) => r.candidate),
    publicIds,
    id,
    limit,
    now,
  );
  return { showcase: { ...found.row, members, candidates }, preview };
}

interface MemberRow {
  id: Num;
  slug: string;
  title: string;
  status: string;
  trend_type: string;
  active_from: Stamp;
  active_until: Stamp;
  linked: Num;
  showable: Num;
}

/** Kamuya açık listede olmayan üyenin nedeni; sıra `getPublicTrends` koşullarının sırasıdır. */
function hiddenReason(t: MemberRow, now: Date): ShowcaseHiddenReason {
  if (t.status !== "published") return { kind: "status" };
  const showable = Number(t.showable);
  if (showable < MIN_PUBLIC_TREND_PRODUCTS) {
    return {
      kind: "products",
      showable,
      linked: Number(t.linked),
      required: MIN_PUBLIC_TREND_PRODUCTS,
    };
  }
  // Yayında ve yeterli ürünlü olup listede yoksa geriye yalnız takvim politikası kalır (karar 0319).
  const phase = trendPhase(
    {
      trendType: t.trend_type as TrendType,
      activeFrom: toDate(t.active_from),
      activeUntil: toDate(t.active_until),
    },
    now,
  );
  return { kind: "schedule", phase: phase === "upcoming" ? "upcoming" : "ended" };
}

/** Tema satırını kilitler; kategori terimi vitrin değildir. */
async function lockShowcase(tx: Tx, id: number) {
  const rows = (
    await tx.execute(sql`
      SELECT id, slug, showcase_published, showcase_from, showcase_until, showcase_archived_at
        FROM trend_term WHERE id = ${id} AND kind = 'theme' FOR UPDATE`)
  ).rows as unknown as TermRow[];
  return rows[0];
}

async function audit(
  tx: Tx,
  actor: AdminActor,
  action:
    | "trend_showcases.publish"
    | "trend_showcases.schedule"
    | "trend_showcases.archive"
    | "trend_showcases.members"
    | "trend_showcases.order",
  termId: number,
  before: Record<string, AuditValue>,
  after: Record<string, AuditValue>,
  reason: string,
) {
  await recordAdminEvent(tx, {
    actor,
    action,
    targetType: "trend_term",
    targetId: termId,
    before,
    after,
    reason,
  });
}

export async function setShowcasePublished(
  db: Database,
  actor: AdminActor,
  input: { termId: unknown; published: unknown; reason: unknown },
): Promise<ShowcaseWriteResult> {
  assertCapability(actor, "trends.manage");
  const id = requireId(input.termId);
  const published = requireBoolean(input.published);
  const reason = requireReason(input.reason);
  return db.transaction(async (tx) => {
    const term = await lockShowcase(tx, id);
    if (!term) return { status: "not_found" };
    if (term.showcase_archived_at) return { status: "archived" };
    if (term.showcase_published === published) return { status: "unchanged" };
    await tx.execute(sql`
      UPDATE trend_term SET showcase_published = ${published}, updated_at = now() WHERE id = ${id}`);
    await audit(
      tx,
      actor,
      "trend_showcases.publish",
      id,
      { slug: term.slug, published: term.showcase_published },
      { published },
      reason,
    );
    return { status: "updated" };
  });
}

export async function setShowcaseSchedule(
  db: Database,
  actor: AdminActor,
  input: {
    termId: unknown;
    expectedFirstDay: unknown;
    expectedLastDay: unknown;
    firstDay: unknown;
    lastDay: unknown;
    reason: unknown;
  },
): Promise<ShowcaseWriteResult> {
  assertCapability(actor, "trends.manage");
  const id = requireId(input.termId);
  const firstDay = optionalDay(input.firstDay);
  const lastDay = optionalDay(input.lastDay);
  const expectedFirst = optionalDay(input.expectedFirstDay);
  const expectedLast = optionalDay(input.expectedLastDay);
  if (firstDay && lastDay && firstDay > lastDay) {
    throw new TrendValidationError("Başlangıç günü bitiş gününden sonra olamaz.");
  }
  const window = istanbulWindowFromDays(firstDay, lastDay);
  const reason = requireReason(input.reason);
  return db.transaction(async (tx) => {
    const term = await lockShowcase(tx, id);
    if (!term) return { status: "not_found" };
    const current = istanbulDaysFromWindow({
      activeFrom: toDate(term.showcase_from),
      activeUntil: toDate(term.showcase_until),
    });
    if (current.firstDay !== expectedFirst || current.lastDay !== expectedLast) {
      return { status: "conflict" };
    }
    if (current.firstDay === firstDay && current.lastDay === lastDay) {
      return { status: "unchanged" };
    }
    await tx.execute(sql`
      UPDATE trend_term
         SET showcase_from = ${window.activeFrom?.toISOString() ?? null},
             showcase_until = ${window.activeUntil?.toISOString() ?? null}, updated_at = now()
       WHERE id = ${id}`);
    await audit(
      tx,
      actor,
      "trend_showcases.schedule",
      id,
      { slug: term.slug, firstDay: current.firstDay, lastDay: current.lastDay },
      { firstDay, lastDay },
      reason,
    );
    return { status: "updated" };
  });
}

/** Arşivlemek yayından da kaldırır; üyelikler korunur. Geri alınan vitrin taslak döner. */
export async function setShowcaseArchived(
  db: Database,
  actor: AdminActor,
  input: { termId: unknown; archived: unknown; reason: unknown },
): Promise<ShowcaseWriteResult> {
  assertCapability(actor, "trends.manage");
  const id = requireId(input.termId);
  const archived = requireBoolean(input.archived);
  const reason = requireReason(input.reason);
  return db.transaction(async (tx) => {
    const term = await lockShowcase(tx, id);
    if (!term) return { status: "not_found" };
    if (Boolean(term.showcase_archived_at) === archived) return { status: "unchanged" };
    await tx.execute(
      archived
        ? sql`UPDATE trend_term
                 SET showcase_archived_at = now(), showcase_published = false, updated_at = now()
               WHERE id = ${id}`
        : sql`UPDATE trend_term SET showcase_archived_at = NULL, updated_at = now() WHERE id = ${id}`,
    );
    await audit(
      tx,
      actor,
      "trend_showcases.archive",
      id,
      { slug: term.slug, archived: !archived, published: term.showcase_published },
      { archived, published: false },
      reason,
    );
    return { status: "updated" };
  });
}

export async function setShowcaseMember(
  db: Database,
  actor: AdminActor,
  input: { termId: unknown; trendId: unknown; member: unknown; reason: unknown },
): Promise<ShowcaseWriteResult> {
  assertCapability(actor, "trends.manage");
  const id = requireId(input.termId);
  const trendId = requireId(input.trendId, "Koleksiyon seç.");
  const member = requireBoolean(input.member);
  const reason = requireReason(input.reason);
  return db.transaction(async (tx) => {
    // Koleksiyon sözleşmesi (F1): önce `trend` satırı kilitlenir.
    const trend = (
      await tx.execute(sql`SELECT id, slug, category FROM trend WHERE id = ${trendId} FOR UPDATE`)
    ).rows[0] as { slug: string; category: string } | undefined;
    const term = await lockShowcase(tx, id);
    if (!trend || !term) return { status: "not_found" };
    if (term.showcase_archived_at) return { status: "archived" };
    const shape = shapeOf(await readLinks(tx, trendId));
    if (shape.themeTermIds.includes(id) === member) return { status: "unchanged" };
    const outcome = await applyClassificationInTx(tx, trendId, trend.category, {
      ...shape,
      themeTermIds: member
        ? [...shape.themeTermIds, id]
        : shape.themeTermIds.filter((t) => t !== id),
    });
    if (outcome.status === "invalid_terms") return { status: "invalid_terms" };
    await audit(
      tx,
      actor,
      "trend_showcases.members",
      id,
      { slug: term.slug, trend: trend.slug, member: !member },
      { trend: trend.slug, member },
      reason,
    );
    return { status: "updated" };
  });
}

/** Tam liste yazılır: `expectedIds` yöneticinin gördüğü sıradır. */
export async function reorderShowcaseMembers(
  db: Database,
  actor: AdminActor,
  input: { termId: unknown; orderedIds: unknown; expectedIds: unknown; reason: unknown },
): Promise<ShowcaseWriteResult> {
  assertCapability(actor, "trends.manage");
  const id = requireId(input.termId);
  const list = (value: unknown) => {
    if (!Array.isArray(value)) throw new TrendValidationError("Sıra listesi geçersiz.");
    const ids = value.map((v) => requireId(v));
    if (new Set(ids).size !== ids.length) throw new TrendValidationError("Yinelenen koleksiyon.");
    return ids;
  };
  const ordered = list(input.orderedIds);
  const expected = list(input.expectedIds);
  const reason = requireReason(input.reason);
  return db.transaction(async (tx) => {
    const term = await lockShowcase(tx, id);
    if (!term) return { status: "not_found" };
    const rows = (
      await tx.execute(sql`
        SELECT l.trend_id, l.showcase_position, t.slug
          FROM trend_term_link l JOIN trend t ON t.id = l.trend_id
         WHERE l.term_id = ${id}
         ORDER BY l.showcase_position NULLS LAST, t.sort_order, t.id
         FOR UPDATE OF l`)
    ).rows as unknown as { trend_id: Num; slug: string }[];
    const now = rows.map((r) => Number(r.trend_id));
    const same = (a: number[], b: number[]) => a.join(",") === b.join(",");
    if (!same(now, expected)) return { status: "conflict" };
    if (!same([...now].sort(), [...ordered].sort())) return { status: "conflict" };
    if (same(now, ordered)) return { status: "unchanged" };
    for (const [position, trendId] of ordered.entries()) {
      await tx.execute(sql`
        UPDATE trend_term_link SET showcase_position = ${position}
         WHERE term_id = ${id} AND trend_id = ${trendId}`);
    }
    const slugOf = new Map(rows.map((r) => [Number(r.trend_id), r.slug]));
    await audit(
      tx,
      actor,
      "trend_showcases.order",
      id,
      { slug: term.slug, order: now.map((t) => slugOf.get(t) ?? "") },
      { order: ordered.map((t) => slugOf.get(t) ?? "") },
      reason,
    );
    return { status: "updated" };
  });
}

export async function setShowcaseLimit(
  db: Database,
  actor: AdminActor,
  input: { limit: unknown; expected: unknown; reason: unknown },
): Promise<ShowcaseWriteResult> {
  assertCapability(actor, "trends.manage");
  const valid = (v: unknown): v is number =>
    typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= SHOWCASE_MAX_VISIBLE_CEILING;
  if (!valid(input.limit) || !valid(input.expected)) {
    throw new TrendValidationError(`Sınır 0–${SHOWCASE_MAX_VISIBLE_CEILING} olmalı.`);
  }
  const next = input.limit;
  const expected = input.expected;
  const reason = requireReason(input.reason);
  return db.transaction(async (tx) => {
    await tx.execute(sql`
      INSERT INTO trend_showcase_setting (id) VALUES (TRUE) ON CONFLICT (id) DO NOTHING`);
    const current = (
      await tx.execute(sql`SELECT max_visible FROM trend_showcase_setting FOR UPDATE`)
    ).rows[0] as { max_visible: number };
    if (current.max_visible !== expected) return { status: "conflict" };
    if (current.max_visible === next) return { status: "unchanged" };
    await tx.execute(sql`
      UPDATE trend_showcase_setting SET max_visible = ${next}, updated_at = now() WHERE id`);
    await recordAdminEvent(tx, {
      actor,
      action: "trend_showcases.limit",
      targetType: "trend_term",
      targetId: "showcase_limit",
      before: { maxVisible: current.max_visible },
      after: { maxVisible: next },
      reason,
    });
    return { status: "updated" };
  });
}
