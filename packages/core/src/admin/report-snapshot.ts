/**
 * Aggregate usage statistics (decision 0380). Raw conversations and the anonymous search
 * summary are deleted after 90 days; this writes daily, monthly and since-first-record
 * (`total`) counts before that. Distinct accounts cannot be added up across periods.
 *
 * Rules:
 * - Counts only. No account id, e-mail, IP or text is stored.
 * - A period is written once, after it has ended (Europe/Istanbul), and never recomputed
 *   for the same definition version.
 * - A period whose raw rows may already have expired is skipped: a missing row means
 *   "not measured", never zero.
 * - `external` / `staff` follow the account role at computation time. Accounts deleted
 *   before the computation are not counted.
 */
import type { Database } from "@arilla/db";
import { sql } from "drizzle-orm";
import { SEARCH_QUALITY_TIME_ZONE } from "../search/quality.ts";

/** Bump when the meaning of a metric changes; older rows keep their own version. */
export const REPORT_DEFINITION_VERSION = 1;

/**
 * `since`: first day the source has records in production. `retentionDays`: shortest
 * deletion period among the sources of the metric; `null` when nothing deletes them by age.
 */
export const REPORT_METRICS = [
  { name: "accounts_created", since: "2026-10-13", retentionDays: null, segments: "identity" },
  { name: "sign_ups", since: "2026-10-13", retentionDays: 365, segments: "identity" },
  { name: "sign_ins", since: "2026-10-13", retentionDays: 365, segments: "identity" },
  { name: "active_accounts", since: "2026-10-13", retentionDays: 90, segments: "identity" },
  { name: "text_searches", since: "2026-10-13", retentionDays: 90, segments: "all" },
  { name: "text_searches_zero", since: "2026-10-13", retentionDays: 90, segments: "all" },
  { name: "conversations_started", since: "2026-10-13", retentionDays: 90, segments: "identity" },
  { name: "chat_messages", since: "2026-10-13", retentionDays: 90, segments: "identity" },
  { name: "chat_accounts", since: "2026-10-13", retentionDays: 90, segments: "identity" },
  // Accounts that wrote a chat message on at least two different days of the period.
  { name: "chat_repeat_accounts", since: "2026-10-13", retentionDays: 90, segments: "identity" },
  { name: "chat_images", since: "2026-11-01", retentionDays: 90, segments: "identity" },
  { name: "link_searches", since: "2026-10-15", retentionDays: null, segments: "with_guest" },
  { name: "product_views", since: "2026-10-17", retentionDays: null, segments: "with_guest" },
  // Raw rows of `click`, including automated traffic: not a count of people or of purchases.
  { name: "merchant_clicks_raw", since: "2026-10-17", retentionDays: null, segments: "with_guest" },
  { name: "live_clicks", since: "2026-12-29", retentionDays: 90, segments: "with_guest" },
  { name: "model_calls", since: "2026-10-13", retentionDays: null, segments: "all" },
] as const;

export type ReportMetric = (typeof REPORT_METRICS)[number]["name"];

const SEGMENTS = {
  all: ["all"],
  identity: ["all", "external", "staff"],
  with_guest: ["all", "external", "staff", "guest"],
} as const;

export interface ReportSnapshotOptions {
  now?: Date;
  /** Tests only: replaces every metric's first day. */
  since?: string;
}

const CLOSED_PERIODS = sql`
      SELECT 'day', g::date, g::date, (g + interval '1 day')::date
        FROM first_day, clock,
             generate_series(first_day.d::timestamp, clock.today - 1, interval '1 day') g
      UNION ALL
      SELECT 'month', g::date, g::date, (g + interval '1 month')::date
        FROM first_day, clock,
             generate_series(date_trunc('month', first_day.d::timestamp),
                             date_trunc('month', clock.today::timestamp) - interval '1 month',
                             interval '1 month') g
      UNION ALL
      SELECT 'total', clock.today - 1, first_day.d, clock.today FROM first_day, clock`;

/**
 * One definition for both uses: without `range` it inserts every closed period that is not
 * stored yet; with `range` it only selects the counts of that date range (today included).
 */
