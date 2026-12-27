/**
 * `/yonetim` genel bakış. YALNIZCA veritabanında gerçekten var olan veri;
 * sahte ya da tahmini sayı gösterilmez (docs/decisions/0039). Arama sayıları
 * kimliksiz günlük özetten (`search_query_day`, karar 0052) gelir: yalnızca
 * `/ara` metin araması; sohbet ve fotoğraf araması bu sayıya girmez.
 *
 * Her sorgu sınırlı: sayımlar kısmi indekslerden (`match_candidate_pending_idx`,
 * `offer_unmatched_idx`), zaman pencereli toplamlar son 24 saat / 7 gün.
 */
import {
  apiUsage,
  type Database,
  feedback,
  imageUpload,
  ingestRun,
  linkResolutionRequest,
  matchCandidate,
  merchant,
} from "@arilla/db";
import { count, eq, gte, sql, sum } from "drizzle-orm";
import { getRecipientPreview } from "../marketing/eligibility.ts";
import { SEARCH_QUALITY_TIME_ZONE } from "../search/quality.ts";
import { type AiCapUsage, getAiCapUsage } from "./ai-operations.ts";
import { readOnly } from "./bounds.ts";
import { type AdminActor, assertCapability, hasCapability } from "./capabilities.ts";
import type { CostSummary } from "./cost-truth.ts";
import { listMerchantAttention, type MerchantAttentionItem } from "./merchant-attention.ts";

/** ops.md §İzleme: bekleyen eşleştirme 500 üzeri → kuyruk incelemesi. */
export const MATCH_QUEUE_ALERT_THRESHOLD = 500;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Bir dönemin yeni kayıt sayısı, hemen önceki aynı uzunluktaki dönem ve dönemin ilk günü. */
export interface SignupPeriod {
  count: number;
  previous: number;
  /** `YYYY-MM-DD` (Europe/Istanbul); kullanıcı listesinin kayıt filtresiyle aynı gün. */
  since: string;
}

/**
 * Hesap sayıları (karar 0332). Dönemler Europe/Istanbul takvim günüdür ve bugünü içerir.
 * Yönetici ve test hesapları dahildir; silinen hesap satırı kalmadığı için sayılmaz.
 */
export interface UserStats {
  total: number;
  newToday: SignupPeriod;
  new7d: SignupPeriod;
  new30d: SignupPeriod;
  /** `user_activity_summary.last_active_at`; yalnızca SON aktiflik olduğu için önceki dönem yok. */
  activeToday: number;
  active7d: number;
}

async function getUserStats(db: Database, now: Date): Promise<UserStats> {
  const today = sql`((${now.toISOString()}::timestamptz AT TIME ZONE ${SEARCH_QUALITY_TIME_ZONE})::date)`;
  const day = (ago: number) => sql`(${today} - ${ago}::int)`;
  const start = (ago: number) =>
    sql`(${day(ago)}::timestamp AT TIME ZONE ${SEARCH_QUALITY_TIME_ZONE})`;
  const result = await db.execute<Record<string, string | number>>(sql`
    SELECT count(*)::int AS total,
           count(*) FILTER (WHERE u.created_at >= ${start(0)})::int AS new_today,
           count(*) FILTER (WHERE u.created_at >= ${start(1)} AND u.created_at < ${start(0)})::int AS prev_today,
           count(*) FILTER (WHERE u.created_at >= ${start(6)})::int AS new_7d,
           count(*) FILTER (WHERE u.created_at >= ${start(13)} AND u.created_at < ${start(6)})::int AS prev_7d,
           count(*) FILTER (WHERE u.created_at >= ${start(29)})::int AS new_30d,
           count(*) FILTER (WHERE u.created_at >= ${start(59)} AND u.created_at < ${start(29)})::int AS prev_30d,
           count(*) FILTER (WHERE s.last_active_at >= ${start(0)})::int AS active_today,
           count(*) FILTER (WHERE s.last_active_at >= ${start(6)})::int AS active_7d,
           to_char(${day(0)}, 'YYYY-MM-DD') AS since_today,
           to_char(${day(6)}, 'YYYY-MM-DD') AS since_7d,
           to_char(${day(29)}, 'YYYY-MM-DD') AS since_30d
      FROM app_user u
      LEFT JOIN user_activity_summary s ON s.user_id = u.id
  `);
  const row = result.rows[0] ?? {};
  const n = (key: string) => Number(row[key] ?? 0);
  const period = (count: string, previous: string, since: string): SignupPeriod => ({
    count: n(count),
    previous: n(previous),
    since: String(row[since] ?? ""),
  });
  return {
    total: n("total"),
    newToday: period("new_today", "prev_today", "since_today"),
    new7d: period("new_7d", "prev_7d", "since_7d"),
    new30d: period("new_30d", "prev_30d", "since_30d"),
    activeToday: n("active_today"),
    active7d: n("active_7d"),
  };
}

