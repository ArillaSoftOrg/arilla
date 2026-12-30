/** `/yonetim/lig` salt okunur raporu (docs/decisions/0382). Kisisel veri yalniz kimlik numarasidir. */
import type { Database } from "@arilla/db";
import { sql } from "drizzle-orm";
import { type AdminActor, assertCapability } from "../admin/capabilities.ts";
import { addDays, istanbulDay, weekStartOf } from "./week.ts";

export async function getLeagueAdminReport(
  db: Database,
  actor: AdminActor,
  now: Date = new Date(),
) {
  assertCapability(actor, "league.manage");
  const week = weekStartOf(istanbulDay(now));
  const last = addDays(week, -7);
  const number = (value: unknown) => Number(value ?? 0);
  const leagues = await db.execute<{ league: number; n: string }>(sql`
    SELECT league, count(*) AS n FROM league_member GROUP BY league ORDER BY league`);
  const outcomes = await db.execute<{ outcome: string; n: string }>(sql`
    SELECT outcome, count(*) AS n FROM league_week WHERE week_start = ${last}::date
     GROUP BY outcome ORDER BY outcome`);
  const totals = await db.execute<Record<string, string>>(sql`
    SELECT
      (SELECT count(*) FROM league_member) AS members,
      (SELECT count(DISTINCT (user_id, day)) FROM league_event
        WHERE kind = 'research' AND counted AND week_start = ${week}::date) AS active_days,
      (SELECT coalesce(sum(amount), 0) FROM mp_ledger WHERE amount > 0) AS granted,
      (SELECT coalesce(sum(-amount), 0) FROM mp_ledger WHERE category = 'reversal') AS reversed,
      (SELECT coalesce(sum(-amount), 0) FROM mp_ledger WHERE category = 'spend') AS spent,
      (SELECT coalesce(sum(amount), 0) FROM mp_redemption
        WHERE status IN ('reserved', 'unknown')) AS reserved,
      (SELECT coalesce(sum(floor(v.commission / 50.0)), 0) FROM conversion v
        JOIN click k ON k.id = v.click_id
       WHERE v.status = 'pending' AND k.user_id IN (SELECT user_id FROM mp_member)) AS pending,
      (SELECT count(*) FROM mp_report WHERE status IN ('duplicate', 'rejected')) AS rejected_reports,
      (SELECT count(*) FROM conversion v
         JOIN click k ON k.id = v.click_id
        WHERE v.status = 'cancelled'
          AND (SELECT coalesce(sum(l.amount), 0) FROM mp_ledger l
                WHERE l.user_id = k.user_id
                  AND (l.award_key LIKE 'purchase:' || v.id || ':%'
                       OR l.award_key LIKE 'reversal:purchase:' || v.id || ':%')) > 0
      ) AS refunds_in_review`);
  const reports = await db.execute<{
    id: string;
    user_id: string;
    kind: string;
    title: string;
    slug: string;
    created_at: Date | string;
  }>(sql`
    SELECT r.id, r.user_id, r.kind, p.title, p.slug, r.created_at FROM mp_report r
      JOIN product p ON p.id = r.product_id
     WHERE r.status = 'pending' ORDER BY r.created_at, r.id LIMIT 50`);
  const feedbacks = await db.execute<{
    id: string;
    user_id: string;
    category: string;
    title: string;
    created_at: Date | string;
  }>(sql`
    SELECT f.id, f.user_id, f.category, f.title, f.created_at FROM feedback f
     WHERE f.user_id IN (SELECT user_id FROM mp_member) AND f.status <> 'rejected'
       AND NOT EXISTS (SELECT 1 FROM mp_feedback_award a WHERE a.feedback_id = f.id)
     ORDER BY f.created_at DESC, f.id DESC LIMIT 50`);
  const invites = await db.execute<{
    id: string;
    inviter_user_id: string | null;
    invitee_user_id: string;
    earned: string;
    status: string | null;
  }>(sql`
    SELECT r.id, r.inviter_user_id, r.invitee_user_id, b.status,
           (SELECT coalesce(sum(amount), 0) FROM mp_ledger l
             WHERE l.user_id = r.inviter_user_id AND l.award_key LIKE 'invite:' || r.id || ':%') AS earned
      FROM referral r LEFT JOIN mp_invite_block b ON b.referral_id = r.id
     WHERE r.inviter_user_id IN (SELECT user_id FROM mp_member)
     ORDER BY r.id DESC LIMIT 50`);
  const total = totals.rows[0] ?? {};
  const balance =
    number(total.granted) - number(total.reversed) - number(total.spent) - number(total.reserved);
  return {
    weekStart: week,
    lastWeek: last,
    leagues: leagues.rows.map((row) => ({ league: number(row.league), count: number(row.n) })),
    outcomes: outcomes.rows.map((row) => ({ outcome: row.outcome, count: number(row.n) })),
    members: number(total.members),
    activeDays: number(total.active_days),
    granted: number(total.granted),
    reversed: number(total.reversed),
    spent: number(total.spent),
    reserved: number(total.reserved),
    pending: number(total.pending),
    balance,
    /** Nominal deger (10 MP = 1 TL); gercek odeme gideri degildir. */
    nominalTry: Math.floor(balance / 10),
    rejectedReports: number(total.rejected_reports),
    refundsInReview: number(total.refunds_in_review),
    reports: reports.rows.map((row) => ({
      id: number(row.id),
      userId: number(row.user_id),
      kind: row.kind,
      title: row.title,
      slug: row.slug,
      createdAt: new Date(row.created_at).toISOString(),
    })),
    feedbacks: feedbacks.rows.map((row) => ({
      id: number(row.id),
      userId: number(row.user_id),
      category: row.category,
      title: row.title,
      createdAt: new Date(row.created_at).toISOString(),
    })),
    invites: invites.rows.map((row) => ({
      id: number(row.id),
      inviterUserId: number(row.inviter_user_id),
      inviteeUserId: number(row.invitee_user_id),
      earned: number(row.earned),
      status: row.status,
    })),
  };
}

export type LeagueAdminReport = Awaited<ReturnType<typeof getLeagueAdminReport>>;