function metricQuery(now: string, since?: string, range?: { from: string; to: string }) {
  const tz = SEARCH_QUALITY_TIME_ZONE;
  const definitions = sql.join(
    REPORT_METRICS.flatMap((metric) =>
      SEGMENTS[metric.segments].map(
        (segment) =>
          sql`(${metric.name}::text, ${segment}::text, ${since ?? metric.since}::date, ${metric.retentionDays}::int)`,
      ),
    ),
    sql`, `,
  );
  const distinct = sql`('active_accounts', 'chat_accounts')`;

  return sql`
    WITH def(metric, segment, since, retention_days) AS (VALUES ${definitions}),
    clock AS (
      SELECT ${now}::timestamptz AS now, (${now}::timestamptz AT TIME ZONE ${tz})::date AS today
    ),
    first_day AS (SELECT min(since) AS d FROM def),
    period(kind, key, start, stop) AS (
      ${
        range
          ? sql`SELECT 'range', ${range.from}::date, ${range.from}::date, ${range.to}::date + 1`
          : CLOSED_PERIODS
      }
    ),
    wanted AS (
      SELECT p.kind, p.key, d.metric, d.segment,
             (p.start::timestamp AT TIME ZONE ${tz}) AS from_at,
             (p.stop::timestamp AT TIME ZONE ${tz}) AS to_at
        FROM period p CROSS JOIN def d CROSS JOIN clock c
       WHERE p.stop > d.since AND p.stop <= c.today + ${range ? 1 : 0}::int
         AND (d.retention_days IS NULL
              OR (GREATEST(p.start, d.since)::timestamp AT TIME ZONE ${tz})
                 >= c.now - make_interval(days => d.retention_days))
         ${
           range
             ? sql``
             : sql`AND NOT EXISTS (
           SELECT 1 FROM report_metric_snapshot s
            WHERE s.period_kind = p.kind AND s.period_start = p.key
              AND s.metric = d.metric AND s.segment = d.segment
              AND s.definition_version = ${REPORT_DEFINITION_VERSION})`
}
    ),
    bound AS (SELECT min(from_at) AS from_at FROM wanted),
    chat AS (
      SELECT m.created_at AS at, c.user_id
        FROM chat_message m JOIN conversation c ON c.id = m.conversation_id, bound
       WHERE m.role = 'user' AND m.created_at >= bound.from_at
    ),
    event(metric, at, user_id, amount) AS (
      SELECT 'accounts_created', created_at, id, 1::bigint FROM app_user
      UNION ALL SELECT CASE kind WHEN 'sign_up' THEN 'sign_ups' ELSE 'sign_ins' END, created_at, user_id, 1
        FROM auth_event, bound WHERE kind IN ('sign_up', 'sign_in') AND created_at >= bound.from_at
      UNION ALL SELECT 'active_accounts', created_at, user_id, 1
        FROM auth_event, bound WHERE kind IN ('sign_up', 'sign_in') AND created_at >= bound.from_at
      UNION ALL SELECT 'active_accounts', at, user_id, 1 FROM chat
      UNION ALL SELECT 'active_accounts', viewed_at, user_id, 1
        FROM product_view, bound WHERE user_id IS NOT NULL AND viewed_at >= bound.from_at
      UNION ALL SELECT 'active_accounts', created_at, user_id, 1
        FROM click, bound WHERE user_id IS NOT NULL AND created_at >= bound.from_at
      UNION ALL SELECT 'chat_messages', at, user_id, 1 FROM chat
      UNION ALL SELECT 'chat_accounts', at, user_id, 1 FROM chat
      UNION ALL SELECT 'chat_repeat_accounts', at, user_id, 1 FROM chat
      UNION ALL SELECT 'conversations_started', created_at, user_id, 1
        FROM conversation, bound WHERE created_at >= bound.from_at
      UNION ALL SELECT 'chat_images', created_at, user_id, 1
        FROM chat_attachment, bound WHERE created_at >= bound.from_at
      UNION ALL SELECT 'link_searches', created_at, user_id, 1
        FROM link_resolution_request, bound WHERE created_at >= bound.from_at
      UNION ALL SELECT 'product_views', viewed_at, user_id, 1
        FROM product_view, bound WHERE viewed_at >= bound.from_at
      UNION ALL SELECT 'merchant_clicks_raw', created_at, user_id, 1
        FROM click, bound WHERE created_at >= bound.from_at
      UNION ALL SELECT 'live_clicks', created_at, user_id, 1
        FROM external_click, bound WHERE created_at >= bound.from_at
      UNION ALL SELECT 'model_calls', created_at, NULL::bigint, 1
        FROM api_usage, bound WHERE created_at >= bound.from_at
      UNION ALL SELECT 'text_searches', day::timestamp AT TIME ZONE ${tz}, NULL, searches
        FROM search_query_day, bound WHERE (day::timestamp AT TIME ZONE ${tz}) >= bound.from_at
      UNION ALL SELECT 'text_searches_zero', day::timestamp AT TIME ZONE ${tz}, NULL, zero_results
        FROM search_query_day, bound WHERE (day::timestamp AT TIME ZONE ${tz}) >= bound.from_at
    ),
    tagged AS (
      SELECT e.metric, e.at, e.user_id, e.amount,
             CASE WHEN e.user_id IS NULL THEN 'guest'
                  WHEN u.role = 'user' THEN 'external'
                  ELSE 'staff' END AS segment
        FROM event e LEFT JOIN app_user u ON u.id = e.user_id
    )
    ${
      range
        ? sql``
        : sql`INSERT INTO report_metric_snapshot
           (period_kind, period_start, metric, segment, value, definition_version, computed_at)`
    }
    SELECT w.kind, w.key, w.metric, w.segment,
           CASE WHEN w.metric = 'chat_repeat_accounts' THEN (
                  SELECT count(*) FROM (
                    SELECT r.user_id FROM tagged r
                     WHERE r.metric = w.metric AND r.at >= w.from_at AND r.at < w.to_at
                       AND (w.segment = 'all' OR r.segment = w.segment)
                     GROUP BY r.user_id
                    HAVING count(DISTINCT (r.at AT TIME ZONE ${tz})::date) >= 2) repeated)
                WHEN w.metric IN ${distinct} THEN count(DISTINCT t.user_id)
                ELSE COALESCE(sum(t.amount), 0) END
           ${range ? sql`AS value` : sql`, ${REPORT_DEFINITION_VERSION}, c.now`}
      FROM wanted w
     CROSS JOIN clock c
      LEFT JOIN tagged t
        ON t.metric = w.metric AND t.at >= w.from_at AND t.at < w.to_at
       AND (w.segment = 'all' OR t.segment = w.segment)
     GROUP BY w.kind, w.key, w.metric, w.segment, w.from_at, w.to_at, c.now
    ${range ? sql`` : sql`ON CONFLICT DO NOTHING`}
  `;
}