export interface AdminOverview {
  generatedAt: Date;
  pendingMatches: number;
  /**
   * Aktif ama henüz bir ürüne bağlanmamış teklifler. Milyonluk teklif tablosunda tam sayım
   * sürede bitmezse kısmi indeksin istatistiğinden tahmin (`approximate`); o da yoksa null.
   */
  unmatchedOffers: { n: number; approximate: boolean } | null;
  merchants: { active: number; total: number };
  ingest: {
    /** Son 24 saatte başlayan koşular, duruma göre. */
    runsLast24h: Record<string, number>;
    /** Aktif mağazalardan dikkat gerektirenler (karar 0051, `merchant-attention.ts`). */
    attention: MerchantAttentionItem[];
  };
  /** Son 7 gün, duruma göre. */
  linkRequests7d: Record<string, number>;
  imageUploads7d: Record<string, number>;
  /** Maliyet tek başına sayı değildir: fiyatlanmamış çağrılar ayrıca sayılır (`cost-truth.ts`). */
  apiUsage: {
    last24h: CostSummary;
    last7d: CostSummary;
  };
  users: UserStats;
  /** Bugünkü model çağrısı tavanları; `ai.read` yoksa null. */
  aiCaps: AiCapUsage | null;
  /** Gelen kutusunda `new` durumundaki mesaj sayısı; `messages.read` yoksa null. */
  inboxNew: number | null;
  /**
   * Kampanya gönderiminin alıcı kuralına (0048) göre e-posta alabilecek hesap sayısı;
   * `marketing.manage` yoksa null.
   */
  marketingEligible: number | null;
  /**
   * Bugün dahil son 7 takvim günü (Europe/Istanbul), `search_query_day`
   * toplamı. Kimlik yok; e-posta/telefon içeren sorgular hiç yazılmaz (0052).
   */
  textSearch7d: { searches: number; zeroResults: number; fallbacks: number };
  /**
   * Son 7 gün mağaza çıkışı (`click`, attribution toplamı). `click`'te zaman
   * indeksi yok: 2 sn sınırlı salt okunur sorgu; aşılırsa `null` ("Hesaplanamadı").
   */
  clicks7d: number | null;
  /** Son 7 günde mesajı olan konuşma sayısı (`conversation_last_message_idx`); içerik yok. */
  activeConversations7d: number;
  /** Aktif fiyat alarmı (`alert_active_idx` kısmi indeksi). */
  activePriceAlerts: number;
}

/** `click` sayımı zaman aşımına uğrarsa genel bakış düşmesin: `null` döner. */
async function boundedClicks7d(db: Database, since: Date): Promise<number | null> {
  try {
    return await readOnly(db, 2_000, async (tx) => {
      const result = await tx.execute<{ n: number }>(
        sql`SELECT count(*)::int AS n FROM click WHERE created_at >= ${since.toISOString()}::timestamptz`,
      );
      return Number(result.rows[0]?.n ?? 0);
    });
  } catch {
    return null;
  }
}

/**
 * Eşleşmemiş aktif teklif sayısı. Üretimde ~1M satır: tam `count(*)` 17-38 sn sürüp yönetim
 * ana sayfasını kilitliyordu. Önce 2 sn sınırlı tam sayım; aşarsa yüklem birebir aynı kısmi
 * indeksin (`offer_unmatched_first_seen_idx`, 0072) `reltuples` istatistiği (ANALYZE/VACUUM ile
 * güncellenir) "tahmini" olarak döner.
 */
async function boundedUnmatchedOffers(
  db: Database,
): Promise<{ n: number; approximate: boolean } | null> {
  try {
    return await readOnly(db, 2_000, async (tx) => {
      const result = await tx.execute<{ n: number }>(
        sql`SELECT count(*)::int AS n FROM offer WHERE product_id IS NULL AND is_active`,
      );
      return { n: Number(result.rows[0]?.n ?? 0), approximate: false };
    });
  } catch {
    try {
      const result = await db.execute<{ n: number }>(
        sql`SELECT reltuples::bigint AS n FROM pg_class
            WHERE oid = to_regclass('public.offer_unmatched_first_seen_idx')`,
      );
      const n = Number(result.rows[0]?.n ?? -1);
      return n >= 0 ? { n, approximate: true } : null;
    } catch {
      return null;
    }
  }
}

/** `api_usage` toplamı; fiyatlanmamış çağrı = önbellekten değil ama maliyeti 0. */
const COST_COLUMNS = {
  costMicros: sum(apiUsage.costMicros).mapWith(Number),
  calls: count(),
  cacheHits: sql<number>`count(*) filter (where ${apiUsage.cacheHit})`.mapWith(Number),
  units: sum(apiUsage.units).mapWith(Number),
  unpricedCalls:
    sql<number>`count(*) filter (where not ${apiUsage.cacheHit} and ${apiUsage.costMicros} = 0)`.mapWith(
      Number,
    ),
};