/** Counts of an arbitrary date range from the raw rows that still exist. */
export async function measureReportRange(
  db: Pick<Database, "execute">,
  range: { from: string; to: string },
  now: Date,
): Promise<{ metric: string; segment: string; value: number }[]> {
  const result = await db.execute(metricQuery(now.toISOString(), undefined, range));
  return result.rows.map((row) => ({
    metric: String(row.metric),
    segment: String(row.segment),
    value: Number(row.value),
  }));
}

export async function snapshotReportMetrics(
  db: Pick<Database, "execute">,
  options: ReportSnapshotOptions = {},
): Promise<{ inserted: number }> {
  const now = (options.now ?? new Date()).toISOString();
  const result = await db.execute(metricQuery(now, options.since));
  return { inserted: result.rowCount ?? 0 };
}

/** Isolated form for the cleanup job: a failure must not stop the legally required purges. */
export async function snapshotReportMetricsSafely(
  db: Pick<Database, "execute">,
  options: ReportSnapshotOptions = {},
): Promise<{ inserted: number; failed: string | null }> {
  try {
    return { ...(await snapshotReportMetrics(db, options)), failed: null };
  } catch (error) {
    const code = (error as { cause?: { code?: string }; code?: string }).cause?.code;
    return { inserted: 0, failed: code ?? (error as { code?: string }).code ?? "unknown" };
  }
}