function toCost(row: Partial<CostSummary> | undefined): CostSummary {
  return {
    costMicros: row?.costMicros ?? 0,
    calls: row?.calls ?? 0,
    cacheHits: row?.cacheHits ?? 0,
    units: row?.units ?? 0,
    unpricedCalls: row?.unpricedCalls ?? 0,
  };
}

function toRecord(rows: { key: string; n: number }[]): Record<string, number> {
  return Object.fromEntries(rows.map((row) => [row.key, Number(row.n)]));
}

export async function getAdminOverview(db: Database, actor: AdminActor): Promise<AdminOverview> {
  assertCapability(actor, "admin.access");

  const now = new Date();
  const since24h = new Date(now.getTime() - DAY_MS);
  const since7d = new Date(now.getTime() - 7 * DAY_MS);

  const [
    pending,
    unmatched,
    merchantCounts,
    runs24h,
    attention,
    links,
    images,
    usage24h,
    usage7d,
    users,
    searchDays,
    clicks7d,
    engagement,
    aiCaps,
    inbox,
    recipients,
  ] = await Promise.all([
    db.select({ n: count() }).from(matchCandidate).where(eq(matchCandidate.status, "pending")),
    boundedUnmatchedOffers(db),
    db
      .select({
        total: count(),
        active: sql<number>`count(*) filter (where ${merchant.isActive})`.mapWith(Number),
      })
      .from(merchant),
    db
      .select({ key: ingestRun.status, n: count() })
      .from(ingestRun)
      .where(gte(ingestRun.startedAt, since24h))
      .groupBy(ingestRun.status),
    // Yalnızca aktif mağazalar, mağaza başına LATERAL tek satır (tüm koşular taranmaz).
    listMerchantAttention(db, actor, now),
    db
      .select({ key: linkResolutionRequest.status, n: count() })
      .from(linkResolutionRequest)
      .where(gte(linkResolutionRequest.createdAt, since7d))
      .groupBy(linkResolutionRequest.status),
    db
      .select({ key: imageUpload.status, n: count() })
      .from(imageUpload)
      .where(gte(imageUpload.createdAt, since7d))
      .groupBy(imageUpload.status),
    db.select(COST_COLUMNS).from(apiUsage).where(gte(apiUsage.createdAt, since24h)),
    db.select(COST_COLUMNS).from(apiUsage).where(gte(apiUsage.createdAt, since7d)),
    getUserStats(db, now),
    // (day, query_norm) birincil anahtarının ön eki: 7 günlük aralık taraması.
    db.execute<{ searches: number; zero_results: number; fallbacks: number }>(sql`
      SELECT COALESCE(sum(searches), 0)::int AS searches,
             COALESCE(sum(zero_results), 0)::int AS zero_results,
             COALESCE(sum(fallbacks), 0)::int AS fallbacks
      FROM search_query_day
      WHERE day >= ((${now.toISOString()}::timestamptz AT TIME ZONE ${SEARCH_QUALITY_TIME_ZONE})::date - 6)
    `),
    boundedClicks7d(db, since7d),
    db.execute<{ conversations: number; alerts: number }>(sql`
      SELECT (SELECT count(*)::int FROM conversation
               WHERE last_message_at >= ${since7d.toISOString()}::timestamptz) AS conversations,
             (SELECT count(*)::int FROM alert WHERE is_active) AS alerts
    `),
    hasCapability(actor.role, "ai.read") ? getAiCapUsage(db, now) : Promise.resolve(null),
    hasCapability(actor.role, "messages.read")
      ? db.select({ n: count() }).from(feedback).where(eq(feedback.status, "new"))
      : Promise.resolve(null),
    hasCapability(actor.role, "marketing.manage")
      ? getRecipientPreview(db, actor)
      : Promise.resolve(null),
  ]);
  const searchRow = searchDays.rows[0];

  return {
    generatedAt: now,
    pendingMatches: pending[0]?.n ?? 0,
    unmatchedOffers: unmatched,
    merchants: {
      active: merchantCounts[0]?.active ?? 0,
      total: merchantCounts[0]?.total ?? 0,
    },
    ingest: {
      runsLast24h: toRecord(runs24h),
      attention,
    },
    linkRequests7d: toRecord(links),
    imageUploads7d: toRecord(images),
    apiUsage: {
      last24h: toCost(usage24h[0]),
      last7d: toCost(usage7d[0]),
    },
    users,
    aiCaps,
    marketingEligible: recipients?.eligible ?? null,
    inboxNew: inbox === null ? null : (inbox[0]?.n ?? 0),
    textSearch7d: {
      searches: Number(searchRow?.searches ?? 0),
      zeroResults: Number(searchRow?.zero_results ?? 0),
      fallbacks: Number(searchRow?.fallbacks ?? 0),
    },
    clicks7d,
    activeConversations7d: Number(engagement.rows[0]?.conversations ?? 0),
    activePriceAlerts: Number(engagement.rows[0]?.alerts ?? 0),
  };
}
